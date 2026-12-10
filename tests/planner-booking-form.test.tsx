// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { BookingForm } from "@/features/planner/components/booking-form";
import type { PlanCommand } from "@/features/planner/domain/plan";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

afterEach(cleanup);

it("continues a progress plan using session semantics", async () => {
  const save = vi.fn(async () => {});
  const task = {
    id: crypto.randomUUID(),
    title: "Course",
    status: "todo" as const,
    deleted_at: null,
    show_in_tasks: false,
    estimated_minutes: 240,
    recorded_minutes: 30,
  };
  render(
    <BookingForm
      day="2026-12-08"
      linkedTask={task}
      progressItems={[task]}
      tasks={[]}
      save={save}
      close={vi.fn()}
      busy={false}
      paused={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Save block" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "link",
        taskId: task.id,
        bookingKind: "session",
      }),
    ),
  );
});

it("lets a scheduled Little List task be changed to a progress plan", async () => {
  const save = vi.fn(async () => {});
  const task = {
    id: crypto.randomUUID(),
    title: "Read notes",
    status: "todo" as const,
    deleted_at: null,
    show_in_tasks: true,
    estimated_minutes: null,
  };
  render(
    <BookingForm
      day="2026-12-09"
      dateRange={{
        min: "2026-12-01",
        max: "2026-12-31",
        period: "month",
      }}
      linkedTask={task}
      chooseLinkedType
      dialogTitle="Schedule in Planner"
      progressItems={[]}
      tasks={[]}
      save={save}
      close={vi.fn()}
      busy={false}
      paused={false}
    />,
  );

  expect(screen.getByText("Date in this month")).toBeTruthy();
  const typeChoice = screen.getByRole("button", { name: "Add as" });
  fireEvent.keyDown(typeChoice, { key: "ArrowDown" });
  const progressOption = await screen.findByRole("menuitemradio", {
    name: "Progress",
  });
  fireEvent.keyDown(progressOption, { key: "Enter" });
  fireEvent.change(screen.getByRole("spinbutton", { name: "Hours" }), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save block" }));

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "one-off",
        sourceTaskId: task.id,
        task: expect.objectContaining({
          title: "Read notes",
          estimated_minutes: 240,
        }),
        booking: { date: "2026-12-09", time: null, minutes: 30 },
      }),
    ),
  );
});

it("saves the selected day's one-off with its duration and flexibility", async () => {
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(async () => {});
  render(
    <BookingForm
      day="2026-11-25"
      progressItems={[]}
      tasks={[]}
      save={save}
      close={vi.fn()}
      busy={false}
      paused={false}
    />,
  );

  expect(screen.getByRole("button", { name: "Type" }).textContent).toContain(
    "One-off",
  );
  expect(screen.queryByText("One-off task")).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Title" }), {
    target: { value: "Read a chapter" },
  });
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Keep this slot flexible" }),
  );
  expect(
    (
      screen.getByRole("checkbox", {
        name: "Keep this slot flexible",
      }) as HTMLInputElement
    ).checked,
  ).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Save block" }));

  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0][0]).toMatchObject({
    action: "one-off",
    task: { title: "Read a chapter" },
    booking: { date: "2026-11-25", time: null, minutes: 30 },
    fixed: true,
  });
});
