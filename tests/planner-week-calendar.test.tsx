// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { weekDates } from "../src/features/planner/domain/calendar";
import { arrangeCalendarItems } from "../src/features/planner/domain/calendar-layout";
import {
  WeekCalendar,
  type WeekCalendarEntry,
} from "../src/features/planner/components/week-calendar";

afterEach(cleanup);

it("keeps simultaneous plans aligned and places their overlap in side-by-side lanes", () => {
  const entries = [
    { start: "08:00", duration: 90 },
    { start: "08:00", duration: 60 },
    { start: "09:00", duration: 75 },
  ];
  const placed = arrangeCalendarItems(entries, 7 * 60, 1.4);

  expect(placed[0].placement.top).toBe(placed[1].placement.top);
  expect(placed[0].placement.lane).not.toBe(placed[1].placement.lane);
  expect(placed.map(({ placement }) => placement.lanes)).toEqual([2, 2, 2]);
  expect(placed[2].placement.top).toBeGreaterThan(placed[1].placement.top);
});

it("shows all seven days, keeps anytime plans in the count, and opens the selected day", () => {
  const choose = vi.fn();
  const date = "2026-12-05";
  const entries: WeekCalendarEntry[] = [
    {
      id: "overlap",
      date,
      start: "08:00",
      duration: 90,
      title: "Overlapping",
      time: "8:00 AM–9:30 AM",
      kind: "one-off",
      status: "open",
    },
    {
      id: "breakfast",
      date,
      start: "08:00",
      duration: 60,
      title: "Freshen up and Breakfast",
      time: "8:00 AM–9:00 AM",
      kind: "routine",
      status: "open",
    },
    {
      id: "anytime",
      date,
      start: null,
      duration: 30,
      title: "Read a book",
      time: "Anytime",
      kind: "one-off",
      status: "open",
    },
  ];

  render(
    <WeekCalendar
      dates={weekDates(date)}
      selected={date}
      today={date}
      entries={entries}
      choose={choose}
    />,
  );

  const calendar = within(
    screen.getByRole("region", { name: "Week calendar" }),
  );
  expect(
    calendar.getAllByRole("button", { name: /2026, \d+ plans?/ }),
  ).toHaveLength(7);
  const saturday = calendar.getByRole("button", {
    name: "Saturday, December 5, 2026, 3 plans",
  });
  expect(saturday.getAttribute("aria-pressed")).toBe("true");
  expect(saturday.getAttribute("aria-current")).toBe("date");
  expect(screen.queryByRole("button", { name: /Read a book/ })).toBeNull();

  const overlap = screen.getByRole("button", { name: /Overlapping, 8:00/ });
  const breakfast = screen.getByRole("button", {
    name: /Freshen up and Breakfast, 8:00/,
  });
  expect(overlap.style.top).toBe(breakfast.style.top);
  expect(overlap.style.left).not.toBe(breakfast.style.left);
  fireEvent.click(breakfast);
  expect(choose).toHaveBeenCalledWith(date);

  const scroller = screen.getByRole("region", {
    name: "Week calendar",
  }).firstElementChild as HTMLDivElement;
  vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue({
    left: 0,
    right: 320,
  } as DOMRect);
  vi.spyOn(saturday, "getBoundingClientRect").mockReturnValue({
    left: 600,
    right: 720,
  } as DOMRect);
  fireEvent(window, new Event("resize"));
  expect(scroller.scrollLeft).toBe(400);
});

it("shows a chronological seven-day board for phones without daypart columns", () => {
  const choose = vi.fn();
  const date = "2026-12-05";
  const entries: WeekCalendarEntry[] = [
    {
      id: "office",
      date,
      start: "11:00",
      duration: 60,
      title: "Office",
      time: "11:00 AM–12:00 PM",
      kind: "routine",
      status: "open",
    },
    {
      id: "gym",
      date,
      start: "09:00",
      duration: 60,
      title: "Gym",
      time: "9:00 AM–10:00 AM",
      kind: "routine",
      status: "done",
    },
    {
      id: "breakfast",
      date,
      start: "08:00",
      duration: 60,
      title: "Breakfast",
      time: "8:00 AM–9:00 AM",
      kind: "routine",
      status: "open",
    },
    {
      id: "read",
      date,
      start: null,
      duration: 30,
      title: "Read",
      time: "Anytime",
      kind: "one-off",
      status: "open",
    },
  ];
  render(
    <WeekCalendar
      dates={weekDates(date)}
      selected={date}
      today={date}
      entries={entries}
      choose={choose}
    />,
  );
  const board = screen.getByRole("region", { name: "Week board" });
  const days = within(board).getAllByRole("button");
  expect(days).toHaveLength(7);
  const saturday = within(board).getByRole("button", {
    name: "Saturday, December 5, 2026, 4 plans",
  });
  expect(saturday.textContent).not.toContain("more");
  expect(saturday.textContent).toMatch(/Breakfast.*Gym.*Office.*Read/);
  expect(board.textContent).not.toMatch(/Morning|Afternoon|Evening/);
  fireEvent.click(saturday);
  expect(choose).toHaveBeenCalledWith(date);
});
