// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Planner } from "@/features/planner/components/planner";
import type { PlanRead } from "@/features/planner/domain/plan";
import { homeDate } from "@/features/planner/domain/calendar";

let selectedQuery = "";
let fixture: PlanRead | undefined;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(selectedQuery),
}));

vi.mock("@/features/tasks/hooks/tasks-provider", () => ({
  useTaskContext: () => ({
    mode: "local",
    userId: null,
    tasks: [],
    reload: vi.fn(),
    loading: false,
    busy: false,
    update: vi.fn(),
  }),
}));

vi.mock("@/features/planner/client/gateway", () => ({
  createPlannerGateway: () => ({
    list: async () =>
      fixture ?? {
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        userId: null,
        blocks: [],
        linked: [],
        effort: [],
        routineStreaks: [],
        routineState: { routines: [], exceptions: [] },
      },
    write: vi.fn(),
  }),
}));

afterEach(() => {
  cleanup();
  selectedQuery = "";
  fixture = undefined;
});

it("closes discarded day editors when navigation changes the Planner route", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const { rerender } = render(<Planner />);
  fireEvent.click(await screen.findByRole("button", { name: "Add to today" }));
  expect(screen.getByRole("dialog", { name: "Add to Planner" })).toBeTruthy();
  selectedQuery = "view=week";
  rerender(<Planner />);
  expect(screen.queryByRole("dialog", { name: "Add to Planner" })).toBeNull();
});

it.each(["week", "month"])(
  "keeps progress blocks out of the %s day preview after clearing their estimate",
  async (view) => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const date = homeDate(zone, new Date());
    selectedQuery = `view=${view}&date=${date}`;
    const taskId = crypto.randomUUID();
    fixture = {
      zone,
      userId: null,
      routineState: { routines: [], exceptions: [], closedDates: [] },
      routineStreaks: [],
      linked: [
        {
          id: taskId,
          title: "Course",
          show_in_tasks: false,
          status: "todo",
          deleted_at: null,
          estimated_minutes: null,
        },
      ],
      effort: [],
      blocks: [
        {
          id: crypto.randomUUID(),
          task_id: taskId,
          title: null,
          kind: "session",
          booking: { date, time: null, minutes: 30 },
          status: "open",
          actual_minutes: null,
          recorded_at: null,
          updated_at: new Date().toISOString(),
        },
      ],
    };
    render(<Planner />);
    const preview = (
      await screen.findAllByRole("link", { name: "Open day" })
    )[0].closest("section")!;
    expect(within(preview).queryByText("Course")).toBeNull();
  },
);

it("keeps one add action for the day without a duplicate in Anytime", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  render(<Planner />);

  const anytime = await screen.findByRole("heading", { name: "Anytime today" });
  expect(screen.queryByRole("heading", { name: "Weekly progress" })).toBeNull();
  const section = anytime.closest("section");
  expect(section).not.toBeNull();
  expect(within(section!).queryByRole("button", { name: "Add" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Add to today" }));
  await waitFor(() =>
    expect(screen.getByRole("dialog", { name: "Add to Planner" })).toBeTruthy(),
  );
});

it("opens the evening review from Today instead of navigating straight to tomorrow", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  render(<Planner />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Review & plan tomorrow" }),
  );
  expect(screen.getByRole("dialog", { name: "Review today" })).toBeTruthy();
});

it.each([true, false])(
  "offers the excuse action only when a routine tracks streaks (%s)",
  async (trackStreak) => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const date = homeDate(zone, new Date());
    selectedQuery = `date=${date}`;
    const routineId = crypto.randomUUID();
    fixture = {
      zone,
      userId: null,
      blocks: [],
      linked: [],
      effort: [],
      routineStreaks: [],
      routineState: {
        routines: [
          {
            id: routineId,
            rules: [
              {
                from: date,
                version: crypto.randomUUID(),
                schedule: {
                  title: "Gym",
                  days: [1, 2, 3, 4, 5, 6, 7],
                  time: "09:00",
                  minutes: 60,
                  paused: false,
                  trackStreak,
                },
              },
            ],
          },
        ],
        exceptions: [],
        closedDates: [],
      },
    };
    render(<Planner />);

    const optionsButtons = await screen.findAllByRole("button", {
      name: "Options for Gym",
    });
    fireEvent.keyDown(optionsButtons[0], { key: "ArrowDown" });
    if (trackStreak)
      expect(
        await screen.findByRole("menuitem", { name: "Excuse this time" }),
      ).toBeTruthy();
    else
      expect(
        screen.queryByRole("menuitem", { name: "Excuse this time" }),
      ).toBeNull();
  },
);
