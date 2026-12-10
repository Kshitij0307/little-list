// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ProgressItemForm } from "@/features/planner/components/progress-item-form";

afterEach(cleanup);

it("adds a progress item without a date or task type", async () => {
  const save = vi.fn(async () => {});
  const close = vi.fn();
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
  render(
    <ProgressItemForm busy={false} paused={false} save={save} close={close} />,
  );

  expect(screen.getByRole("dialog", { name: "Add to progress" })).toBeTruthy();
  expect(screen.getByLabelText("Name")).toBeTruthy();
  expect(screen.getByLabelText("Hours")).toBeTruthy();
  expect(screen.getByLabelText("Minutes")).toBeTruthy();
  expect(screen.queryByLabelText("Date")).toBeNull();
  expect(screen.queryByLabelText("Plan type")).toBeNull();

  fireEvent.change(screen.getByLabelText("Name"), {
    target: { value: "Complete course" },
  });
  fireEvent.change(screen.getByLabelText("Hours"), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add item" }));

  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "progress-create",
        title: "Complete course",
        estimatedMinutes: 240,
      }),
    ),
  );
  expect(close).toHaveBeenCalledOnce();
});
