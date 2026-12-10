// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { DeleteForm } from "@/features/planner/components/delete-form";
import type { Block, PlanCommand } from "@/features/planner/domain/plan";
import type { Occurrence } from "@/features/planner/domain/routines";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
afterEach(cleanup);

const block: Block = {
  id: crypto.randomUUID(),
  task_id: crypto.randomUUID(),
  title: null,
  kind: "session",
  booking: { date: "2026-11-25", time: null, minutes: 30 },
  status: "open",
  actual_minutes: null,
  recorded_at: null,
  updated_at: "2026-11-25T08:00:00Z",
};

it("requires an explicit choice before deleting a Planner progress item", async () => {
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(async () => {});
  render(
    <DeleteForm
      entry={block}
      title="Finish course"
      allowWhole
      fromLittleList={false}
      busy={false}
      paused={false}
      save={save}
      close={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("Choose");
  fireEvent.click(
    screen.getByRole("radio", { name: "The task and all its blocks" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      action: "delete-task",
      id: block.id,
      version: block.updated_at,
    }),
  );
});

it("offers only the selected block for a Little List task", async () => {
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(async () => {});
  render(
    <DeleteForm
      entry={block}
      title="Pay bills"
      allowWhole={false}
      fromLittleList
      busy={false}
      paused={false}
      save={save}
      close={vi.fn()}
    />,
  );
  expect(
    screen.queryByRole("radio", { name: "The task and all its blocks" }),
  ).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Only this block" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith({
      action: "remove",
      id: block.id,
      version: block.updated_at,
    }),
  );
});

it("offers one occurrence or the entire routine without preselecting either", async () => {
  const routineId = crypto.randomUUID();
  const occurrence: Occurrence = {
    id: `${routineId}:2026-11-25`,
    task_id: null,
    kind: "routine",
    routineId,
    originalDate: "2026-11-25",
    version: crypto.randomUUID(),
    title: "Gym",
    booking: { date: "2026-11-25", time: "08:00", minutes: 60 },
    status: "open",
    completedAt: null,
  };
  const routineVersion = crypto.randomUUID();
  const save = vi.fn<(command: PlanCommand) => Promise<void>>(async () => {});
  render(
    <DeleteForm
      entry={occurrence}
      title="Gym"
      allowWhole={false}
      fromLittleList={false}
      routineVersion={routineVersion}
      busy={false}
      paused={false}
      save={save}
      close={vi.fn()}
    />,
  );
  expect(
    screen.getByRole<HTMLInputElement>("radio", {
      name: "Only this occurrence",
    }).checked,
  ).toBe(false);
  expect(
    screen.getByRole<HTMLInputElement>("radio", { name: "The entire routine" })
      .checked,
  ).toBe(false);
  fireEvent.click(screen.getByRole("radio", { name: "The entire routine" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "routine-delete",
        scope: "all",
        routineId,
        version: routineVersion,
      }),
    ),
  );
});
