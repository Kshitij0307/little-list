// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { TaskDetail } from "@/features/tasks/components/task-detail";
import { planCommandSchema } from "@/features/planner/domain/plan";
import {
  homeDate,
  monthStart,
  offsetDate,
  offsetMonth,
} from "@/features/planner/domain/calendar";

const { task, list, write, push } = vi.hoisted(() => ({
  task: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Read notes",
    notes: "",
    link_url: "https://example.com/notes",
    status: "todo" as "todo" | "done",
    pinned: false,
    focus_today: false,
    due_date: null,
    show_in_tasks: true,
    estimated_minutes: null,
    parent_id: null,
    rank: "h00000000000",
    created_at: "2026-12-09T00:00:00.000Z",
    updated_at: "2026-12-09T00:00:00.000Z",
    completed_at: null,
    deleted_at: null,
  },
  write: vi.fn(),
  list: vi.fn(),
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/unsaved-changes-provider", () => ({
  useGuardedNavigation: () => (action: () => void) => action(),
  useUnsavedChangesGuard: () => {},
}));
vi.mock("@/features/tasks/hooks/tasks-provider", () => ({
  useTaskContext: () => ({
    tasks: [task],
    mode: "local",
    userId: null,
    loading: false,
    busy: false,
    update: vi.fn(async () => true),
  }),
}));
vi.mock("@/features/tasks/components/task-detail-panels", () => ({
  TaskDetailPanels: ({ details }: { details: ReactNode }) => details,
}));
vi.mock("@/features/planner/client/gateway", () => ({
  createPlannerGateway: () => ({ list, write }),
}));

beforeEach(() => {
  task.status = "todo";
  list.mockReset().mockResolvedValue({ blocks: [] });
  write.mockReset().mockResolvedValue(undefined);
  push.mockReset();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(cleanup);

it("requires a linked Planner booking to reference its selected Little List task", () => {
  const command = {
    action: "link",
    id: "22222222-2222-4222-8222-222222222222",
    taskId: "33333333-3333-4333-8333-333333333333",
    sourceTaskId: task.id,
    booking: { date: "2026-12-15", time: null, minutes: 30 },
  };

  expect(planCommandSchema.safeParse(command).success).toBe(false);
  expect(
    planCommandSchema.safeParse({ ...command, taskId: task.id }).success,
  ).toBe(true);
});

it("places scheduling above save and opens a month picker in place", async () => {
  render(<TaskDetail taskId={task.id} />);
  const scheduleButton = await screen.findByRole("button", {
    name: "Schedule in Planner",
  });
  const saveButton = screen.getByRole("button", { name: "Save changes" });
  expect(
    scheduleButton.compareDocumentPosition(saveButton) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();

  fireEvent.click(scheduleButton);
  expect(
    screen.getByRole("dialog", { name: "Schedule in Planner" }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Date in this month" }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "Add as" })).toBeTruthy();
  const titleField = screen.getByLabelText("Title") as HTMLInputElement;
  expect(titleField.value).toBe(task.title);
  expect(titleField.readOnly).toBe(true);
  expect(push).not.toHaveBeenCalled();
});

it("schedules the open task on a chosen day in the current month", async () => {
  render(<TaskDetail taskId={task.id} />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Schedule in Planner" }),
  );
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const today = homeDate(zone, new Date());
  const min = monthStart(today);
  const max = offsetDate(offsetMonth(min, 1), -1);
  const chosenDay = `${today.slice(0, 7)}-15`;
  fireEvent.click(screen.getByRole("button", { name: "Date in this month" }));
  const chosenDateLabel = new Intl.DateTimeFormat(undefined, {
    dateStyle: "long",
  }).format(new Date(`${chosenDay}T00:00:00`));
  fireEvent.click(screen.getByRole("button", { name: chosenDateLabel }));
  fireEvent.click(screen.getByRole("button", { name: "Save block" }));

  await waitFor(() =>
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "link",
        taskId: task.id,
        sourceTaskId: task.id,
        bookingKind: "one-off",
        booking: expect.objectContaining({ date: chosenDay }),
      }),
    ),
  );
  expect(await screen.findByText("Scheduled in Planner")).toBeTruthy();
  expect(await screen.findByText(/Scheduled in Planner for/)).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Schedule in Planner" }),
  ).toBeNull();
  expect(today >= min && today <= max).toBe(true);
  expect(push).not.toHaveBeenCalled();
});

it("shows the saved Planner date and prevents scheduling a task again", async () => {
  list.mockResolvedValue({
    blocks: [
      {
        id: "22222222-2222-4222-8222-222222222222",
        task_id: "33333333-3333-4333-8333-333333333333",
        source_task_id: task.id,
        booking: { date: "2026-12-17", time: null, minutes: 30 },
      },
    ],
  });
  render(<TaskDetail taskId={task.id} />);

  expect(await screen.findByText(/Scheduled in Planner for/)).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Schedule in Planner" }),
  ).toBeNull();
});

it("does not offer scheduling for a completed Little List task", () => {
  task.status = "done";
  render(<TaskDetail taskId={task.id} />);
  expect(
    screen.queryByRole("button", { name: "Schedule in Planner" }),
  ).toBeNull();
});
