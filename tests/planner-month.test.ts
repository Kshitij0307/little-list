import { expect, it, vi } from "vitest";
import { createPlannerGateway } from "@/features/planner/client/gateway";
import { calendarDates, offsetMonth } from "@/features/planner/domain/calendar";
import {
  occurrencesForDates,
  emptyRoutines,
  type Routine,
  type RoutineState,
} from "@/features/planner/domain/routines";

it("returns only dates in the selected month, including leap days", () => {
  const dates = calendarDates("2028-02-14", "month");
  expect(dates).toHaveLength(29);
  expect(dates[0]).toBe("2028-02-01");
  expect(dates.at(-1)).toBe("2028-02-29");
  expect(calendarDates("2027-02-14", "month")).toHaveLength(28);
});

it("moves by calendar month and clamps long months at the destination boundary", () => {
  expect(offsetMonth("2026-01-31", 1)).toBe("2026-02-28");
  expect(offsetMonth("2028-03-31", -1)).toBe("2028-02-29");
  expect(offsetMonth("2026-12-15", 1)).toBe("2027-01-15");
});

it("returns tasks and moved routines only on their booked month and preserves their status", async () => {
  const routine = {
    id: crypto.randomUUID(),
    rules: [
      {
        from: "2026-11-01",
        version: crypto.randomUUID(),
        schedule: {
          title: "Gym",
          time: "08:00",
          minutes: 30,
          days: [1],
          paused: false,
        },
      },
    ],
  } satisfies Routine;
  const exception = {
    routineId: routine.id,
    originalDate: "2026-11-30",
    title: "Gym",
    version: crypto.randomUUID(),
    booking: { date: "2026-12-01", time: "09:00", minutes: 30 },
    status: "done",
    completedAt: "2026-12-01T04:30:00Z",
  } satisfies RoutineState["exceptions"][number];
  const commitment = {
    id: crypto.randomUUID(),
    task_id: null,
    title: "Dentist",
    kind: "commitment",
    booking: { date: "2026-11-05", time: "13:00", minutes: 45 },
    status: "open",
    updated_at: "2026-11-05T06:00:00Z",
  };
  const saved = JSON.stringify({
    tasks: [],
    plan: {
      zone: "Asia/Kolkata",
      blocks: [commitment],
      routineState: {
        ...emptyRoutines,
        routines: [routine],
        exceptions: [exception],
      },
    },
  });
  vi.stubGlobal("localStorage", { getItem: () => saved });
  try {
    const gateway = createPlannerGateway("local");
    const november = await gateway.list("2026-11-15", undefined, "month");
    const december = await gateway.list("2026-12-01", undefined, "month");
    expect(november.blocks).toEqual([
      { ...commitment, actual_minutes: null, recorded_at: null },
    ]);
    expect(december.blocks).toEqual([]);
    expect(
      occurrencesForDates(
        november.routineState,
        calendarDates("2026-11-15", "month"),
      ).some((entry) => entry.originalDate === exception.originalDate),
    ).toBe(false);
    expect(
      occurrencesForDates(
        december.routineState,
        calendarDates("2026-12-01", "month"),
      ).filter((entry) => entry.originalDate === exception.originalDate),
    ).toMatchObject([{ status: "done", booking: exception.booking }]);
  } finally {
    vi.unstubAllGlobals();
  }
});
