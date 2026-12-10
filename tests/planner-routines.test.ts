import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPlannerGateway } from "@/features/planner/client/gateway";
import { planCommandSchema } from "@/features/planner/domain/plan";
import { weekDates } from "@/features/planner/domain/calendar";
import {
  applyRoutineCommand,
  emptyRoutines,
  routineStateForDates,
  occurrencesForDates,
  routineStreaksForDate,
  tracksRoutineStreak,
  type RoutineCommand,
} from "@/features/planner/domain/routines";

const weekOccurrences = (
  state: Parameters<typeof occurrencesForDates>[0],
  day: string,
) => occurrencesForDates(state, weekDates(day));

const monday = "2026-11-23";
const wednesday = "2026-11-25";
const sunday = "2026-11-29";
const nextMonday = "2026-11-30";
const now = "2026-11-23T10:00:00Z";
const schedule = {
  title: "Gym",
  days: [1, 3, 5],
  time: "08:00",
  minutes: 45,
  paused: false,
};
const routineId = crypto.randomUUID();
const create = {
  action: "routine-save",
  id: routineId,
  version: null,
  changeId: crypto.randomUUID(),
  from: monday,
  schedule,
} satisfies RoutineCommand;

function initial() {
  return applyRoutineCommand(emptyRoutines, create, monday, now);
}

it("retries the same routine command safely but refuses altered payloads with the same change ID", () => {
  const state = initial();
  expect(applyRoutineCommand(state, create, monday, now)).toBe(state);
  expect(() =>
    applyRoutineCommand(
      state,
      { ...create, schedule: { ...schedule, title: "Different" } },
      monday,
      now,
    ),
  ).toThrow("different details");
  const move = {
    action: "routine-move" as const,
    routineId,
    originalDate: monday,
    version: create.changeId,
    changeId: crypto.randomUUID(),
    booking: { date: monday, time: "10:00", minutes: 45 },
  };
  const moved = applyRoutineCommand(state, move, monday, now);
  expect(applyRoutineCommand(moved, move, monday, now)).toBe(moved);
  expect(() =>
    applyRoutineCommand(
      moved,
      { ...move, booking: { ...move.booking, time: "11:00" } },
      monday,
      now,
    ),
  ).toThrow("different details");
});

it("shows a moved routine on its actual day and ignores removed upcoming occurrences", () => {
  let state = applyRoutineCommand(
    emptyRoutines,
    { ...create, schedule: { ...schedule, trackStreak: true } },
    monday,
    now,
  );
  state = applyRoutineCommand(
    state,
    {
      action: "routine-move",
      routineId,
      originalDate: monday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      booking: { date: "2026-11-24", time: "08:00", minutes: 45 },
    },
    monday,
    now,
  );
  expect(routineStreaksForDate(state, monday)[0]).toMatchObject({
    todayStatus: null,
    nextDate: "2026-11-24",
  });
  state = applyRoutineCommand(
    state,
    {
      action: "routine-delete",
      scope: "one",
      routineId,
      originalDate: wednesday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
    },
    monday,
    now,
  );
  expect(routineStreaksForDate(state, "2026-11-24")[0]).toMatchObject({
    todayStatus: "open",
    nextDate: "2026-11-27",
  });
});

it("preserves completed history when the routine's repeat days change", () => {
  let state = applyRoutineCommand(
    emptyRoutines,
    { ...create, schedule: { ...schedule, trackStreak: true } },
    monday,
    now,
  );
  state = applyRoutineCommand(
    state,
    { action: "routine-close-day", date: monday },
    monday,
    now,
  );
  state = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: monday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    monday,
    now,
  );
  state = applyRoutineCommand(
    state,
    {
      ...create,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      schedule: { ...schedule, days: [3], trackStreak: true },
    },
    monday,
    now,
  );
  expect(routineStreaksForDate(state, monday)[0]).toMatchObject({
    current: 1,
    best: 1,
    todayStatus: "done",
  });
});

it("counts saved completion revisions in streaks and keeps the badge after marking done", () => {
  const tracked = applyRoutineCommand(
    emptyRoutines,
    {
      ...create,
      schedule: { ...schedule, trackStreak: true },
    },
    monday,
    now,
  );
  const done = applyRoutineCommand(
    tracked,
    {
      action: "routine-status",
      routineId,
      originalDate: monday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    monday,
    now,
  );
  const occurrence = occurrencesForDates(done, [monday])[0];
  expect(occurrence.version).not.toBe(create.changeId);
  expect(tracksRoutineStreak(done, occurrence)).toBe(true);
  expect(routineStreaksForDate(done, monday)[0]).toMatchObject({
    current: 0,
    best: 0,
    todayClosed: false,
    todayStatus: "done",
  });
  const closed = applyRoutineCommand(
    done,
    { action: "routine-close-day", date: monday },
    monday,
    now,
  );
  expect(routineStreaksForDate(closed, monday)[0]).toMatchObject({
    current: 1,
    best: 1,
    todayClosed: true,
    todayStatus: "done",
  });
  const undone = applyRoutineCommand(
    closed,
    {
      action: "routine-status",
      routineId,
      originalDate: monday,
      version: occurrence.version,
      changeId: crypto.randomUUID(),
      status: "open",
    },
    monday,
    now,
  );
  expect(routineStreaksForDate(undone, monday)[0].current).toBe(0);
  expect(routineStreaksForDate(closed, wednesday)[0].current).toBe(1);
});

it("holds today's and yesterday's results until closed, then updates the streak", () => {
  const daily = {
    ...schedule,
    days: [1, 2, 3, 4, 5, 6, 7],
    trackStreak: true,
  };
  let state = applyRoutineCommand(
    emptyRoutines,
    { ...create, schedule: daily },
    monday,
    now,
  );
  state = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: monday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    monday,
    "2026-11-23T09:00:00Z",
  );
  expect(routineStreaksForDate(state, monday)[0].current).toBe(0);
  state = applyRoutineCommand(
    state,
    { action: "routine-close-day", date: monday },
    monday,
    "2026-11-23T23:00:00Z",
  );
  expect(routineStreaksForDate(state, monday)[0].current).toBe(1);

  expect(routineStreaksForDate(state, wednesday)[0].current).toBe(1);
  state = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: "2026-11-24",
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    wednesday,
    "2026-11-25T00:05:00Z",
  );
  expect(routineStreaksForDate(state, wednesday)[0]).toMatchObject({
    current: 1,
    todayClosed: false,
  });
  state = applyRoutineCommand(
    state,
    { action: "routine-close-day", date: "2026-11-24" },
    wednesday,
    "2026-11-25T00:06:00Z",
  );
  expect(routineStreaksForDate(state, wednesday)[0]).toMatchObject({
    current: 2,
    todayClosed: false,
  });

  state = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: wednesday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "skipped",
    },
    wednesday,
    "2026-11-25T10:00:00Z",
  );
  expect(routineStreaksForDate(state, wednesday)[0].current).toBe(2);
  state = applyRoutineCommand(
    state,
    { action: "routine-close-day", date: wednesday },
    "2026-11-26",
    "2026-11-26T08:00:00Z",
  );
  expect(routineStreaksForDate(state, "2026-11-26")[0].current).toBe(0);
});

it("treats an unclosed occurrence older than yesterday as missed", () => {
  const daily = {
    ...schedule,
    days: [1, 2, 3, 4, 5, 6, 7],
    trackStreak: true,
  };
  let state = applyRoutineCommand(
    emptyRoutines,
    { ...create, schedule: daily },
    monday,
    now,
  );
  state = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: monday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    monday,
    "2026-11-23T09:00:00Z",
  );
  expect(routineStreaksForDate(state, "2026-11-25")[0].current).toBe(0);
  expect(routineStreaksForDate(state, "2026-11-26")[0].current).toBe(0);
});

it("does not let the user close a day older than yesterday", () => {
  expect(() =>
    applyRoutineCommand(
      emptyRoutines,
      { action: "routine-close-day", date: monday },
      "2026-11-25",
      "2026-11-25T09:00:00Z",
    ),
  ).toThrow("You can only close yesterday or today");
});

it("keeps excused routine occurrences neutral in the current and best streak", () => {
  let state = applyRoutineCommand(
    emptyRoutines,
    { ...create, schedule: { ...schedule, trackStreak: true } },
    monday,
    now,
  );
  state = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: monday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    monday,
    "2026-11-23T09:00:00Z",
  );
  state = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: wednesday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "excused",
    },
    wednesday,
    "2026-11-25T09:00:00Z",
  );
  state = applyRoutineCommand(
    state,
    { action: "routine-close-day", date: monday },
    monday,
    "2026-11-23T23:00:00Z",
  );
  state = applyRoutineCommand(
    state,
    { action: "routine-close-day", date: wednesday },
    wednesday,
    "2026-11-25T09:00:00Z",
  );

  expect(routineStreaksForDate(state, wednesday)[0]).toMatchObject({
    current: 1,
    best: 1,
    todayStatus: "excused",
  });

  state = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: "2026-11-27",
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    "2026-11-27",
    "2026-11-27T09:00:00Z",
  );
  expect(routineStreaksForDate(state, "2026-11-27")[0].current).toBe(1);
  state = applyRoutineCommand(
    state,
    { action: "routine-close-day", date: "2026-11-27" },
    "2026-11-27",
    "2026-11-27T23:00:00Z",
  );
  expect(routineStreaksForDate(state, "2026-11-27")[0]).toMatchObject({
    current: 2,
    best: 2,
  });
});

it("allows excused only on routine occurrences, not ordinary plan blocks", () => {
  const routineStatus = {
    action: "routine-status",
    routineId,
    originalDate: monday,
    version: create.changeId,
    changeId: crypto.randomUUID(),
    status: "excused",
  } satisfies RoutineCommand;
  expect(planCommandSchema.safeParse(routineStatus).success).toBe(true);
  expect(() =>
    applyRoutineCommand(initial(), routineStatus, monday, now),
  ).toThrow("Only tracked routines can be excused");
  expect(
    planCommandSchema.safeParse({
      action: "status",
      id: crypto.randomUUID(),
      version: now,
      status: "excused",
    }).success,
  ).toBe(false);
});

it("requires a scope and removes one occurrence without changing the rest of its routine", () => {
  const state = initial();
  const occurrence = weekOccurrences(state, monday).find(
    (entry) => entry.originalDate === wednesday,
  )!;
  const command = {
    action: "routine-delete",
    scope: "one",
    routineId,
    originalDate: wednesday,
    version: occurrence.version,
    changeId: crypto.randomUUID(),
  } satisfies RoutineCommand;
  expect(planCommandSchema.safeParse(command).success).toBe(true);
  expect(
    planCommandSchema.safeParse({ ...command, originalDate: undefined })
      .success,
  ).toBe(false);
  const next = applyRoutineCommand(state, command, monday, now);
  expect(applyRoutineCommand(next, command, monday, now)).toBe(next);
  expect(
    weekOccurrences(next, monday).map((entry) => entry.originalDate),
  ).toEqual([monday, "2026-11-27"]);
  expect(weekOccurrences(next, nextMonday)).toHaveLength(3);
});

it("deletes a whole routine and its occurrence exceptions", () => {
  const state = initial();
  const marked = applyRoutineCommand(
    state,
    {
      action: "routine-status",
      routineId,
      originalDate: monday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    monday,
    now,
  );
  const next = applyRoutineCommand(
    marked,
    {
      action: "routine-delete",
      scope: "all",
      routineId,
      version: create.changeId,
      changeId: crypto.randomUUID(),
    },
    monday,
    now,
  );
  expect(next).toEqual(emptyRoutines);
  expect(weekOccurrences(next, monday)).toEqual([]);
});

it("starts weeks on Monday even at the end of the week, and expands selected days only", () => {
  expect(weekDates(sunday)).toMatchObject([
    monday,
    "2026-11-24",
    wednesday,
    "2026-11-26",
    "2026-11-27",
    "2026-11-28",
    sunday,
  ]);
  expect(
    weekOccurrences(initial(), sunday).map((entry) => entry.originalDate),
  ).toEqual([monday, wednesday, "2026-11-27"]);
});

it("moves exactly one occurrence into the destination week and leaves next Wednesday unchanged", () => {
  const state = initial();
  const source = weekOccurrences(state, monday).find(
    (item) => item.originalDate === wednesday,
  )!;
  const move = {
    action: "routine-move",
    routineId,
    originalDate: wednesday,
    version: source.version,
    changeId: crypto.randomUUID(),
    booking: { ...source.booking, date: nextMonday, time: "09:00" },
  } satisfies RoutineCommand;
  const moved = applyRoutineCommand(state, move, monday, now);
  expect(applyRoutineCommand(moved, move, monday, now)).toBe(moved);
  expect(
    weekOccurrences(
      routineStateForDates(moved, weekDates(monday)),
      monday,
    ).some((item) => item.id === source.id),
  ).toBe(false);
  const destination = routineStateForDates(moved, weekDates(nextMonday));
  const occurrences = weekOccurrences(destination, nextMonday);
  expect(
    occurrences.find((item) => item.id === source.id)?.booking,
  ).toMatchObject({ date: nextMonday, time: "09:00" });
  expect(
    occurrences.find((item) => item.originalDate === "2026-12-02")?.booking
      .time,
  ).toBe("08:00");
});

it("preserves skipped and completed history when editing this and future, including pause", () => {
  const base = initial();
  const skipped = applyRoutineCommand(
    base,
    {
      action: "routine-status",
      routineId,
      originalDate: wednesday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "skipped",
    },
    monday,
    now,
  );
  const done = applyRoutineCommand(
    skipped,
    {
      action: "routine-status",
      routineId,
      originalDate: monday,
      version: create.changeId,
      changeId: crypto.randomUUID(),
      status: "done",
    },
    monday,
    now,
  );
  const edit = {
    ...create,
    version: create.changeId,
    changeId: crypto.randomUUID(),
    from: wednesday,
    schedule: { ...schedule, time: "10:00" },
  };
  const revised = applyRoutineCommand(done, edit, monday, now);
  const week = weekOccurrences(revised, monday);
  expect(week.find((item) => item.originalDate === wednesday)).toMatchObject({
    status: "skipped",
    booking: { time: "08:00" },
  });
  expect(week.find((item) => item.originalDate === monday)).toMatchObject({
    status: "done",
    booking: { time: "08:00" },
    completedAt: now,
  });
  expect(
    week.find((item) => item.originalDate === "2026-11-27")?.booking.time,
  ).toBe("10:00");
  expect(() =>
    applyRoutineCommand(
      revised,
      { ...edit, changeId: crypto.randomUUID() },
      monday,
      now,
    ),
  ).toThrow("changed");
  const paused = applyRoutineCommand(
    revised,
    {
      ...edit,
      version: edit.changeId,
      changeId: crypto.randomUUID(),
      from: nextMonday,
      schedule: { ...edit.schedule, paused: true },
    },
    monday,
    now,
  );
  expect(weekOccurrences(paused, nextMonday)).toEqual([]);
  expect(weekOccurrences(paused, monday)).toEqual(week);
});

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("loads an existing notebook and persists rules alongside its bookings", async () => {
  const legacy = {
    tasks: [],
    plan: {
      zone: "Asia/Kolkata",
      blocks: [
        {
          id: crypto.randomUUID(),
          task_id: null,
          title: "Lunch",
          kind: "commitment",
          booking: { date: wednesday, time: "12:00", minutes: 30 },
          status: "open",
          updated_at: now,
        },
      ],
    },
  };
  store.set("little-list.tasks.v1", JSON.stringify(legacy));
  const gateway = createPlannerGateway("local");
  expect(
    (await gateway.list(monday, undefined, "week")).routineState.routines,
  ).toEqual([]);
  await gateway.write(create);
  await gateway.write({ action: "routine-close-day", date: monday });
  const week = await createPlannerGateway("local").list(
    monday,
    undefined,
    "week",
  );
  expect(week.blocks).toEqual([
    {
      ...legacy.plan.blocks[0],
      actual_minutes: null,
      recorded_at: null,
    },
  ]);
  expect(weekOccurrences(week.routineState, monday)).toHaveLength(3);
  expect(week.routineState.closedDates).toContain(monday);
  expect((await gateway.list(monday)).blocks).toEqual([]);
});

it("enforces the home time zone boundary when a rule starts", async () => {
  const gateway = createPlannerGateway("local");
  await gateway.write({ action: "zone", zone: "Asia/Kolkata" });
  vi.setSystemTime(new Date("2026-11-22T20:00:00Z"));
  await expect(
    gateway.write({ ...create, from: "2026-11-22" }),
  ).rejects.toThrow("today or later");
  await gateway.write(create);
  expect((await gateway.list(monday)).routineState.routines).toHaveLength(1);
});

it("persists a deleted routine occurrence and the later whole-routine choice", async () => {
  const gateway = createPlannerGateway("local");
  await gateway.write({ action: "zone", zone: "Asia/Kolkata" });
  await gateway.write(create);
  const first = (await gateway.list(monday, undefined, "week")).routineState;
  const occurrence = weekOccurrences(first, monday).find(
    (entry) => entry.originalDate === wednesday,
  )!;
  await gateway.write({
    action: "routine-delete",
    scope: "one",
    routineId,
    originalDate: wednesday,
    version: occurrence.version,
    changeId: crypto.randomUUID(),
  });
  const saved = (await gateway.list(monday, undefined, "week")).routineState;
  expect(weekOccurrences(saved, monday)).toHaveLength(2);
  await gateway.write({
    action: "routine-delete",
    scope: "all",
    routineId,
    version: create.changeId,
    changeId: crypto.randomUUID(),
  });
  expect((await gateway.list(monday, undefined, "week")).routineState).toEqual(
    emptyRoutines,
  );
});
