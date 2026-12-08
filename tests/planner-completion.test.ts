import { expect, it } from "vitest";
import { canCompletePlan } from "@/features/planner/domain/completion";
import {
  applyRoutineCommand,
  emptyRoutines,
} from "@/features/planner/domain/routines";

it("unlocks at the scheduled start in the planner timezone", () => {
  const now = new Date("2026-12-08T03:30:00Z"); // 9 AM in Kolkata
  const eligible = (date: string, time: string | null) =>
    canCompletePlan({ date, time }, "Asia/Kolkata", now);
  expect(eligible("2026-12-08", "09:01")).toBe(false);
  expect(eligible("2026-12-08", "09:00")).toBe(true);
  expect(eligible("2026-12-08", "08:59")).toBe(true);
  expect(eligible("2026-12-08", null)).toBe(true);
  expect(eligible("2026-12-09", null)).toBe(false);
  expect(eligible("2026-12-09", "00:00")).toBe(false);
  expect(eligible("2026-12-07", "23:59")).toBe(true);
});

it("uses a moved routine's actual booking rather than its original date", () => {
  const routineId = crypto.randomUUID();
  const version = crypto.randomUUID();
  const originalDate = "2026-12-07";
  const state = {
    ...emptyRoutines,
    exceptions: [
      {
        routineId,
        originalDate,
        version,
        title: "Gym",
        booking: { date: "2026-12-08", time: "10:00", minutes: 30 },
        status: "open" as const,
        completedAt: null,
      },
    ],
  };
  const command = {
    action: "routine-status" as const,
    routineId,
    originalDate,
    version,
    changeId: crypto.randomUUID(),
    status: "done" as const,
  };
  expect(() =>
    applyRoutineCommand(
      state,
      command,
      "2026-12-08",
      "2026-12-08T03:30:00Z",
      "Asia/Kolkata",
    ),
  ).toThrow("once it starts");
  expect(
    applyRoutineCommand(
      state,
      command,
      "2026-12-08",
      "2026-12-08T04:30:00Z",
      "Asia/Kolkata",
    ).exceptions[0].status,
  ).toBe("done");
});
