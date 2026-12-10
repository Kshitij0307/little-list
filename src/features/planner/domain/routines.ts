import { z } from "zod";
import { dateOnly, taskFieldsSchema } from "@/features/tasks/domain/task";
import { offsetDate, weekday } from "./calendar";
import { endsByMidnight } from "./time-range";
import { canCompletePlan, futurePlanMessage } from "./completion";

const startTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a start time.");
const durationSchema = z.number().int().min(1).max(1440);
export const planStatusSchema = z.enum(["open", "done", "skipped"]);
export const routineStatusSchema = z.enum([
  "open",
  "done",
  "skipped",
  "excused",
]);

const routineBookingSchema = z
  .object({
    date: dateOnly,
    time: startTimeSchema,
    minutes: durationSchema,
  })
  .strict()
  .refine(
    ({ time, minutes }) => endsByMidnight(time, minutes),
    "The routine must end by midnight.",
  );

const scheduleSchema = z
  .object({
    title: taskFieldsSchema.shape.title,
    time: startTimeSchema,
    minutes: durationSchema,
    days: z
      .array(z.number().int().min(1).max(7))
      .min(1, "Choose at least one day.")
      .max(7)
      .refine(
        (days) => new Set(days).size === days.length,
        "Choose each day once.",
      ),
    paused: z.boolean(),
    fixed: z.boolean().optional(),
    trackStreak: z.boolean().optional(),
  })
  .strict()
  .refine(
    ({ time, minutes }) => endsByMidnight(time, minutes),
    "The routine must end by midnight.",
  );

const ruleSchema = z.object({
  from: dateOnly,
  version: z.uuid(),
  schedule: scheduleSchema,
});

const routineSchema = z.object({
  id: z.uuid(),
  rules: z.array(ruleSchema).min(1),
});

const exceptionSchema = z.object({
  routineId: z.uuid(),
  originalDate: dateOnly,
  version: z.uuid(),
  title: taskFieldsSchema.shape.title,
  booking: routineBookingSchema,
  status: routineStatusSchema,
  completedAt: z.iso.datetime({ offset: true }).nullable(),
  fixed: z.boolean().optional(),
  removed: z.boolean().optional(),
});

export const routineStateSchema = z.object({
  routines: z.array(routineSchema),
  exceptions: z.array(exceptionSchema),
  closedDates: z.array(dateOnly).default([]),
});
export const routineStreakSchema = z.object({
  routineId: z.uuid(),
  current: z.number().int().nonnegative(),
  best: z.number().int().nonnegative(),
  paused: z.boolean(),
  todayClosed: z.boolean(),
  todayStatus: routineStatusSchema.nullable(),
  nextDate: dateOnly.nullable(),
});
export const emptyRoutines = {
  routines: [],
  exceptions: [],
  closedDates: [],
} satisfies RoutineState;

export const saveRoutineSchema = z
  .object({
    action: z.literal("routine-save"),
    id: z.uuid(),
    version: z.uuid().nullable(),
    changeId: z.uuid(),
    from: dateOnly,
    schedule: scheduleSchema,
  })
  .strict();

const occurrenceIdentity = {
  routineId: z.uuid(),
  originalDate: dateOnly,
  version: z.uuid(),
  changeId: z.uuid(),
};

export const moveOccurrenceSchema = z
  .object({
    action: z.literal("routine-move"),
    ...occurrenceIdentity,
    booking: routineBookingSchema,
  })
  .strict();

export const updateOccurrenceStatusSchema = z
  .object({
    action: z.literal("routine-status"),
    ...occurrenceIdentity,
    status: routineStatusSchema,
  })
  .strict();

export const deleteRoutineSchema = z
  .object({
    action: z.literal("routine-delete"),
    scope: z.enum(["one", "all"]),
    routineId: z.uuid(),
    originalDate: dateOnly.optional(),
    version: z.uuid(),
    changeId: z.uuid(),
  })
  .strict()
  .refine(
    (command) => command.scope === "all" || !!command.originalDate,
    "Choose the routine occurrence to remove.",
  );

export const closeRoutineDaySchema = z
  .object({ action: z.literal("routine-close-day"), date: dateOnly })
  .strict();

export type RoutineState = z.infer<typeof routineStateSchema>;
export type Routine = z.infer<typeof routineSchema>;
export type RoutineStatus = z.infer<typeof routineStatusSchema>;
export type Schedule = z.infer<typeof scheduleSchema>;
export type RoutineStreak = z.infer<typeof routineStreakSchema>;
type RoutineException = z.infer<typeof exceptionSchema>;
export type Occurrence = RoutineException & {
  kind: "routine";
  id: string;
  task_id: null;
};
export type RoutineCommand =
  | z.infer<typeof saveRoutineSchema>
  | z.infer<typeof moveOccurrenceSchema>
  | z.infer<typeof updateOccurrenceStatusSchema>
  | z.infer<typeof deleteRoutineSchema>
  | z.infer<typeof closeRoutineDaySchema>;

export function tracksRoutineStreak(
  state: RoutineState,
  occurrence: Pick<Occurrence, "routineId" | "originalDate">,
) {
  const routine = state.routines.find(
    (item) => item.id === occurrence.routineId,
  );
  const rule = routine && ruleOn(routine, occurrence.originalDate);
  return Boolean(rule?.schedule.trackStreak);
}

export function routineStreaksForDate(
  state: RoutineState,
  today: string,
): RoutineStreak[] {
  return state.routines.flatMap((routine) => {
    const todayRule = ruleOn(routine, today);
    if (!todayRule?.schedule.trackStreak) return [];

    const firstTrackedRule = routine.rules.find(
      (rule) => rule.from <= today && rule.schedule.trackStreak,
    );
    if (!firstTrackedRule) return [];

    const exceptions = new Map(
      state.exceptions
        .filter((exception) => exception.routineId === routine.id)
        .map((exception) => [exception.originalDate, exception]),
    );
    let current = 0;
    let best = 0;
    let todayStatus: RoutineStreak["todayStatus"] = null;
    const closedDates = new Set(state.closedDates);
    const yesterday = offsetDate(today, -1);

    for (
      let date = firstTrackedRule.from;
      date <= today;
      date = offsetDate(date, 1)
    ) {
      const rule = ruleOn(routine, date);
      if (!rule) continue;
      if (!rule.schedule.trackStreak) {
        current = 0;
        continue;
      }
      // Occurrence versions advance on completion and moves; they are not
      // schedule versions. Match history by its original scheduled date.
      const exception = exceptions.get(date);
      if (
        !exception &&
        (rule.schedule.paused || !rule.schedule.days.includes(weekday(date)))
      )
        continue;
      if (exception?.removed) continue;
      if (date === today) {
        todayStatus =
          !exception || exception.booking.date === today
            ? (exception?.status ?? "open")
            : null;
      }

      const occurrenceDate = exception?.booking.date ?? date;
      if (occurrenceDate > today) continue;
      // Today and yesterday stay pending until explicitly closed. Older open
      // occurrences are treated as missed so the streak cannot freeze forever.
      // An unclosed older day counts as missed even if a task was marked done;
      // streak history only becomes final when its day is closed.
      if (!closedDates.has(occurrenceDate)) {
        if (occurrenceDate >= yesterday) continue;
        current = 0;
        continue;
      }

      if (exception?.status === "done") {
        current += 1;
        best = Math.max(best, current);
      } else if (exception?.status === "excused") {
        // An excused occurrence neither adds to nor breaks the streak.
        continue;
      } else if (
        exception?.status === "open" &&
        exception.booking.date >= today
      ) {
        // A moved session stays in progress until its new date has passed.
        continue;
      } else {
        current = 0;
      }
    }

    const nextDate = occurrencesForDates(
      {
        routines: [routine],
        exceptions: [...exceptions.values()],
        closedDates: state.closedDates,
      },
      Array.from({ length: 366 }, (_, index) => offsetDate(today, index + 1)),
    )
      .filter(
        (entry) =>
          entry.status === "open" &&
          ruleOn(routine, entry.originalDate)?.schedule.trackStreak,
      )
      .map((entry) => entry.booking.date)
      .sort()[0];

    if (todayStatus === null) {
      const movedToday = [...exceptions.values()].find(
        (exception) =>
          exception.booking.date === today &&
          exception.originalDate < today &&
          !exception.removed,
      );
      if (movedToday) {
        const movedRule = ruleOn(routine, movedToday.originalDate);
        if (movedRule?.schedule.trackStreak) todayStatus = movedToday.status;
      }
    }

    return [
      {
        routineId: routine.id,
        current,
        best,
        paused: todayRule.schedule.paused,
        todayClosed: closedDates.has(today),
        todayStatus,
        nextDate: nextDate ?? null,
      },
    ];
  });
}

export function ruleOn(routine: Routine, date: string) {
  return routine.rules.findLast((rule) => rule.from <= date);
}

export function lastRule(routine: Routine) {
  return routine.rules[routine.rules.length - 1];
}

function occurrenceOn(
  routine: Routine,
  day: string,
): RoutineException | undefined {
  const rule = ruleOn(routine, day);
  if (
    !rule ||
    rule.schedule.paused ||
    !rule.schedule.days.includes(weekday(day))
  )
    return;
  return {
    routineId: routine.id,
    originalDate: day,
    version: rule.version,
    title: rule.schedule.title,
    booking: {
      date: day,
      time: rule.schedule.time,
      minutes: rule.schedule.minutes,
    },
    status: "open",
    completedAt: null,
    fixed: rule.schedule.fixed ?? false,
  };
}

function asOccurrence(entry: RoutineException): Occurrence {
  return {
    ...entry,
    kind: "routine",
    task_id: null,
    id: `${entry.routineId}:${entry.originalDate}`,
  };
}

export function occurrencesForDates(
  state: RoutineState,
  dates: readonly string[],
): Occurrence[] {
  const exceptions = new Set(
    state.exceptions.map((entry) => `${entry.routineId}:${entry.originalDate}`),
  );
  const defaults = state.routines.flatMap((routine) =>
    dates.flatMap((day) => {
      const occurrence = occurrenceOn(routine, day);
      if (!occurrence) return [];
      const entry = asOccurrence(occurrence);
      return exceptions.has(entry.id) ? [] : [entry];
    }),
  );
  return [
    ...defaults,
    ...state.exceptions
      .filter((entry) => !entry.removed && dates.includes(entry.booking.date))
      .map(asOccurrence),
  ];
}

export function routineStateForDates(
  state: RoutineState,
  dates: readonly string[],
): RoutineState {
  return {
    ...state,
    closedDates: state.closedDates.filter((date) => dates.includes(date)),
    exceptions: state.exceptions.filter(
      (entry) =>
        dates.includes(entry.originalDate) ||
        dates.includes(entry.booking.date),
    ),
  };
}

export class RoutineConflict extends Error {}

export function applyRoutineCommand(
  state: RoutineState,
  command: RoutineCommand,
  today: string,
  now: string,
  zone = "UTC",
): RoutineState {
  if (command.action === "routine-save") {
    const routine = state.routines.find((item) => item.id === command.id);
    if (routine && lastRule(routine).version === command.changeId) {
      const saved = lastRule(routine);
      const schedule = saved.schedule;
      const same =
        saved.from === command.from &&
        (["title", "time", "minutes", "paused"] as const).every(
          (key) => schedule[key] === command.schedule[key],
        ) &&
        (schedule.fixed ?? false) === (command.schedule.fixed ?? false) &&
        (schedule.trackStreak ?? false) ===
          (command.schedule.trackStreak ?? false) &&
        [...schedule.days].sort().join(",") ===
          [...command.schedule.days].sort().join(",");
      if (same) return state;
      throw new RoutineConflict(
        "This routine was already saved with different details. Refresh Planner before editing it again.",
      );
    }
    if ((routine ? lastRule(routine).version : null) !== command.version)
      throw new RoutineConflict(
        "This routine changed. Close the form and refresh Planner to edit it.",
      );
    if (command.from < today)
      throw new RoutineConflict("Routine changes can start today or later.");
    const rules = [
      ...(routine?.rules.filter((rule) => rule.from < command.from) ?? []),
      {
        from: command.from,
        version: command.changeId,
        schedule: command.schedule,
      },
    ];
    return {
      ...state,
      routines: routine
        ? state.routines.map((item) =>
            item.id === routine.id ? { ...item, rules } : item,
          )
        : [...state.routines, { id: command.id, rules }],
    };
  }
  if (command.action === "routine-delete" && command.scope === "all") {
    const routine = state.routines.find(
      (item) => item.id === command.routineId,
    );
    if (!routine || lastRule(routine).version !== command.version)
      throw new RoutineConflict(
        "This routine changed. Refresh Planner and try again.",
      );
    return {
      ...state,
      routines: state.routines.filter((item) => item.id !== routine.id),
      exceptions: state.exceptions.filter(
        (entry) => entry.routineId !== routine.id,
      ),
    };
  }
  if (command.action === "routine-close-day") {
    if (command.date > today)
      throw new RoutineConflict("You can only close today or an earlier day.");
    if (command.date < offsetDate(today, -1))
      throw new RoutineConflict("You can only close yesterday or today.");
    if (state.closedDates.includes(command.date)) return state;
    return {
      ...state,
      closedDates: [...state.closedDates, command.date].sort(),
    };
  }
  const originalDate = command.originalDate;
  if (!originalDate)
    throw new RoutineConflict("Choose the routine occurrence to remove.");
  const routine = state.routines.find((item) => item.id === command.routineId);
  const matches = (entry: RoutineException) =>
    entry.routineId === command.routineId &&
    entry.originalDate === originalDate;
  const saved = state.exceptions.find(matches);
  const current = saved ?? (routine && occurrenceOn(routine, originalDate));
  if (current?.version === command.changeId) {
    const same =
      command.action === "routine-delete"
        ? current.removed
        : !current.removed &&
          (command.action === "routine-status"
            ? current.status === command.status
            : current.booking.date === command.booking.date &&
              current.booking.time === command.booking.time &&
              current.booking.minutes === command.booking.minutes);
    if (same) return state;
    throw new RoutineConflict(
      "This occurrence was already saved with different details. Refresh Planner before editing it again.",
    );
  }
  if (!current || current.version !== command.version)
    throw new RoutineConflict(
      "This occurrence changed. Refresh Planner to see the latest version.",
    );
  if (command.action === "routine-move" && current.status !== "open")
    throw new RoutineConflict("Reopen this occurrence before moving it.");
  if (
    command.action === "routine-status" &&
    command.status === "done" &&
    !canCompletePlan(current.booking, zone, new Date(now))
  )
    throw new RoutineConflict(futurePlanMessage);
  if (
    command.action === "routine-status" &&
    command.status === "excused" &&
    (!routine || !ruleOn(routine, originalDate)?.schedule.trackStreak)
  )
    throw new RoutineConflict("Only tracked routines can be excused.");
  const next =
    command.action === "routine-move"
      ? { ...current, booking: command.booking, version: command.changeId }
      : command.action === "routine-delete"
        ? { ...current, removed: true, version: command.changeId }
        : {
            ...current,
            status: command.status,
            completedAt:
              command.status === "done" ? (current.completedAt ?? now) : null,
            version: command.changeId,
          };
  return {
    ...state,
    exceptions: [...state.exceptions.filter((entry) => !matches(entry)), next],
  };
}
