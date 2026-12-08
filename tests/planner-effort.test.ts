import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createPlannerGateway } from "@/features/planner/client/gateway";
import { offsetDate } from "@/features/planner/domain/calendar";
import { createGateway } from "@/features/tasks/client/task-gateway";
import { createTaskSchema } from "@/features/tasks/domain/task";

const today = "2026-11-23";
const tomorrow = "2026-11-24";
const store = new Map<string, string>();
const planner = createPlannerGateway("local");
const tasks = createGateway("local");

beforeEach(async () => {
  store.clear();
  vi.setSystemTime(new Date("2026-11-23T10:00:00Z"));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  await planner.write({ action: "zone", zone: "Asia/Kolkata" });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("keeps a progress plan manageable after its estimate is cleared", async () => {
  const id = crypto.randomUUID();
  const taskId = crypto.randomUUID();
  await planner.write({
    action: "one-off",
    id,
    task: { id: taskId, title: "Course", estimated_minutes: 240 },
    booking: { date: today, time: null, minutes: 30 },
  });
  await planner.write({
    action: "estimate",
    taskId,
    previous: 240,
    minutes: null,
  });
  expect(
    (await planner.list(today)).effort.find((task) => task.id === taskId),
  ).toMatchObject({ estimated_minutes: null, recorded_minutes: 0 });
  await planner.write({
    action: "link",
    id: crypto.randomUUID(),
    taskId,
    bookingKind: "session",
    booking: { date: tomorrow, time: null, minutes: 30 },
  });
  await planner.write({
    action: "log-session",
    id: crypto.randomUUID(),
    taskId,
    date: today,
    minutes: 20,
  });
  expect(
    (await planner.list(today)).effort.find((task) => task.id === taskId)
      ?.recorded_minutes,
  ).toBe(20);
});

it("keeps a one-off and its booked session on the same task when adding an estimate", async () => {
  const taskId = crypto.randomUUID();
  const id = crypto.randomUUID();
  const booking = { date: today, time: "08:00", minutes: 45 };
  await planner.write({
    action: "one-off",
    id,
    task: { id: taskId, title: "Course" },
    booking,
  });
  const [original] = (await planner.list(today)).blocks;
  await planner.write({
    action: "estimate",
    taskId,
    previous: null,
    minutes: 240,
  });
  const [session] = (await planner.list(today)).blocks;
  expect(session).toMatchObject({
    id,
    task_id: taskId,
    kind: "session",
    booking,
  });
  await expect(
    planner.write({
      action: "status",
      id,
      version: original.updated_at,
      status: "done",
    }),
  ).rejects.toThrow("changed");
  await planner.write({
    action: "status",
    id,
    version: session.updated_at,
    status: "done",
    actualMinutes: 30,
  });
  const done = await planner.list(today);
  expect(done.blocks[0]).toMatchObject({
    actual_minutes: 30,
    booking,
    status: "done",
  });
  expect(done.effort[0]).toMatchObject({
    id: taskId,
    estimated_minutes: 240,
    recorded_minutes: 30,
    status: "todo",
  });
  expect((await tasks.list()).tasks).toEqual([]);
  expect((await tasks.list()).tasks).toEqual([]);
});

it("keeps estimate edits in sync and preserves history when clearing an estimate", async () => {
  const taskId = crypto.randomUUID();
  const id = crypto.randomUUID();
  await tasks.create(
    createTaskSchema.parse({ id: taskId, title: "Read notes" }),
  );
  const [untracked] = (await planner.list(null, taskId)).effort;
  expect(untracked.estimated_minutes).toBeNull();
  await planner.write({
    action: "estimate",
    taskId,
    previous: null,
    minutes: 60,
  });
  const log = {
    action: "log-session",
    taskId,
    id,
    date: today,
    minutes: 30,
  } as const;
  await planner.write(log);
  await planner.write(log);
  expect((await planner.list(today)).blocks).toHaveLength(1);
  const [done] = (await planner.list(today)).blocks;
  await planner.write({
    action: "status",
    id,
    version: done.updated_at,
    status: "done",
    actualMinutes: 90,
  });
  const [corrected] = (await planner.list(today)).blocks;
  expect(corrected).toMatchObject({
    actual_minutes: 90,
    recorded_at: done.recorded_at,
  });
  expect((await planner.list(tomorrow)).effort[0].recorded_minutes).toBe(90);
  await expect(
    planner.write({ action: "estimate", taskId, previous: null, minutes: 90 }),
  ).rejects.toThrow("changed");
  await planner.write({
    action: "estimate",
    taskId,
    previous: 60,
    minutes: null,
  });
  expect((await planner.list(today)).effort).toEqual([]);
  expect((await planner.list(null, taskId)).effort[0]).toMatchObject({
    estimated_minutes: null,
    recorded_minutes: 90,
  });
  await planner.write({
    action: "status",
    id,
    version: corrected.updated_at,
    status: "open",
  });
  const reopened = await planner.list(null, taskId);
  expect(reopened.blocks[0]).toMatchObject({
    status: "open",
    actual_minutes: null,
    recorded_at: null,
  });
  expect(reopened.effort[0].recorded_minutes).toBe(0);
});

it("counts session history beyond the recent bookings list and excludes skipped and future sessions", async () => {
  const taskId = crypto.randomUUID();
  const futureId = crypto.randomUUID();
  await tasks.create(
    createTaskSchema.parse({ id: taskId, title: "Portfolio" }),
  );
  await planner.write({
    action: "estimate",
    taskId,
    previous: null,
    minutes: 240,
  });
  await planner.write({
    action: "link",
    id: futureId,
    taskId,
    booking: { date: tomorrow, time: "08:30", minutes: 30 },
  });
  const [future] = (await planner.list(tomorrow)).blocks;
  expect(future.kind).toBe("session");
  await expect(
    planner.write({
      action: "log-session",
      id: crypto.randomUUID(),
      taskId,
      date: tomorrow,
      minutes: 25,
    }),
  ).rejects.toThrow("earlier date");
  await expect(
    planner.write({
      action: "status",
      id: futureId,
      version: future.updated_at,
      status: "done",
      actualMinutes: 30,
    }),
  ).rejects.toThrow("once it starts");
  await planner.write({
    action: "status",
    id: futureId,
    version: future.updated_at,
    status: "skipped",
  });
  for (let day = 0; day < 13; day += 1) {
    await planner.write({
      action: "log-session",
      id: crypto.randomUUID(),
      taskId,
      date: offsetDate(today, -day),
      minutes: 20,
    });
  }
  const details = await planner.list(null, taskId);
  expect(details.blocks).toHaveLength(12);
  expect(details.effort[0].recorded_minutes).toBe(260);
  expect(details.effort[0].status).toBe("todo");
});

it("allows a Planner-only task to finish explicitly and retains completed and future sessions", async () => {
  const taskId = crypto.randomUUID();
  const id = crypto.randomUUID();
  await planner.write({
    action: "one-off",
    id,
    task: {
      id: taskId,
      title: "Practice",
      estimated_minutes: 60,
    },
    booking: { date: today, time: null, minutes: 30 },
  });
  expect((await planner.list(null, taskId)).effort).toEqual([]);
  const [session] = (await planner.list(today)).blocks;
  await planner.write({
    action: "status",
    id,
    version: session.updated_at,
    status: "done",
    actualMinutes: 30,
  });
  await planner.write({
    action: "link",
    id: crypto.randomUUID(),
    taskId,
    booking: { date: tomorrow, time: null, minutes: 30 },
  });
  await planner.write({ action: "finish", taskId });
  const history = await planner.list(today);
  expect(history.effort).toEqual([]);
  expect(history.blocks[0].actual_minutes).toBe(30);
  const upcoming = await planner.list(tomorrow);
  expect(upcoming.blocks[0].status).toBe("open");
  expect(upcoming.linked[0].status).toBe("done");
});
