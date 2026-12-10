import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPlannerGateway } from "@/features/planner/client/gateway";
import {
  homeDate,
  planCommandSchema,
  type PlanCommand,
} from "@/features/planner/domain/plan";
import { createGateway } from "@/features/tasks/client/task-gateway";
import { createTaskSchema } from "@/features/tasks/domain/task";

const date = "2026-11-23";
const booking = { date, time: null, minutes: 30 };
const store = new Map<string, string>();
const planner = createPlannerGateway("local");
const tasks = createGateway("local");

beforeEach(async () => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  await planner.write({ action: "zone", zone: "Asia/Kolkata" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("rejects a changed create payload after the original request already saved", async () => {
  const command = {
    action: "one-off" as const,
    id: crypto.randomUUID(),
    task: { id: crypto.randomUUID(), title: "Original" },
    booking,
  };
  await planner.write(command);
  await planner.write(command);
  await expect(
    planner.write({
      ...command,
      task: { ...command.task, title: "Changed after timeout" },
    }),
  ).rejects.toThrow("changed");
  expect(
    (await planner.list(date)).linked.find(
      (task) => task.id === command.task.id,
    )?.title,
  ).toBe("Original");
});

it("preserves a fixed slot when an edit omits the fixed property", async () => {
  const id = crypto.randomUUID();
  await planner.write({
    action: "one-off",
    id,
    task: { id: crypto.randomUUID(), title: "Appointment" },
    booking,
    fixed: true,
  });
  const block = (await planner.list(date)).blocks.find(
    (item) => item.id === id,
  )!;
  await planner.write({
    action: "edit",
    id,
    version: block.updated_at,
    booking: { ...booking, time: "10:00" },
  });
  expect(
    (await planner.list(date)).blocks.find((item) => item.id === id)?.fixed,
  ).toBe(true);
});

it("rejects saving completion of a future one-off until its start time", async () => {
  vi.setSystemTime(new Date("2026-11-23T03:29:00Z"));
  const id = crypto.randomUUID();
  await planner.write({
    action: "one-off",
    id,
    task: { id: crypto.randomUUID(), title: "Morning plan" },
    booking: { date, time: "09:00", minutes: 30 },
  });
  const block = (await planner.list(date)).blocks.find(
    (item) => item.id === id,
  )!;
  const command = {
    action: "status" as const,
    id,
    version: block.updated_at,
    status: "done" as const,
  };
  await expect(planner.write(command)).rejects.toThrow("once it starts");
  expect(
    (await planner.list(date)).blocks.find((item) => item.id === id)?.status,
  ).toBe("open");
  vi.setSystemTime(new Date("2026-11-23T03:30:00Z"));
  await planner.write(command);
  expect(
    (await planner.list(date)).blocks.find((item) => item.id === id)?.status,
  ).toBe("done");
});

it("accepts fixed blocks without the old commitment creation type", () => {
  expect(
    planCommandSchema.safeParse({
      action: "one-off",
      id: crypto.randomUUID(),
      task: { id: crypto.randomUUID(), title: "Dentist" },
      booking,
      fixed: true,
    }).success,
  ).toBe(true);
  expect(
    planCommandSchema.safeParse({
      action: "commitment",
      id: crypto.randomUUID(),
      title: "Dentist",
      booking,
    }).success,
  ).toBe(false);
});

it("keeps Planner one-offs out of Tasks and preserves the original booking", async () => {
  const taskId = crypto.randomUUID();
  const command = {
    action: "one-off",
    id: crypto.randomUUID(),
    task: { id: taskId, title: "Pick up milk" },
    booking,
  } satisfies PlanCommand;
  await planner.write(command);
  await planner.write(command);
  expect((await tasks.list()).tasks).toEqual([]);
  expect((await planner.list(date)).blocks).toMatchObject([
    { id: command.id, task_id: taskId },
  ]);
  await tasks.create(
    createTaskSchema.parse({ id: crypto.randomUUID(), title: "Another task" }),
  );
  expect((await tasks.list()).tasks.some(({ id }) => id === taskId)).toBe(
    false,
  );
  expect((await planner.list(date)).blocks).toMatchObject([
    { id: command.id, task_id: taskId },
  ]);
});

it("adds an undated progress item without exposing it in Little List", async () => {
  const command = {
    action: "progress-create",
    taskId: crypto.randomUUID(),
    title: "Complete course",
    estimatedMinutes: 240,
  } satisfies PlanCommand;
  await planner.write(command);
  await planner.write(command);

  const plan = await planner.list(date);
  expect(plan.blocks).toEqual([]);
  expect(plan.effort).toMatchObject([
    {
      id: command.taskId,
      title: command.title,
      show_in_tasks: false,
      estimated_minutes: 240,
      recorded_minutes: 0,
    },
  ]);
  expect((await tasks.list()).tasks).toEqual([]);

  await expect(
    planner.write({ ...command, title: "Changed after timeout" }),
  ).rejects.toThrow("changed");
});

it("keeps a linked session and its dated history across task changes, including deletion and restore", async () => {
  const id = crypto.randomUUID();
  const blockId = crypto.randomUUID();
  await tasks.create(
    createTaskSchema.parse({
      id,
      title: "Prepare portfolio",
      due_date: "2026-11-27",
    }),
  );
  await planner.write({ action: "link", id: blockId, taskId: id, booking });
  const [block] = (await planner.list(date)).blocks;
  await planner.write({
    action: "status",
    id: blockId,
    version: block.updated_at,
    status: "done",
  });
  expect((await tasks.list()).tasks[0]).toMatchObject({
    due_date: "2026-11-27",
    status: "todo",
  });
  await tasks.update(id, { deleted_at: "2026-11-23T09:00:00Z" });
  const deleted = await planner.list(date);
  expect(deleted.blocks[0]).toMatchObject({ id: blockId, status: "done" });
  expect(deleted.linked[0].deleted_at).toBeTruthy();
  await tasks.update(id, { deleted_at: null });
  expect((await planner.list(date)).linked[0].deleted_at).toBeNull();
});

it("keeps the Little List source on a Progress booking and prevents duplicates", async () => {
  const sourceTaskId = crypto.randomUUID();
  await tasks.create(
    createTaskSchema.parse({
      id: sourceTaskId,
      title: "Read a course",
    }),
  );
  const progressTaskId = crypto.randomUUID();
  const command = {
    action: "one-off" as const,
    id: crypto.randomUUID(),
    sourceTaskId,
    task: {
      id: progressTaskId,
      title: "Read a course",
      estimated_minutes: 240,
    },
    booking,
  };

  await planner.write(command);

  const scheduled = await planner.list(null, sourceTaskId);
  expect(scheduled.blocks).toMatchObject([
    {
      id: command.id,
      task_id: progressTaskId,
      source_task_id: sourceTaskId,
    },
  ]);
  await expect(
    planner.write({
      ...command,
      id: crypto.randomUUID(),
      task: { ...command.task, id: crypto.randomUUID() },
    }),
  ).rejects.toThrow("already scheduled");
});

it("rejects stale moves and bookings that extend past their home day", async () => {
  const id = crypto.randomUUID();
  await planner.write({
    action: "one-off",
    id,
    task: { id: crypto.randomUUID(), title: "Dentist" },
    booking: { ...booking, time: "10:00" },
    fixed: true,
  });
  const [{ updated_at: version }] = (await planner.list(date)).blocks;
  const move = {
    action: "edit",
    id,
    version,
    booking: { ...booking, time: "11:00" },
  } satisfies PlanCommand;
  await planner.write(move);
  await expect(planner.write(move)).rejects.toThrow("changed");
  await expect(
    planner.write({ ...move, booking: { ...booking, time: "23:45" } }),
  ).rejects.toThrow("midnight");
  expect((await planner.list(date)).blocks[0].booking.time).toBe("11:00");
  expect(homeDate("Asia/Kolkata", new Date("2026-11-22T19:00:00Z"))).toBe(date);
});

it("does not leave half a new one-off behind when browser storage rejects the save", async () => {
  const setItem = vi.fn(() => {
    throw new Error("Quota");
  });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem,
  });
  await expect(
    planner.write({
      action: "one-off",
      id: crypto.randomUUID(),
      task: {
        id: crypto.randomUUID(),
        title: "Quick errand",
      },
      booking,
    }),
  ).rejects.toThrow("could not save");
  expect(setItem).toHaveBeenCalledTimes(1);
  expect((await tasks.list()).tasks).toHaveLength(0);
  expect((await planner.list(date)).blocks).toHaveLength(0);
});

it("keeps progress on one task across blocks and preserves each block's flexibility", async () => {
  const taskId = crypto.randomUUID();
  const firstId = crypto.randomUUID();
  const secondId = crypto.randomUUID();
  await planner.write({
    action: "one-off",
    id: firstId,
    task: { id: taskId, title: "Learn the course", estimated_minutes: 240 },
    booking: { date, time: "09:00", minutes: 30 },
    fixed: true,
  });
  const [first] = (await planner.list(date)).blocks;
  expect(first).toMatchObject({ kind: "session", fixed: true });
  await planner.write({
    action: "status",
    id: firstId,
    version: first.updated_at,
    status: "done",
    actualMinutes: 30,
  });
  await planner.write({
    action: "link",
    id: secondId,
    taskId,
    booking: { date, time: "10:00", minutes: 30 },
    fixed: false,
  });
  const plan = await planner.list(date);
  expect(plan.blocks).toMatchObject([
    { id: firstId, task_id: taskId, fixed: true, status: "done" },
    { id: secondId, task_id: taskId, fixed: false, status: "open" },
  ]);
  expect(plan.effort).toMatchObject([
    { id: taskId, recorded_minutes: 30, estimated_minutes: 240 },
  ]);
  expect((await tasks.list()).tasks).toEqual([]);
});

it("removes a single linked block without deleting its Little List task", async () => {
  const taskId = crypto.randomUUID();
  await tasks.create(
    createTaskSchema.parse({ id: taskId, title: "Pay bills" }),
  );
  const id = crypto.randomUUID();
  await planner.write({ action: "link", id, taskId, booking });
  const [block] = (await planner.list(date)).blocks;
  await planner.write({ action: "remove", id, version: block.updated_at });
  expect((await planner.list(date)).blocks).toHaveLength(0);
  expect((await tasks.list()).tasks[0]).toMatchObject({
    id: taskId,
    deleted_at: null,
  });
});

it("removes only one progress block or deletes its entire Planner task by choice", async () => {
  const taskId = crypto.randomUUID();
  const firstId = crypto.randomUUID();
  const secondId = crypto.randomUUID();
  await planner.write({
    action: "one-off",
    id: firstId,
    task: { id: taskId, title: "Finish course", estimated_minutes: 240 },
    booking,
  });
  await planner.write({
    action: "link",
    id: secondId,
    taskId,
    booking: { ...booking, date: "2026-11-24" },
  });
  const [first] = (await planner.list(date)).blocks;
  await planner.write({
    action: "remove",
    id: firstId,
    version: first.updated_at,
  });
  expect((await planner.list("2026-11-24")).blocks).toHaveLength(1);
  expect((await planner.list("2026-11-24")).effort).toHaveLength(1);
  const [second] = (await planner.list("2026-11-24")).blocks;
  await planner.write({
    action: "delete-task",
    id: secondId,
    version: second.updated_at,
  });
  expect((await planner.list("2026-11-24")).blocks).toHaveLength(0);
  expect((await planner.list("2026-11-24")).effort).toHaveLength(0);
});
