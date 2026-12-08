// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  DayCalendar,
  type CalendarItem,
} from "../src/features/planner/components/day-calendar";

afterEach(cleanup);

it("places blocks with the same start time on the same timeline row", () => {
  const items: CalendarItem[] = [
    { id: "first", start: "08:00", duration: 90 },
    { id: "second", start: "08:00", duration: 60 },
  ].map((item) => ({
    ...item,
    render: (placement) => (
      <li data-testid={item.id} style={{ top: placement.top }} />
    ),
    renderMobile: () => <li />,
  }));

  render(<DayCalendar items={items} empty={null} />);

  expect(screen.getByTestId("first").style.top).toBe(
    screen.getByTestId("second").style.top,
  );
});
