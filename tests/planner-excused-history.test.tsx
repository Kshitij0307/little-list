// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MonthCalendar } from "@/features/planner/components/month-calendar";
import { WeekCalendar } from "@/features/planner/components/week-calendar";
import { AgendaCard } from "@/features/planner/components/agenda-card";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the excused outcome clearly on day cards", () => {
  render(
    <AgendaCard
      id="routine-occurrence"
      title="Gym"
      time="9:00 AM–10:00 AM"
      detail="1h · Excused · streak kept"
      kind="Routine"
      status="excused"
      active={false}
      actions={[]}
      chooseAction={() => {}}
      busy={false}
    />,
  );

  expect(screen.getByText("1h · Excused · streak kept")).toBeTruthy();
});

it("shows excused occurrences as their own marked state in week history", () => {
  const { container } = render(
    <WeekCalendar
      dates={["2026-12-07"]}
      selected="2026-12-07"
      today="2026-12-07"
      entries={[
        {
          id: "routine-occurrence",
          date: "2026-12-07",
          start: "09:00",
          duration: 60,
          title: "Gym",
          time: "9:00 AM–10:00 AM",
          kind: "routine",
          status: "excused",
        },
      ]}
      choose={() => {}}
    />,
  );

  expect(container.querySelectorAll('[data-status="excused"]')).toHaveLength(2);
  expect(container.textContent).toContain("Excused · 9:00 AM");
});

it("marks excused days distinctly in the month calendar and explains the mark", () => {
  render(
    <MonthCalendar
      dates={["2026-12-07"]}
      selected="2026-12-07"
      today="2026-12-07"
      counts={
        new Map([
          [
            "2026-12-07",
            {
              total: 1,
              done: 0,
              skipped: 0,
              excused: 1,
              statuses: ["excused"],
            },
          ],
        ])
      }
      choose={() => {}}
    />,
  );

  expect(
    screen.getByRole("button", {
      name: /1 item, 0 done, 0 skipped, 1 excused/,
    }),
  ).toBeTruthy();
  expect(screen.getByText("Excused · streak kept")).toBeTruthy();
  expect(document.querySelector('i[data-status="excused"]')).toBeTruthy();
});
