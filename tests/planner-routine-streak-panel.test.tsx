// @vitest-environment jsdom
import { expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { RoutineStreakPanel } from "@/features/planner/components/routine-panels";
import type {
  Routine,
  RoutineStreak,
} from "@/features/planner/domain/routines";

const routine: Routine = {
  id: "33333333-3333-4333-8333-333333333333",
  rules: [
    {
      from: "2026-12-07",
      version: "44444444-4444-4444-8444-444444444444",
      schedule: {
        title: "Gym",
        days: [1, 2, 3, 4, 5, 6, 7],
        time: "23:00",
        minutes: 60,
        paused: false,
        trackStreak: true,
      },
    },
  ],
};

function streak(
  todayClosed: boolean,
  todayStatus: RoutineStreak["todayStatus"],
): RoutineStreak {
  return {
    routineId: routine.id,
    current: 4,
    best: 6,
    paused: false,
    todayClosed,
    todayStatus,
    nextDate: null,
  };
}

it("shows that today's done status is pending until the day is closed", () => {
  render(
    <RoutineStreakPanel
      routines={[routine]}
      streaks={[streak(false, "done")]}
      today="2026-12-07"
    />,
  );

  expect(screen.getByText("Done today · close day to update")).toBeTruthy();
  expect(screen.getByText("4")).toBeTruthy();
});

it("shows an open routine as missed after its day is closed", () => {
  render(
    <RoutineStreakPanel
      routines={[routine]}
      streaks={[streak(true, "open")]}
      today="2026-12-07"
    />,
  );

  expect(screen.getByText("Missed today")).toBeTruthy();
});
