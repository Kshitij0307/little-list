// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  DayCalendar,
  type CalendarItem,
} from "../src/features/planner/components/day-calendar";
import { timelineScrollOffset } from "../src/features/planner/domain/calendar-layout";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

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

it("centers the current time in the daily timeline on first open", () => {
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.getAttribute("aria-label") === "Daily schedule" ? 600 : 0;
    },
  );
  const currentItem: CalendarItem = {
    id: "current",
    start: "11:00",
    duration: 60,
    render: () => <li id="planner-entry-current-calendar" />,
    renderMobile: () => <li id="planner-entry-current-mobile" />,
  };

  const { rerender } = render(
    <DayCalendar
      items={[currentItem]}
      empty={null}
      focusKey="2026-12-10"
      focusTime="11:00"
      focusItemId="current"
    />,
  );
  const timeline = screen.getByRole("region", { name: "Daily schedule" });
  expect(timeline.scrollTop).toBe(
    timelineScrollOffset(6 * 60, "11:00", 600, 2),
  );

  timeline.scrollTop = 420;
  rerender(
    <DayCalendar
      items={[currentItem]}
      empty={null}
      focusKey="2026-12-10"
      focusTime="11:30"
      focusItemId="current"
    />,
  );
  expect(timeline.scrollTop).toBe(420);
});

it("moves the focus target when the viewport changes between desktop and mobile", () => {
  let isMobile = false;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const media = {
    get matches() {
      return isMobile;
    },
    addEventListener: (
      _type: string,
      listener: EventListenerOrEventListenerObject,
    ) => {
      listeners.add(listener as (event: MediaQueryListEvent) => void);
    },
    removeEventListener: (
      _type: string,
      listener: EventListenerOrEventListenerObject,
    ) => {
      listeners.delete(listener as (event: MediaQueryListEvent) => void);
    },
  } as MediaQueryList;
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => media),
  );

  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.getAttribute("aria-label") === "Daily schedule" ? 600 : 0;
    },
  );
  const previousScrollIntoView = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "scrollIntoView",
  );
  const scrollIntoView = vi.fn();
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scrollIntoView,
  });

  try {
    const item: CalendarItem = {
      id: "current",
      start: "11:00",
      duration: 60,
      render: () => <li id="planner-entry-current-calendar" />,
      renderMobile: () => <li id="planner-entry-current-mobile" />,
    };
    render(
      <DayCalendar
        items={[item]}
        empty={null}
        focusKey="2026-12-10"
        focusTime="11:00"
        focusItemId="current"
      />,
    );

    isMobile = true;
    listeners.forEach((listener) => listener({} as MediaQueryListEvent));
    expect(scrollIntoView).toHaveBeenCalledOnce();
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  } finally {
    if (previousScrollIntoView) {
      Object.defineProperty(
        HTMLElement.prototype,
        "scrollIntoView",
        previousScrollIntoView,
      );
    } else {
      delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
    }
  }
});
