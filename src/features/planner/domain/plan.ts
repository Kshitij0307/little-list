import { z } from "zod";
import {
  dateOnly,
  taskFieldsSchema,
  taskSchema,
} from "@/features/tasks/domain/task";
import {
  emptyRoutines,
  moveOccurrenceSchema,
  planStatusSchema,
  closeRoutineDaySchema,
  routineStateSchema,
  routineStreakSchema,
  deleteRoutineSchema,
  saveRoutineSchema,
  updateOccurrenceStatusSchema,
} from "./routines";
import { roadmapSchema, saveRoadmapSchema } from "./roadmap";
import { endsByMidnight } from "./time-range";

export { homeDate, offsetDate, weekDates } from "./calendar";

export const zoneSchema = z
  .string()
  .max(100)
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: zone });
      return true;
    } catch {
      return false;
    }
  }, "Choose a valid home time zone.");

export const bookingSchema = z
  .object({
    date: dateOnly,
    time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .nullable(),
    minutes: z.number().int().min(1).max(1440),
  })
  .strict()
  .refine(({ time, minutes }) => {
    return !time || endsByMidnight(time, minutes);
  }, "The block must end by midnight.");

export const blockSchema = z.object({
  id: z.uuid(),
  task_id: z.uuid().nullable(),
  source_task_id: z.uuid().nullable().optional(),
  title: z.string().nullable(),
  kind: z.enum(["one-off", "session", "commitment"]),
  fixed: z.boolean().optional(),
  booking: bookingSchema,
  status: planStatusSchema,
  actual_minutes: bookingSchema.shape.minutes.nullable().default(null),
  recorded_at: z.iso.datetime({ offset: true }).nullable().default(null),
  updated_at: z.iso.datetime({ offset: true }),
});

export const planSchema = z.object({
  zone: zoneSchema.nullable(),
  blocks: z.array(blockSchema),
  routineState: routineStateSchema.default(emptyRoutines),
  roadmaps: z.array(roadmapSchema).default([]),
});
const linkedTaskSchema = taskSchema.pick({
  id: true,
  title: true,
  status: true,
  deleted_at: true,
  show_in_tasks: true,
  estimated_minutes: true,
});
const progressItemSchema = linkedTaskSchema.extend({
  recorded_minutes: z.number().int().nonnegative(),
});
export const planReadSchema = planSchema.extend({
  userId: z.string().nullable(),
  linked: z.array(linkedTaskSchema),
  effort: z.array(progressItemSchema).default([]),
  routineStreaks: z.array(routineStreakSchema).default([]),
});

const createTask = z.object({
  id: z.uuid(),
  title: taskFieldsSchema.shape.title,
  estimated_minutes: taskSchema.shape.estimated_minutes.optional(),
});

export const planCommandSchema = z
  .discriminatedUnion("action", [
    z.object({ action: z.literal("zone"), zone: zoneSchema }).strict(),
    z
      .object({
        action: z.literal("one-off"),
        id: z.uuid(),
        sourceTaskId: z.uuid().optional(),
        task: createTask.strict(),
        booking: bookingSchema,
        fixed: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        action: z.literal("link"),
        id: z.uuid(),
        taskId: z.uuid(),
        sourceTaskId: z.uuid().optional(),
        bookingKind: z.enum(["one-off", "session"]).optional(),
        booking: bookingSchema,
        fixed: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        action: z.literal("progress-create"),
        taskId: z.uuid(),
        title: taskFieldsSchema.shape.title,
        estimatedMinutes: z.number().int().min(1).max(60_000),
      })
      .strict(),
    z
      .object({
        action: z.literal("estimate"),
        taskId: z.uuid(),
        previous: taskSchema.shape.estimated_minutes.removeDefault(),
        minutes: taskSchema.shape.estimated_minutes.removeDefault(),
      })
      .strict(),
    z.object({ action: z.literal("finish"), taskId: z.uuid() }).strict(),
    z
      .object({
        action: z.literal("log-session"),
        id: z.uuid(),
        taskId: z.uuid(),
        date: dateOnly,
        minutes: bookingSchema.shape.minutes,
      })
      .strict(),
    z
      .object({
        action: z.literal("edit"),
        id: z.uuid(),
        version: blockSchema.shape.updated_at,
        booking: bookingSchema,
        fixed: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        action: z.literal("status"),
        id: z.uuid(),
        version: blockSchema.shape.updated_at,
        status: blockSchema.shape.status,
        actualMinutes: bookingSchema.shape.minutes.optional(),
      })
      .strict(),
    z
      .object({
        action: z.literal("remove"),
        id: z.uuid(),
        version: blockSchema.shape.updated_at,
      })
      .strict(),
    z
      .object({
        action: z.literal("delete-task"),
        id: z.uuid(),
        version: blockSchema.shape.updated_at,
      })
      .strict(),
    saveRoadmapSchema,
    deleteRoutineSchema,
    closeRoutineDaySchema,
    saveRoutineSchema,
    moveOccurrenceSchema,
    updateOccurrenceStatusSchema,
  ])
  .superRefine((command, ctx) => {
    if (
      command.action === "link" &&
      command.sourceTaskId !== undefined &&
      command.sourceTaskId !== command.taskId
    ) {
      ctx.addIssue({
        code: "custom",
        message: "The scheduled task must match the selected Little List task.",
        path: ["sourceTaskId"],
      });
    }
    if (
      command.action === "status" &&
      command.actualMinutes !== undefined &&
      command.status !== "done"
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Record time when completing a session.",
      });
    }
  });

export type Plan = z.infer<typeof planSchema>;
export type PlanRead = z.infer<typeof planReadSchema>;
export type PlanCommand = z.infer<typeof planCommandSchema>;
export type Booking = z.infer<typeof bookingSchema>;
export type Block = z.infer<typeof blockSchema>;
export type LinkedTask = z.infer<typeof linkedTaskSchema>;
export type ProgressItem = z.infer<typeof progressItemSchema>;
