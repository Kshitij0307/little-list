// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { EveningFlow } from "@/features/planner/components/evening-flow";
import {
  planCommandSchema,
  type Block,
  type PlanCommand,
  type PlanRead,
} from "@/features/planner/domain/plan";
import { occurrencesForDates } from "@/features/planner/domain/routines";

beforeEach(() => vi.stubGlobal("crypto", webcrypto));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("requires saving or cancelling an open time editor before finishing", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const save = vi.fn(async () => {});
  const close = vi.fn();
  const nextRead = {
    ...read,
    blocks: [
      { ...todayBlock, booking: { ...todayBlock.booking, date: "2026-12-07" } },
    ],
  };
  render(
    <EveningFlow
      today="2026-12-06"
      now={new Date("2026-12-06T12:00:00Z")}
      todayEntries={[]}
      todayRead={read}
      tasks={[]}
      loadTomorrow={async () => nextRead}
      save={save}
      close={close}
      busy={false}
      paused={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue to tomorrow" }));
  fireEvent.click(await screen.findByRole("button", { name: "Change time" }));
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("Save or cancel"),
  );
  expect(save).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
});

it("refuses to overwrite a review choice after another tab changed the plan", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const save = vi.fn(async () => {});
  const props = {
    today: "2026-12-06",
    now: new Date("2026-12-06T12:00:00Z"),
    todayEntries: [todayBlock],
    todayRead: read,
    tasks: [],
    loadTomorrow: async () => read,
    save,
    close: vi.fn(),
    busy: false,
    paused: false,
  };
  const { rerender } = render(<EveningFlow {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
  rerender(
    <EveningFlow
      {...props}
      todayEntries={[
        { ...todayBlock, status: "done", updated_at: "2026-12-06T10:00:00Z" },
      ]}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue to tomorrow" }));
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("A plan changed"),
  );
  expect(save).not.toHaveBeenCalled();
});

it("preserves an unqueued quick-add draft when Finish is clicked", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const save = vi.fn(async () => {});
  const close = vi.fn();
  render(
    <EveningFlow
      today="2026-12-06"
      now={new Date("2026-12-06T12:00:00Z")}
      todayEntries={[]}
      todayRead={read}
      tasks={[]}
      loadTomorrow={async () => read}
      save={save}
      close={close}
      busy={false}
      paused={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue to tomorrow" }));
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Not added yet" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain(
      "Add your new plan",
    ),
  );
  expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
    "Not added yet",
  );
  expect(save).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});

it("retries only unsaved tomorrow drafts after a partial save failure", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  let fail = true;
  const save = vi.fn(async (command: PlanCommand) => {
    if (
      command.action === "one-off" &&
      command.task.title === "Second" &&
      fail
    ) {
      fail = false;
      throw new Error("Connection interrupted");
    }
  });
  const close = vi.fn();
  render(
    <EveningFlow
      today="2026-12-06"
      now={new Date("2026-12-06T12:00:00Z")}
      todayEntries={[]}
      todayRead={read}
      tasks={[]}
      loadTomorrow={async () => read}
      save={save}
      close={close}
      busy={false}
      paused={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue to tomorrow" }));
  await waitFor(() =>
    expect(screen.getByText("No plans yet for tomorrow.")).toBeTruthy(),
  );
  for (const title of ["First", "Second"]) {
    fireEvent.change(screen.getByLabelText("Title"), {
      target: { value: title },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add to tomorrow" }));
    await waitFor(() =>
      expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(
        "",
      ),
    );
  }
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain(
      "Connection interrupted",
    ),
  );
  expect(close).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(
      (screen.getAllByRole("button", { name: "Close" })[0] as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
  expect(screen.getByText(/Some changes may already be saved/)).toBeTruthy();
  expect(
    screen.getByRole("group", { name: "Discard review changes?" }),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Continue to tomorrow" }),
  ).toBeNull();
  expect(
    screen
      .getByRole("dialog")
      .querySelector("footer")
      ?.querySelectorAll("button"),
  ).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Continue editing" }));
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(
    save.mock.calls.filter(
      ([command]) =>
        command.action === "one-off" && command.task.title === "First",
    ),
  ).toHaveLength(1);
});

it("keeps review choices and their destination dates when midnight changes the labels", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(async () => {});
  const loadTomorrow = vi.fn(async () => read);
  const props = {
    today: "2026-12-06",
    now: new Date("2026-12-06T12:00:00Z"),
    todayEntries: [todayBlock],
    todayRead: read,
    tasks: [],
    loadTomorrow,
    save,
    close: vi.fn(),
    busy: false,
    paused: false,
  };
  const { rerender } = render(<EveningFlow {...props} />);
  await waitFor(() => expect(loadTomorrow).toHaveBeenCalledWith("2026-12-07"));
  fireEvent.click(screen.getByRole("button", { name: "Carry to tomorrow" }));
  rerender(<EveningFlow {...props} now={new Date("2026-12-07T12:00:00Z")} />);
  expect(screen.getByRole("dialog", { name: "Review yesterday" })).toBeTruthy();
  expect(screen.getByText("Carrying to today")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Continue to today" }));
  expect(screen.getByRole("dialog", { name: "Plan today" })).toBeTruthy();
  expect(screen.getByText("Monday, December 7, 2026")).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
  rerender(<EveningFlow {...props} now={new Date("2026-12-09T12:00:00Z")} />);
  expect(screen.getByRole("dialog", { name: "Plan Dec 7, 2026" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "one-off",
        booking: expect.objectContaining({ date: "2026-12-07" }),
      }),
    ),
  );
  expect(save).toHaveBeenCalledWith({
    action: "routine-close-day",
    date: "2026-12-06",
  });
});

const todayBlock: Block = {
  id: "11111111-1111-4111-8111-111111111111",
  task_id: "22222222-2222-4222-8222-222222222222",
  title: null,
  kind: "one-off",
  fixed: false,
  booking: { date: "2026-12-06", time: "09:00", minutes: 30 },
  status: "open",
  actual_minutes: null,
  recorded_at: null,
  updated_at: "2026-12-06T09:00:00.000Z",
};

const read: PlanRead = {
  zone: "Asia/Kolkata",
  blocks: [],
  routineState: { routines: [], exceptions: [], closedDates: [] },
  userId: null,
  linked: [
    {
      id: todayBlock.task_id!,
      title: "Send report",
      status: "todo",
      deleted_at: null,
      show_in_tasks: false,
      estimated_minutes: null,
    },
  ],
  effort: [],
  routineStreaks: [],
};

it("reviews today, carries unfinished work, and adds a plan to tomorrow", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(async () => {});
  const loadTomorrow = vi.fn(async () => read);
  render(
    <EveningFlow
      today="2026-12-06"
      now={new Date("2026-12-06T12:00:00Z")}
      todayEntries={[todayBlock]}
      todayRead={read}
      tasks={[]}
      loadTomorrow={loadTomorrow}
      save={save}
      close={vi.fn()}
      busy={false}
      paused={false}
    />,
  );

  expect(screen.getByRole("dialog", { name: "Review today" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "Still to decide" })).toBeTruthy();
  await waitFor(() => expect(loadTomorrow).toHaveBeenCalledWith("2026-12-07"));
  fireEvent.click(screen.getByRole("button", { name: "Carry to tomorrow" }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByText("Carrying to tomorrow")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Continue to tomorrow" }));
  expect(screen.getByRole("dialog", { name: "Plan tomorrow" })).toBeTruthy();
  expect(screen.getByText("Monday, December 7, 2026")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Urgent form" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add to tomorrow" }));
  await waitFor(() =>
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe(""),
  );
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "one-off",
        task: expect.objectContaining({ title: "Urgent form" }),
        booking: { date: "2026-12-07", time: null, minutes: 30 },
      }),
    ),
  );
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({
      action: "status",
      status: "skipped",
    }),
  );
  expect(
    save.mock.calls.every(
      ([command]) => planCommandSchema.safeParse(command).success,
    ),
  ).toBe(true);
});

it.each([
  { date: "2026-12-06", label: "today" },
  { date: "2026-12-05", label: "yesterday" },
])(
  "shows a completed state for $label when every plan is done",
  ({ date, label }) => {
    HTMLDialogElement.prototype.showModal = function () {
      this.setAttribute("open", "");
    };
    HTMLDialogElement.prototype.close = function () {
      this.removeAttribute("open");
    };
    render(
      <EveningFlow
        today={date}
        now={new Date("2026-12-06T12:00:00Z")}
        todayEntries={[
          {
            ...todayBlock,
            booking: { ...todayBlock.booking, date },
            status: "done",
          },
        ]}
        todayRead={read}
        tasks={[]}
        loadTomorrow={async () => read}
        save={vi.fn(async () => {})}
        close={vi.fn()}
        busy={false}
        paused={false}
      />,
    );

    expect(screen.getByRole("heading", { name: "All done" })).toBeTruthy();
    expect(
      screen.getByText(`Everything planned for ${label} is complete.`),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", { name: "Still to decide" }),
    ).toBeNull();
  },
);

it("does not say all done when there were no plans to review", () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  render(
    <EveningFlow
      today="2026-12-06"
      now={new Date("2026-12-06T12:00:00Z")}
      todayEntries={[]}
      todayRead={read}
      tasks={[]}
      loadTomorrow={async () => read}
      save={vi.fn(async () => {})}
      close={vi.fn()}
      busy={false}
      paused={false}
    />,
  );

  expect(
    screen.getByRole("heading", { name: "Nothing to review" }),
  ).toBeTruthy();
  expect(screen.getByText("No plans were scheduled for today.")).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "Still to decide" })).toBeNull();
});

it("shows a completed tomorrow routine and allows reopening it to change time", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const exception = {
    routineId: "33333333-3333-4333-8333-333333333333",
    originalDate: "2026-12-07",
    version: "44444444-4444-4444-8444-444444444444",
    title: "Gym",
    booking: { date: "2026-12-07", time: "09:00", minutes: 60 },
    status: "done" as const,
    completedAt: "2026-12-06T12:00:00.000Z",
  };
  let tomorrowRead: PlanRead = {
    ...read,
    routineState: {
      routines: [],
      exceptions: [exception],
      closedDates: [],
    },
  };
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(
    async (command) => {
      if (command.action === "routine-status") {
        tomorrowRead = {
          ...tomorrowRead,
          routineState: {
            routines: [],
            exceptions: [{ ...exception, status: "open", completedAt: null }],
            closedDates: [],
          },
        };
      }
    },
  );
  const loadTomorrow = async () => tomorrowRead;
  render(
    <EveningFlow
      today="2026-12-06"
      now={new Date("2026-12-06T12:00:00Z")}
      todayEntries={[]}
      todayRead={read}
      tasks={[]}
      loadTomorrow={loadTomorrow}
      save={save}
      close={vi.fn()}
      busy={false}
      paused={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Continue to tomorrow" }));
  await waitFor(() =>
    expect(screen.getByText("Routine · 9:00 AM · Done")).toBeTruthy(),
  );
  expect(screen.queryByRole("button", { name: "Change time" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reopen" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Change time" })).toBeTruthy(),
  );
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() => expect(save).toHaveBeenCalled());
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ action: "routine-status", status: "open" }),
  );
});

it("stages an excuse for a tracked routine until Finish and saves it distinctly", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const routineState: PlanRead["routineState"] = {
    routines: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        rules: [
          {
            from: "2026-12-06",
            version: "44444444-4444-4444-8444-444444444444",
            schedule: {
              title: "Gym",
              days: [7],
              time: "09:00",
              minutes: 60,
              paused: false,
              trackStreak: true,
            },
          },
        ],
      },
    ],
    exceptions: [],
    closedDates: [],
  };
  const trackedRead = { ...read, routineState };
  const occurrence = occurrencesForDates(routineState, ["2026-12-06"])[0];
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(async () => {});
  render(
    <EveningFlow
      today="2026-12-06"
      now={new Date("2026-12-06T12:00:00Z")}
      todayEntries={[occurrence]}
      todayRead={trackedRead}
      tasks={[]}
      loadTomorrow={async () => trackedRead}
      save={save}
      close={vi.fn()}
      busy={false}
      paused={false}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Excuse this time" }));
  expect(screen.getByText(/Excused · streak kept/)).toBeTruthy();
  expect(save).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Continue to tomorrow" }));
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "routine-status",
        routineId: occurrence.routineId,
        originalDate: "2026-12-06",
        status: "excused",
      }),
    ),
  );
});

it("lets an upcoming tracked routine be excused and then undone before Finish", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  const routineState: PlanRead["routineState"] = {
    routines: [
      {
        id: "33333333-3333-4333-8333-333333333333",
        rules: [
          {
            from: "2026-12-06",
            version: "44444444-4444-4444-8444-444444444444",
            schedule: {
              title: "Gym",
              days: [1, 7],
              time: "09:00",
              minutes: 60,
              paused: false,
              trackStreak: true,
            },
          },
        ],
      },
    ],
    exceptions: [],
    closedDates: [],
  };
  const trackedRead = { ...read, routineState };
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(async () => {});
  render(
    <EveningFlow
      today="2026-12-06"
      now={new Date("2026-12-06T12:00:00Z")}
      todayEntries={[]}
      todayRead={trackedRead}
      tasks={[]}
      loadTomorrow={async () => trackedRead}
      save={save}
      close={vi.fn()}
      busy={false}
      paused={false}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Continue to tomorrow" }));
  await waitFor(() =>
    expect(screen.getByText("Routine · 9:00 AM")).toBeTruthy(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Excuse this time" }));
  await waitFor(() =>
    expect(screen.getByText(/Excused · streak kept/)).toBeTruthy(),
  );
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Undo choice" }));
  await waitFor(() =>
    expect(screen.queryByText(/Excused · streak kept/)).toBeNull(),
  );
  expect(screen.getByRole("button", { name: "Excuse this time" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Excuse this time" }));
  fireEvent.click(screen.getByRole("button", { name: "Close day" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "routine-status",
        status: "excused",
        originalDate: "2026-12-07",
      }),
    ),
  );
});
