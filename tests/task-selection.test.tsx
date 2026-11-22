// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  TasksProvider,
  useTaskContext,
} from "../src/features/tasks/hooks/tasks-provider";
import { TaskListView } from "../src/features/tasks/components/task-list-view";
import { SubtaskSection } from "../src/features/tasks/components/subtask-section";
import { createTaskSchema, makeTask } from "../src/features/tasks/domain/task";
import type {
  TaskMove,
  TaskDeletion,
} from "../src/features/tasks/domain/task-batch";
import { applyTaskDeletion } from "../src/features/tasks/domain/task-batch";
import { TaskDetail } from "../src/features/tasks/components/task-detail";

const gateway = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  move: vi.fn(),
  remove: vi.fn(),
  setFocus: vi.fn(),
  reorder: vi.fn(),
}));
vi.mock("../src/features/tasks/client/task-gateway", () => ({
  createGateway: () => gateway,
}));
const navigation = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const first = makeTask(
  createTaskSchema.parse({
    id: "be7f3440-3868-4e48-90fb-f2e8dbce5b26",
    title: "First",
  }),
);
const second = {
  ...first,
  id: "d2e80888-53ec-419d-aea0-54beb67d77b3",
  title: "Second",
};
const progress = {
  ...first,
  id: "e595cb27-c6f2-4f01-81dd-c17c0d0b650e",
  title: "Other tab",
  status: "in_progress" as const,
};

function UndoControl() {
  const { undo, undoAction } = useTaskContext();
  return (
    <button disabled={!undoAction} onClick={() => void undo()}>
      Undo batch
    </button>
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/");
});
afterEach(cleanup);

it("restores the selected status tab from the URL and preserves other parameters", () => {
  const finished = {
    ...first,
    id: "08f11c15-0d3c-47c2-98c4-6ea2ae266ada",
    title: "Finished task",
    status: "done" as const,
  };
  window.history.replaceState(null, "", "/?status=done&view=compact");

  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, progress, finished] }}
    >
      <TaskListView />
    </TasksProvider>,
  );

  expect(
    screen.getByRole("tab", { name: "Done 1" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(screen.getByText("Finished task")).toBeTruthy();

  fireEvent.click(screen.getByRole("tab", { name: "In progress 1" }));
  expect(window.location.search).toBe("?status=in_progress&view=compact");
  expect(screen.getByText("Other tab")).toBeTruthy();

  fireEvent.click(screen.getByRole("tab", { name: "Todo 1" }));
  expect(window.location.search).toBe("?view=compact");
});

it("restores the focus filter from the URL and preserves it across status changes", () => {
  const focusedTodo = { ...first, focus_today: true };
  const focusedProgress = { ...progress, focus_today: true };
  const focusedChild = {
    ...second,
    id: "29d81585-7d1d-4a29-b441-8ae084e1868c",
    parent_id: second.id,
    title: "Focused step",
    focus_today: true,
  };
  window.history.replaceState(
    null,
    "",
    "/?status=in_progress&focus=true&view=compact",
  );

  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{
        tasks: [focusedTodo, focusedProgress, second, focusedChild],
      }}
    >
      <TaskListView />
    </TasksProvider>,
  );

  const focus = screen.getByRole("button", { name: "Focus today" });
  expect(focus.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText("Other tab")).toBeTruthy();
  expect(screen.getByText("First")).toBeTruthy();
  expect(screen.getByText("Focused step")).toBeTruthy();
  expect(screen.getByText("Second")).toBeTruthy();
  expect(screen.getByRole("img", { name: "Subtask of Second" })).toBeTruthy();
  const focusResults = screen.getByRole("region", { name: "Focused tasks" });
  expect(
    Array.from(focusResults.querySelectorAll('[class*="status-badge"]')).map(
      (badge) => badge.getAttribute("aria-label"),
    ),
  ).toEqual(["Todo", "Todo", "In progress"]);
  expect(screen.queryByRole("tablist", { name: "Task status" })).toBeNull();

  fireEvent.click(focus);
  expect(window.location.search).toBe("?status=in_progress&view=compact");
  expect(screen.getByRole("tablist", { name: "Task status" })).toBeTruthy();
  expect(screen.getByText("Other tab")).toBeTruthy();
  expect(screen.queryByText("First")).toBeNull();

  fireEvent.click(screen.getByRole("tab", { name: "Todo 2" }));
  expect(window.location.search).toBe("?view=compact");
  expect(screen.getByText("Second")).toBeTruthy();

  fireEvent.click(focus);
  expect(window.location.search).toBe("?view=compact&focus=true");
  expect(screen.getByText("Focused step")).toBeTruthy();
});

it("hides completed focused tasks until Show done tasks is enabled", () => {
  const completedFocusTask = {
    ...second,
    title: "Finished focus task",
    status: "done" as const,
    focus_today: true,
  };
  window.history.replaceState(null, "", "/?focus=true");

  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{
        tasks: [{ ...first, focus_today: true }, completedFocusTask],
      }}
    >
      <TaskListView />
    </TasksProvider>,
  );

  const showCompleted = screen.getByRole("switch", {
    name: "Show done tasks",
  });
  expect(showCompleted.getAttribute("aria-checked")).toBe("false");
  expect(screen.getByText("First")).toBeTruthy();
  expect(screen.queryByText("Finished focus task")).toBeNull();

  fireEvent.click(showCompleted);
  expect(showCompleted.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("Finished focus task")).toBeTruthy();

  fireEvent.click(showCompleted);
  expect(screen.queryByText("Finished focus task")).toBeNull();

  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "Finished focus task" },
  });
  expect(showCompleted.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("Finished focus task")).toBeTruthy();

  fireEvent.click(showCompleted);
  expect(showCompleted.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByText("Finished focus task")).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "Finished focus" },
  });
  expect(showCompleted.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByText("Finished focus task")).toBeNull();

  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "Finished focus" },
  });
  expect(showCompleted.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByText("Finished focus task")).toBeTruthy();
});

it("shows the focus marker on completed tasks that still belong to Focus today", () => {
  window.history.replaceState(null, "", "/?status=done");
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{
        tasks: [{ ...first, status: "done", focus_today: true }],
      }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  expect(
    screen.getByRole("img", { name: "Marked as today’s focus" }),
  ).toBeTruthy();
});

it("explains when every focused task is completed and hidden", () => {
  const completedFocusTask = {
    ...second,
    title: "Finished focus task",
    status: "done" as const,
    focus_today: true,
  };
  window.history.replaceState(null, "", "/?focus=true");

  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [completedFocusTask] }}
    >
      <TaskListView />
    </TasksProvider>,
  );

  expect(screen.getByText("Completed focus tasks are hidden.")).toBeTruthy();
  expect(
    screen.getByText("Turn on Show done tasks to revisit them."),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole("switch", { name: "Show done tasks" }));
  expect(screen.getByText("Finished focus task")).toBeTruthy();
});

it("restores the selected subtask tab from the task route status parameter", () => {
  const child = { ...first, parent_id: progress.id };
  const finishedChild = {
    ...child,
    id: "29d81585-7d1d-4a29-b441-8ae084e1868c",
    title: "Finished subtask",
    status: "done" as const,
  };
  window.history.replaceState(
    null,
    "",
    "/tasks/parent?status=done&view=compact",
  );

  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [progress, child, finishedChild] }}
    >
      <SubtaskSection taskId={progress.id} onOpenTask={vi.fn()} />
    </TasksProvider>,
  );

  expect(
    screen.getByRole("tab", { name: "Done 1" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(screen.getByText("Finished subtask")).toBeTruthy();
  const statusTabs = screen.getByRole("tablist", { name: "Subtask status" });
  const controlsRow = statusTabs.parentElement?.parentElement?.parentElement;
  expect(
    controlsRow?.contains(screen.getByRole("button", { name: "Select tasks" })),
  ).toBe(true);
  expect(controlsRow?.nextElementSibling?.textContent).toBe(
    "Progress already made on this task.",
  );

  fireEvent.click(screen.getByRole("tab", { name: "Todo 1" }));
  expect(window.location.search).toBe("?view=compact");
  expect(screen.getByText("First")).toBeTruthy();
});

it("reorders from task content with Alt+Arrow and shows no drag handle", async () => {
  gateway.reorder.mockResolvedValue({ ...first, rank: "zzzzzzzzzzzy" });
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, second] }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  expect(
    screen.queryByRole("button", { name: /drag or use arrow keys/i }),
  ).toBeNull();
  const body = screen.getByRole("button", { name: "Edit First" });
  expect(body.getAttribute("aria-keyshortcuts")).toBe(
    "Alt+ArrowUp Alt+ArrowDown",
  );
  fireEvent.keyDown(body, { key: "ArrowDown", altKey: true });
  await waitFor(() => expect(gateway.reorder).toHaveBeenCalledOnce());
  expect(gateway.reorder).toHaveBeenCalledWith({
    id: first.id,
    before_id: second.id,
    after_id: null,
    status: "todo",
    parent_id: null,
    pinned: false,
  });
});

it("requires a touch hold, lifts the task, and suppresses opening after release", () => {
  vi.useFakeTimers();
  try {
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
        this.pointerType = init.pointerType ?? "";
      }
    }
    vi.stubGlobal("PointerEvent", TestPointerEvent);
    render(
      <TasksProvider
        mode="cloud"
        userId="owner"
        initialState={{ tasks: [first, second] }}
      >
        <TaskListView />
      </TasksProvider>,
    );
    const body = screen.getByRole("button", { name: "Edit First" });
    Object.assign(body, { setPointerCapture: vi.fn() });
    const row = body.closest("[data-task-row]")!;
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
      top: 50,
      height: 100,
    } as DOMRect);
    const secondRow = screen
      .getByRole("button", { name: "Edit Second" })
      .closest("[data-task-row]")!;
    vi.spyOn(secondRow, "getBoundingClientRect").mockReturnValue({
      top: 100,
      height: 100,
    } as DOMRect);
    fireEvent.pointerDown(body, {
      button: 0,
      pointerId: 7,
      pointerType: "touch",
      clientX: 100,
      clientY: 100,
    });
    expect(row.getAttribute("data-dragging")).toBeNull();
    expect(document.documentElement.classList.contains("task-drag-lock")).toBe(
      true,
    );
    act(() => vi.advanceTimersByTime(360));
    expect(row.getAttribute("data-dragging")).toBe("true");
    fireEvent.pointerMove(body, {
      pointerId: 7,
      pointerType: "touch",
      clientX: 100,
      clientY: 180,
    });
    expect((row as HTMLElement).style.getPropertyValue("--drag-offset-y")).toBe(
      "80px",
    );
    expect(
      screen
        .getByRole("button", { name: "Edit Second" })
        .closest("[data-task-row]")
        ?.getAttribute("data-shift"),
    ).toBe("up");
    fireEvent.pointerUp(body, { pointerId: 7, pointerType: "touch" });
    expect(document.documentElement.classList.contains("task-drag-lock")).toBe(
      false,
    );
    fireEvent.click(body);
    expect(navigation.push).not.toHaveBeenCalled();
  } finally {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("keeps a dragged task under the pointer when the page scrolls", () => {
  const originalScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
  Object.defineProperty(window, "scrollY", {
    configurable: true,
    value: 100,
  });
  class TestPointerEvent extends MouseEvent {
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? "";
    }
  }
  vi.stubGlobal("PointerEvent", TestPointerEvent);
  try {
    render(
      <TasksProvider
        mode="cloud"
        userId="owner"
        initialState={{ tasks: [first, second] }}
      >
        <TaskListView />
      </TasksProvider>,
    );
    const body = screen.getByRole("button", { name: "Edit First" });
    Object.assign(body, { setPointerCapture: vi.fn() });
    const row = body.closest("[data-task-row]")!;
    const secondRow = screen
      .getByRole("button", { name: "Edit Second" })
      .closest("[data-task-row]")!;
    vi.spyOn(row, "getBoundingClientRect").mockReturnValue({
      top: 50,
      height: 100,
    } as DOMRect);
    vi.spyOn(secondRow, "getBoundingClientRect").mockReturnValue({
      top: 100,
      height: 100,
    } as DOMRect);

    fireEvent.pointerDown(body, {
      button: 0,
      pointerId: 11,
      pointerType: "mouse",
      clientX: 100,
      clientY: 100,
    });
    fireEvent.pointerMove(body, {
      pointerId: 11,
      pointerType: "mouse",
      clientX: 105,
      clientY: 130,
    });
    expect((row as HTMLElement).style.getPropertyValue("--drag-offset-y")).toBe(
      "30px",
    );

    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: 240,
    });
    fireEvent.scroll(window);

    expect((row as HTMLElement).style.getPropertyValue("--drag-offset-y")).toBe(
      "170px",
    );
    expect(secondRow.getAttribute("data-shift")).toBe("up");
    fireEvent.pointerCancel(row.closest("ul")!, { pointerId: 11 });
  } finally {
    vi.unstubAllGlobals();
    if (originalScrollY)
      Object.defineProperty(window, "scrollY", originalScrollY);
    else delete (window as { scrollY?: number }).scrollY;
  }
});

it("uses the animated insertion slot when dropping between adjacent tasks", async () => {
  class TestPointerEvent extends MouseEvent {
    pointerId: number;
    pointerType: string;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? "";
    }
  }
  vi.stubGlobal("PointerEvent", TestPointerEvent);
  try {
    gateway.reorder.mockResolvedValue({ ...first, rank: "zzzzzzzzzzzy" });
    render(
      <TasksProvider
        mode="cloud"
        userId="owner"
        initialState={{ tasks: [first, second, progress] }}
      >
        <TaskListView />
      </TasksProvider>,
    );
    const firstBody = screen.getByRole("button", { name: "Edit First" });
    Object.assign(firstBody, { setPointerCapture: vi.fn() });
    const firstRow = firstBody.closest("[data-task-row]")!;
    const secondRow = screen
      .getByRole("button", { name: "Edit Second" })
      .closest("[data-task-row]")!;
    vi.spyOn(firstRow, "getBoundingClientRect").mockReturnValue({
      top: 0,
      height: 100,
    } as DOMRect);
    vi.spyOn(secondRow, "getBoundingClientRect").mockReturnValue({
      top: 100,
      height: 100,
    } as DOMRect);

    fireEvent.pointerDown(firstBody, {
      button: 0,
      pointerId: 4,
      pointerType: "mouse",
      clientX: 50,
      clientY: 50,
    });
    fireEvent.pointerMove(firstBody, {
      pointerId: 4,
      pointerType: "mouse",
      clientX: 55,
      clientY: 120,
    });
    expect(secondRow.getAttribute("data-shift")).toBeNull();
    fireEvent.pointerUp(firstBody, {
      pointerId: 4,
      pointerType: "mouse",
      clientY: 120,
    });
    expect(gateway.reorder).not.toHaveBeenCalled();

    fireEvent.pointerDown(firstBody, {
      button: 0,
      pointerId: 5,
      pointerType: "mouse",
      clientX: 50,
      clientY: 50,
    });
    fireEvent.pointerMove(firstBody, {
      pointerId: 5,
      pointerType: "mouse",
      clientX: 55,
      clientY: 160,
    });
    expect(secondRow.getAttribute("data-shift")).toBe("up");
    fireEvent.pointerUp(firstBody, {
      pointerId: 5,
      pointerType: "mouse",
      clientY: 160,
    });
    await waitFor(() => expect(gateway.reorder).toHaveBeenCalledOnce());
    expect(gateway.reorder).toHaveBeenCalledWith({
      id: first.id,
      before_id: second.id,
      after_id: null,
      status: "todo",
      parent_id: null,
      pinned: false,
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

it.each([false, true])(
  "removes and restores all descendant routes with one undo (bulk=%s)",
  async (bulk) => {
    const child = { ...second, parent_id: first.id, status: "done" as const };
    const grandchild = { ...progress, parent_id: child.id };
    let stored = [first, child, grandchild];
    gateway.remove.mockImplementation(async (input: TaskDeletion) => {
      stored = applyTaskDeletion(stored, input);
      return stored;
    });
    function DeleteTree() {
      const { update, remove, tasks } = useTaskContext();
      return (
        <>
          <span>Active tasks: {tasks.length}</span>
          <button
            onClick={() =>
              void (bulk
                ? remove({
                    ids: [first.id],
                    deleted_at: "2026-10-27T10:00:00Z",
                    restore: false,
                  })
                : update(first.id, { deleted_at: "2026-10-27T10:00:00Z" }))
            }
          >
            Delete parent
          </button>
          <UndoControl />
          <TaskDetail taskId={grandchild.id} />
        </>
      );
    }
    render(
      <TasksProvider
        mode="cloud"
        userId="owner"
        initialState={{ tasks: stored }}
      >
        <DeleteTree />
      </TasksProvider>,
    );
    expect(
      screen.getByRole("heading", { name: grandchild.title }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete parent" }));
    await screen.findByText("Active tasks: 0");
    await screen.findByRole("heading", { name: "A page out of place." });
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Undo batch",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    expect(gateway.update).not.toHaveBeenCalled();
    expect(stored.every((task) => !!task.deleted_at)).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Undo batch" }));
    await screen.findByText("Active tasks: 3");
    await screen.findByRole("heading", { name: grandchild.title });
    expect(stored.every((task) => !task.deleted_at)).toBe(true);
  },
);

async function destination(label: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: "Move to…" }), {
    key: "ArrowDown",
  });
  fireEvent.keyDown(await screen.findByRole("menuitemradio", { name: label }), {
    key: "Enter",
  });
}

it.each([false, true])(
  "selects through task content and restores navigation after cancelling (subtasks=%s)",
  (nested) => {
    const openSubtask = vi.fn();
    const tasks = [
      { ...first, parent_id: nested ? progress.id : null },
      ...(nested ? [progress] : []),
    ];
    render(
      <TasksProvider mode="cloud" userId="owner" initialState={{ tasks }}>
        {nested ? (
          <SubtaskSection taskId={progress.id} onOpenTask={openSubtask} />
        ) : (
          <TaskListView />
        )}
      </TasksProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
    fireEvent.click(screen.getByRole("button", { name: "Select First" }));
    expect(screen.getByText("1 selected")).toBeTruthy();
    expect(
      screen
        .getByRole("checkbox", { name: "Select First" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(navigation.push).not.toHaveBeenCalled();
    expect(openSubtask).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Select First" }));
    expect(
      screen
        .getByRole("checkbox", { name: "Select First" })
        .getAttribute("aria-checked"),
    ).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit First" }));
    if (nested) expect(openSubtask).toHaveBeenCalledWith(first.id);
    else expect(navigation.push).toHaveBeenCalledWith(`/tasks/${first.id}`);
  },
);

it.each([false, true])(
  "moves only this tab's selected tasks, with one batch undo (subtasks=%s)",
  async (nested) => {
    const parentId = nested ? progress.id : null;
    const selectedTasks = [first, second].map((task) => ({
      ...task,
      parent_id: parentId,
    }));
    const outside = { ...progress, parent_id: parentId };
    const tasks = [
      ...selectedTasks,
      outside,
      ...(nested
        ? [{ ...progress, status: "todo" as const, parent_id: null }]
        : []),
    ];
    gateway.move.mockImplementation(async (input: TaskMove) =>
      selectedTasks.map((task) => ({ ...task, status: input.to_status })),
    );
    render(
      <TasksProvider mode="cloud" userId="owner" initialState={{ tasks }}>
        {nested ? (
          <SubtaskSection taskId={parentId!} onOpenTask={vi.fn()} />
        ) : (
          <TaskListView />
        )}
        <UndoControl />
      </TasksProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
    expect(screen.queryByRole("button", { name: "Complete First" })).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select First" }));
    expect(
      screen
        .getByRole("checkbox", { name: "Select First" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(gateway.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(screen.getByText("2 selected")).toBeTruthy();
    await destination("Done");
    fireEvent.click(screen.getByRole("button", { name: "Move selected" }));
    await waitFor(() => expect(gateway.move).toHaveBeenCalledOnce());
    expect(gateway.move).toHaveBeenCalledWith({
      ids: [first.id, second.id],
      from_status: "todo",
      to_status: "done",
    });
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Undo batch",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo batch" }));
    await screen.findByRole("button", { name: "Complete First" });
    expect(gateway.move).toHaveBeenLastCalledWith({
      ids: [first.id, second.id],
      from_status: "done",
      to_status: "todo",
    });
    expect(gateway.move).toHaveBeenCalledTimes(2);
  },
);

it("searches active subtasks and shows their parent context", () => {
  const child = {
    ...second,
    id: "29d81585-7d1d-4a29-b441-8ae084e1868c",
    parent_id: first.id,
    title: "Find this smaller step",
    focus_today: true,
  };
  const deletedChild = {
    ...child,
    id: "b8302a84-1f4c-4829-a991-b5cda38236a0",
    title: "Find this deleted step",
    deleted_at: new Date().toISOString(),
  };
  const progressMatch = {
    ...progress,
    title: "Find this in-progress task",
  };
  const doneMatch = {
    ...second,
    id: "6a5a10a3-62e6-476c-8a71-512b373f09db",
    title: "Find this completed task",
    status: "done" as const,
  };

  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{
        tasks: [first, second, child, deletedChild, progressMatch, doneMatch],
      }}
    >
      <TaskListView />
    </TasksProvider>,
  );

  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "Find" },
  });

  expect(
    screen.getByRole("button", { name: "Edit Find this smaller step" }),
  ).toBeTruthy();
  const searchResults = screen.getByRole("region", { name: "Search results" });
  expect(
    Array.from(searchResults.querySelectorAll('[class*="status-badge"]')).map(
      (badge) => badge.getAttribute("aria-label"),
    ),
  ).toEqual(["Todo", "Done", "In progress"]);
  expect(screen.queryByRole("tablist", { name: "Task status" })).toBeNull();
  expect(screen.getByRole("img", { name: "Subtask of First" })).toBeTruthy();
  expect(
    screen.getByRole("img", { name: "Marked as today’s focus" }),
  ).toBeTruthy();
  expect(screen.queryByText("Focus")).toBeNull();
  expect(
    screen.queryByRole("button", { name: "Edit Find this deleted step" }),
  ).toBeNull();
  expect(screen.getByRole("button", { name: "Select tasks" })).toBeTruthy();
});

it("adds selected home tasks to Focus today and supports undo", async () => {
  gateway.setFocus.mockImplementation(async ({ ids, focus_today }) =>
    [first, second]
      .filter((task) => ids.includes(task.id))
      .map((task) => ({
        ...task,
        focus_today,
      })),
  );
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, second] }}
    >
      <TaskListView />
      <UndoControl />
    </TasksProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(screen.queryByRole("button", { name: "Remove focus" })).toBeNull();
  expect(screen.getAllByRole("button", { name: /^Focus today$/ })).toHaveLength(
    2,
  );
  fireEvent.click(
    screen.getAllByRole("button", { name: /^Focus today$/ }).at(-1)!,
  );
  await waitFor(() =>
    expect(gateway.setFocus).toHaveBeenCalledWith({
      ids: expect.arrayContaining([first.id, second.id]),
      focus_today: true,
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Undo batch" }));
  await waitFor(() =>
    expect(gateway.setFocus).toHaveBeenCalledWith({
      ids: expect.arrayContaining([first.id, second.id]),
      focus_today: false,
    }),
  );
});

it("removes focus from mixed-status results without offering an invalid status move", async () => {
  const focusedTodo = { ...first, focus_today: true };
  const focusedProgress = { ...progress, focus_today: true };
  gateway.setFocus.mockImplementation(async ({ ids, focus_today }) =>
    [focusedTodo, focusedProgress]
      .filter((task) => ids.includes(task.id))
      .map((task) => ({ ...task, focus_today })),
  );
  window.history.replaceState(null, "", "/?focus=true");
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [focusedTodo, focusedProgress] }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(screen.queryByRole("button", { name: "Move selected" })).toBeNull();
  expect(screen.getByRole("button", { name: "Delete selected" })).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^Focus today$/ })).toHaveLength(
    1,
  );
  fireEvent.click(screen.getByRole("button", { name: "Remove focus" }));
  await waitFor(() =>
    expect(gateway.setFocus).toHaveBeenCalledWith({
      ids: expect.arrayContaining([first.id, progress.id]),
      focus_today: false,
    }),
  );
});

it("shows a bulk focus action only when every selected task needs that change", () => {
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, { ...second, focus_today: true }] }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select First" }));
  expect(screen.getAllByRole("button", { name: /^Focus today$/ })).toHaveLength(
    2,
  );
  expect(screen.queryByRole("button", { name: "Remove focus" })).toBeNull();

  fireEvent.click(screen.getByRole("checkbox", { name: "Select Second" }));
  expect(screen.getAllByRole("button", { name: /^Focus today$/ })).toHaveLength(
    1,
  );
  expect(screen.queryByRole("button", { name: "Remove focus" })).toBeNull();

  fireEvent.click(screen.getByRole("checkbox", { name: "Select First" }));
  expect(screen.getAllByRole("button", { name: /^Focus today$/ })).toHaveLength(
    1,
  );
  expect(screen.getByRole("button", { name: "Remove focus" })).toBeTruthy();
});

it.each([false, true])(
  "uses the same focus action rule in subtask lists (focused=%s)",
  (focused) => {
    const children = [first, second].map((task) => ({
      ...task,
      parent_id: progress.id,
      focus_today: focused,
    }));
    render(
      <TasksProvider
        mode="cloud"
        userId="owner"
        initialState={{ tasks: [progress, ...children] }}
      >
        <SubtaskSection taskId={progress.id} onOpenTask={vi.fn()} />
      </TasksProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    expect(!!screen.queryByRole("button", { name: "Focus today" })).toBe(
      !focused,
    );
    expect(!!screen.queryByRole("button", { name: "Remove focus" })).toBe(
      focused,
    );
  },
);

it("allows a same-status search selection to move and a mixed search selection to focus", async () => {
  const matchingProgress = { ...progress, title: "Find progress" };
  const matchingTodo = { ...first, title: "Find todo" };
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [matchingProgress, matchingTodo] }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "Find" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Find todo" }));
  expect(screen.getByRole("button", { name: "Move selected" })).toBeTruthy();
  fireEvent.click(
    screen.getByRole("checkbox", { name: "Select Find progress" }),
  );
  expect(screen.queryByRole("button", { name: "Move selected" })).toBeNull();
  expect(screen.getAllByRole("button", { name: /^Focus today$/ })).toHaveLength(
    2,
  );
});

it("moves main and subtask search results together when their statuses match", async () => {
  const root = { ...first, title: "Find main" };
  const child = { ...second, title: "Find step", parent_id: first.id };
  gateway.move.mockImplementation(async (input: TaskMove) =>
    [root, child].map((task) => ({ ...task, status: input.to_status })),
  );
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [root, child] }}
    >
      <TaskListView />
      <UndoControl />
    </TasksProvider>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "Find" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(screen.getByRole("button", { name: "Move selected" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Delete selected" })).toBeTruthy();
  await destination("Done");
  fireEvent.click(screen.getByRole("button", { name: "Move selected" }));
  await waitFor(() =>
    expect(gateway.move).toHaveBeenCalledWith({
      ids: expect.arrayContaining([first.id, second.id]),
      from_status: "todo",
      to_status: "done",
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Undo batch" }));
  await waitFor(() =>
    expect(gateway.move).toHaveBeenLastCalledWith({
      ids: expect.arrayContaining([first.id, second.id]),
      from_status: "done",
      to_status: "todo",
    }),
  );
});

it("deletes mixed-status search results including a selected parent and child with one undo", async () => {
  const root = { ...first, title: "Find main" };
  const child = {
    ...second,
    title: "Find step",
    parent_id: first.id,
    status: "done" as const,
  };
  const unrelated = { ...progress, title: "Find separate" };
  let stored = [root, child, unrelated];
  gateway.remove.mockImplementation(async (input: TaskDeletion) => {
    stored = applyTaskDeletion(stored, input);
    return stored;
  });
  render(
    <TasksProvider mode="cloud" userId="owner" initialState={{ tasks: stored }}>
      <TaskListView />
      <UndoControl />
    </TasksProvider>,
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "Find" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  expect(screen.queryByRole("button", { name: "Move selected" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
  await waitFor(() =>
    expect(gateway.remove).toHaveBeenCalledWith({
      ids: expect.arrayContaining([root.id, child.id, unrelated.id]),
      deleted_at: expect.any(String),
      restore: false,
    }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Edit Find main" })).toBeNull(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Undo batch" }));
  await screen.findByRole("button", { name: "Edit Find main" });
  expect(screen.getByRole("button", { name: "Edit Find step" })).toBeTruthy();
  expect(
    screen.getByRole("button", { name: "Edit Find separate" }),
  ).toBeTruthy();
  expect(gateway.remove).toHaveBeenCalledTimes(2);
  expect(gateway.remove.mock.calls[1][0]).toMatchObject({
    ids: expect.arrayContaining([root.id, child.id, unrelated.id]),
    restore: true,
  });
});

it("counts only unfinished subtasks in task rows", () => {
  const parent = { ...first, title: "Find this parent" };
  const unfinishedChild = {
    ...second,
    id: "5f41874e-e374-4c6e-a1c8-36a85a255ef0",
    parent_id: parent.id,
    title: "An unfinished step",
  };
  const finishedChild = {
    ...unfinishedChild,
    id: "a85dfb25-55f9-40df-98e1-3183153bfffd",
    status: "done" as const,
    title: "A finished step",
  };

  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [parent, unfinishedChild, finishedChild] }}
    >
      <TaskListView />
    </TasksProvider>,
  );

  fireEvent.change(screen.getByRole("textbox", { name: "Search tasks" }), {
    target: { value: "Find this parent" },
  });

  expect(screen.getByLabelText("1 subtask")).toBeTruthy();
  expect(screen.queryByLabelText("2 subtasks")).toBeNull();
});

it("clears selection when tabs or search filters change and shows only other destinations", async () => {
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, second, progress] }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  fireEvent.click(screen.getByRole("tab", { name: "In progress 1" }));
  expect(screen.queryByText("2 selected")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Other tab" }));
  fireEvent.keyDown(screen.getByRole("button", { name: "Move to…" }), {
    key: "ArrowDown",
  });
  expect(
    await screen.findByRole("menuitemradio", { name: "Todo" }),
  ).toBeTruthy();
  expect(screen.getByRole("menuitemradio", { name: "Done" })).toBeTruthy();
  expect(
    screen.queryByRole("menuitemradio", { name: "In progress" }),
  ).toBeNull();
  fireEvent.keyDown(screen.getByRole("menuitemradio", { name: "Todo" }), {
    key: "Escape",
  });
  fireEvent.change(screen.getByLabelText("Search tasks"), {
    target: { value: "Other" },
  });
  expect(
    screen.queryByRole("checkbox", { name: "Select Other tab" }),
  ).toBeNull();
  expect(gateway.move).not.toHaveBeenCalled();
});

it("rolls back a failed move and preserves the selection for retry", async () => {
  gateway.move.mockRejectedValue(new Error("Selected tasks changed"));
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, second] }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  await destination("In progress");
  fireEvent.click(screen.getByRole("button", { name: "Move selected" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Selected tasks changed",
  );
  expect(
    screen
      .getByRole("checkbox", { name: "Select First" })
      .getAttribute("aria-checked"),
  ).toBe("true");
  expect(screen.getByText("2 selected")).toBeTruthy();
  expect(
    (screen.getByRole("button", { name: "Move selected" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
});

it.each([false, true])(
  "soft-deletes a scoped selection and restores it with one undo (subtasks=%s)",
  async (nested) => {
    const parentId = nested ? progress.id : null;
    const selectedTasks = [first, second].map((task) => ({
      ...task,
      parent_id: parentId,
    }));
    gateway.remove.mockImplementation(async (input: TaskDeletion) =>
      selectedTasks.map((task) => ({
        ...task,
        deleted_at: input.restore ? null : input.deleted_at,
      })),
    );
    render(
      <TasksProvider
        mode="cloud"
        userId="owner"
        initialState={{ tasks: [...selectedTasks, progress] }}
      >
        {nested ? (
          <SubtaskSection taskId={parentId!} onOpenTask={vi.fn()} />
        ) : (
          <TaskListView />
        )}
        <UndoControl />
      </TasksProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
    expect(
      (
        screen.getByRole("button", {
          name: "Delete selected",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    await waitFor(() =>
      expect(
        (
          screen.getByRole("button", {
            name: "Undo batch",
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    const deletion = gateway.remove.mock.calls[0][0];
    expect(deletion).toMatchObject({
      ids: [first.id, second.id],
      restore: false,
    });
    expect(screen.queryByRole("button", { name: "Edit First" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Undo batch" }));
    await screen.findByRole("button", { name: "Complete First" });
    expect(gateway.remove).toHaveBeenCalledTimes(2);
    expect(gateway.remove).toHaveBeenLastCalledWith({
      ...deletion,
      restore: true,
    });
  },
);

it("places selection before Focus today and resets the destination when cancelled from that button", async () => {
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, second] }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  const toggle = screen.getByRole("button", { name: "Select tasks" });
  const focus = screen.getByRole("button", { name: "Focus today" });
  expect(toggle.parentElement).toBe(focus.parentElement);
  expect(
    toggle.compareDocumentPosition(focus) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  await destination("Done");
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(toggle);
  expect(screen.getByText("0 selected")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Move to…" })).toBeTruthy();
});

it("restores the rows and selection after a failed bulk delete", async () => {
  gateway.remove.mockRejectedValue(new Error("Unable to delete tasks"));
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, second] }}
    >
      <TaskListView />
    </TasksProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Unable to delete tasks",
  );
  expect(
    screen
      .getByRole("checkbox", { name: "Select First" })
      .getAttribute("aria-checked"),
  ).toBe("true");
});

it("rolls back a failed deletion undo and keeps it available for retry", async () => {
  gateway.remove.mockImplementation(async (input: TaskDeletion) =>
    [first, second].map((task) => ({
      ...task,
      deleted_at: input.restore ? null : input.deleted_at,
    })),
  );
  render(
    <TasksProvider
      mode="cloud"
      userId="owner"
      initialState={{ tasks: [first, second] }}
    >
      <TaskListView />
      <UndoControl />
    </TasksProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Select tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all" }));
  fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
  await waitFor(() =>
    expect(
      (screen.getByRole("button", { name: "Undo batch" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  gateway.remove.mockRejectedValueOnce(new Error("Connection interrupted"));
  fireEvent.click(screen.getByRole("button", { name: "Undo batch" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Connection interrupted",
  );
  expect(screen.queryByRole("button", { name: "Edit First" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Undo batch" }));
  await screen.findByRole("button", { name: "Edit First" });
  expect(gateway.remove).toHaveBeenCalledTimes(3);
  expect(
    (screen.getByRole("button", { name: "Undo batch" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});
