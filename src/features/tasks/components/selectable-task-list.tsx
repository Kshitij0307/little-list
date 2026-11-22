"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { ListChecks, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { MAX_BATCH_TASKS } from "../domain/task-batch";
import {
  STATUSES,
  STATUS_LABELS,
  type Task,
  type TaskPatch,
  type TaskStatus,
} from "../domain/task";
import { useTaskContext } from "../hooks/tasks-provider";
import type { TaskSelection } from "../hooks/use-task-selection";
import { TaskRow } from "./task-row";
import {
  taskRowMotion,
  TASK_ROW_MOTION_MS,
  type TaskRowMotion,
} from "./task-row-motion";
import styles from "./selectable-task-list.module.css";

type AnimatedTask = {
  task: Task;
  index: number;
  scope: string;
  height: number;
  kind: TaskRowMotion;
};

let touchDragLockCount = 0;

function lockTouchSelection() {
  touchDragLockCount += 1;
  document.documentElement.classList.add("task-drag-lock");
}

function unlockTouchSelection() {
  touchDragLockCount = Math.max(0, touchDragLockCount - 1);
  if (!touchDragLockCount)
    document.documentElement.classList.remove("task-drag-lock");
}

export function TaskSelectionToggle({
  selection,
  disabled,
  idPrefix,
}: {
  selection: TaskSelection;
  disabled: boolean;
  idPrefix: string;
}) {
  return (
    <Button
      id={`${idPrefix}-selection-toggle`}
      type="button"
      variant="ghost"
      size="sm"
      className={styles.toggle}
      aria-pressed={selection.active}
      aria-controls={`${idPrefix}-panel`}
      disabled={disabled}
      onClick={() => {
        if (selection.active) selection.clear();
        else {
          selection.start();
          requestAnimationFrame(() =>
            document
              .getElementById(`${idPrefix}-panel`)
              ?.querySelector<HTMLButtonElement>('[role="checkbox"]')
              ?.focus(),
          );
        }
      }}
    >
      <ListChecks size={16} /> Select tasks
    </Button>
  );
}

export function SelectableTaskList({
  tasks,
  status,
  parentId = null,
  showStatus = false,
  compactView = false,
  focusView = false,
  searchView = false,
  className,
  onOpenTask,
  children,
  selection,
  externalTrigger = false,
  reorderEnabled = true,
}: {
  tasks: Task[];
  status: TaskStatus;
  parentId?: string | null;
  showStatus?: boolean;
  compactView?: boolean;
  focusView?: boolean;
  searchView?: boolean;
  className: string;
  onOpenTask(id: string): void;
  children: ReactNode;
  selection: TaskSelection;
  externalTrigger?: boolean;
  reorderEnabled?: boolean;
}) {
  const {
    tasks: allTasks,
    busy,
    update,
    move,
    remove,
    setFocus,
    reorder,
  } = useTaskContext();
  const subtaskCounts = new Map<string, number>();
  const taskTitles = new Map(
    allTasks
      .filter((task) => !task.deleted_at)
      .map((task) => [task.id, task.title]),
  );
  for (const child of allTasks) {
    if (child.parent_id && !child.deleted_at && child.status !== "done") {
      subtaskCounts.set(
        child.parent_id,
        (subtaskCounts.get(child.parent_id) ?? 0) + 1,
      );
    }
  }
  const { active, ids, selected, allSelected, target, chooseTarget } =
    selection;
  const [pending, setPending] = useState<"move" | "delete" | "focus" | null>(
    null,
  );
  const container = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: string;
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    startScrollY: number;
    lastClientY: number;
    centerOffsetY: number;
    active: boolean;
    timer: ReturnType<typeof setTimeout> | null;
    positions: { id: string; top: number; height: number }[];
  } | null>(null);
  const drop = useRef<{ position: number } | null>(null);
  const suppressClick = useRef(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [settledId, setSettledId] = useState<string | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [animatedTask, setAnimatedTask] = useState<AnimatedTask | null>(null);
  const animationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animationPending = useRef(false);
  const [dropPosition, setDropPosition] = useState<number | null>(null);
  const idPrefix = parentId ? "subtask" : "task";
  const currentMotionScope = `${parentId ?? "root"}:${status}`;
  const activeAnimation =
    animatedTask?.scope === currentMotionScope ? animatedTask : null;
  const renderedTasks = activeAnimation
    ? (() => {
        const items = tasks.filter(
          (task) => task.id !== activeAnimation.task.id,
        );
        items.splice(activeAnimation.index, 0, activeAnimation.task);
        return items;
      })()
    : tasks;

  useEffect(
    () => () => {
      if (drag.current?.timer) clearTimeout(drag.current.timer);
      if (drag.current?.pointerType === "touch") unlockTouchSelection();
      if (settleTimer.current) clearTimeout(settleTimer.current);
      if (animationTimer.current) clearTimeout(animationTimer.current);
    },
    [],
  );

  function updateWithMotion(task: Task, patch: TaskPatch, label?: string) {
    if (animationPending.current) return;
    const kind = taskRowMotion(task.status, patch);
    if (
      kind &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      const row = Array.from(
        container.current?.querySelectorAll<HTMLElement>("[data-task-row]") ??
          [],
      ).find((element) => element.dataset.taskId === task.id);
      animationPending.current = true;
      setAnimatedTask({
        task,
        index: tasks.findIndex((item) => item.id === task.id),
        scope: currentMotionScope,
        height: row?.getBoundingClientRect().height || 68,
        kind,
      });
      if (animationTimer.current) clearTimeout(animationTimer.current);
      animationTimer.current = setTimeout(() => {
        animationPending.current = false;
        setAnimatedTask(null);
        animationTimer.current = null;
      }, TASK_ROW_MOTION_MS);
    }
    void update(task.id, patch, label);
  }

  function resetDrag() {
    if (drag.current?.timer) clearTimeout(drag.current.timer);
    if (drag.current?.pointerType === "touch") unlockTouchSelection();
    drag.current = null;
    drop.current = null;
    setDraggingId(null);
    setDragOffsetY(0);
    setDropPosition(null);
  }

  function snapshotPositions(id: string) {
    const dragged = tasks.find((task) => task.id === id);
    if (!dragged) return [];
    return tasks
      .filter((task) => task.id !== id && task.pinned === dragged.pinned)
      .flatMap((task) => {
        const row = document.querySelector<HTMLElement>(
          `[data-task-id="${task.id}"]`,
        );
        if (!row) return [];
        const rect = row.getBoundingClientRect();
        return [
          {
            id: task.id,
            top: rect.top + window.scrollY,
            height: rect.height,
          },
        ];
      });
  }

  function savePosition(id: string, position: number) {
    const task = tasks.find((item) => item.id === id);
    if (!task) return false;
    const group = tasks.filter((item) => item.pinned === task.pinned);
    const source = group.findIndex((item) => item.id === id);
    const ordered = group.filter((item) => item.id !== id);
    if (source < 0 || position === source) return false;
    ordered.splice(position, 0, task);
    const index = ordered.findIndex((item) => item.id === id);
    void reorder({
      id,
      before_id: ordered[index - 1]?.id ?? null,
      after_id: ordered[index + 1]?.id ?? null,
      status,
      parent_id: parentId,
      pinned: task.pinned,
    });
    return true;
  }

  function moveByKey(id: string, key: string) {
    const task = tasks.find((item) => item.id === id);
    if (!task) return;
    const group = tasks.filter((item) => item.pinned === task.pinned);
    const index = group.findIndex((item) => item.id === id);
    const target = index + (key === "ArrowUp" ? -1 : 1);
    if (target < 0 || target >= group.length) return;
    savePosition(id, target);
  }

  const updateDragPosition = useCallback(
    (clientY: number, autoScroll: boolean) => {
      const current = drag.current;
      if (!current?.active) return;

      setDragOffsetY(
        clientY - current.startY + window.scrollY - current.startScrollY,
      );
      if (autoScroll) {
        if (clientY < 64) window.scrollBy(0, -14);
        else if (clientY > window.innerHeight - 64) window.scrollBy(0, 14);
      }

      const draggedCenterY = clientY + window.scrollY + current.centerOffsetY;
      if (!current.positions.length) {
        drop.current = null;
        setDropPosition(null);
        return;
      }
      const position = current.positions.filter(
        (item) => draggedCenterY >= item.top + item.height / 2,
      ).length;
      drop.current = { position };
      setDropPosition(position);
    },
    [],
  );

  useEffect(() => {
    if (!draggingId) return;

    function updateAfterScroll() {
      const current = drag.current;
      if (current?.active) updateDragPosition(current.lastClientY, false);
    }

    window.addEventListener("scroll", updateAfterScroll, true);
    return () => window.removeEventListener("scroll", updateAfterScroll, true);
  }, [draggingId, updateDragPosition]);

  function trackPointer(event: PointerEvent<HTMLUListElement>) {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    const distance = Math.hypot(
      event.clientX - drag.current.startX,
      event.clientY - drag.current.startY,
    );
    if (!drag.current.active) {
      if (drag.current.pointerType === "touch") {
        if (distance > 8) resetDrag();
        return;
      }
      if (distance < 4) return;
      drag.current.positions = snapshotPositions(drag.current.id);
      drag.current.active = true;
      suppressClick.current = true;
      setDraggingId(drag.current.id);
    }
    if (drag.current.pointerType === "touch") event.preventDefault();
    drag.current.lastClientY = event.clientY;
    updateDragPosition(event.clientY, true);
  }

  function finishDrag(event: PointerEvent<HTMLUListElement>) {
    if (!drag.current || drag.current.pointerId !== event.pointerId) return;
    if (drag.current.active && drop.current) {
      if (savePosition(drag.current.id, drop.current.position)) {
        setSettledId(drag.current.id);
        if (settleTimer.current) clearTimeout(settleTimer.current);
        settleTimer.current = setTimeout(() => {
          setSettledId(null);
          settleTimer.current = null;
        }, 480);
      }
    }
    resetDrag();
    setTimeout(() => {
      suppressClick.current = false;
    }, 0);
  }
  function finish() {
    if (!container.current) return;
    selection.clear();
    requestAnimationFrame(() => {
      if (!container.current) return;
      const trigger = document.getElementById(
        `${idPrefix}-selection-toggle`,
      ) as HTMLButtonElement | null;
      (trigger && !trigger.disabled
        ? trigger
        : showStatus
          ? document.querySelector<HTMLInputElement>(
              'input[aria-label="Search tasks"]',
            )
          : document.getElementById(`${idPrefix}-tab-${status}`)
      )?.focus();
    });
  }
  const sameStatus =
    selected.length === 0 ||
    selected.every((task) => task.status === selected[0].status);
  const allFocused =
    selected.length > 0 && selected.every((task) => task.focus_today);
  const allUnfocused =
    selected.length > 0 && selected.every((task) => !task.focus_today);
  const sourceStatus = selected[0]?.status ?? status;
  async function act(action: "move" | "delete") {
    if (action === "move" && !sameStatus) return;
    setPending(action);
    const ids = selected.map((task) => task.id);
    try {
      const succeeded =
        action === "move"
          ? await move({
              ids,
              from_status: sourceStatus,
              to_status: target as TaskStatus,
            })
          : await remove({
              ids,
              deleted_at: new Date().toISOString(),
              restore: false,
            });
      if (succeeded) finish();
    } finally {
      setPending(null);
    }
  }
  async function changeFocus(value: boolean) {
    const ids = selected.map((task) => task.id);
    if (!ids.length) return;
    setPending("focus");
    try {
      if (await setFocus({ ids, focus_today: value })) finish();
    } finally {
      setPending(null);
    }
  }
  const draggedTask = draggingId
    ? tasks.find((task) => task.id === draggingId)
    : undefined;
  const dragGroup = draggedTask
    ? tasks.filter((task) => task.pinned === draggedTask.pinned)
    : [];
  const draggingIndex = draggedTask
    ? dragGroup.findIndex((task) => task.id === draggedTask.id)
    : -1;
  const remainingDragGroup = dragGroup.filter((task) => task.id !== draggingId);
  const indicatorTarget =
    dropPosition === null
      ? null
      : dropPosition < remainingDragGroup.length
        ? {
            id: remainingDragGroup[dropPosition].id,
            position: "before" as const,
          }
        : remainingDragGroup.length
          ? {
              id: remainingDragGroup.at(-1)!.id,
              position: "after" as const,
            }
          : null;
  return (
    <div
      ref={container}
      className={[styles.container, !parentId && styles.main]
        .filter(Boolean)
        .join(" ")}
    >
      {active ? (
        <div className={styles.toolbar}>
          <div className={styles.summary}>
            <span className={styles.count} role="status">
              <ListChecks size={16} /> {pending ? ids.length : selected.length}{" "}
              selected
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy || !tasks.length}
              onClick={selection.toggleAll}
            >
              {allSelected
                ? "Deselect all"
                : tasks.length > MAX_BATCH_TASKS
                  ? "Select first 500"
                  : "Select all"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={finish}
            >
              Cancel
            </Button>
          </div>
          <div className={styles.actions}>
            {sameStatus && (
              <div className={styles.destination}>
                <ChoiceMenu
                  id={`${idPrefix}-bulk-status`}
                  menuLabel="Move selected tasks to"
                  placeholder="Move to…"
                  value={target}
                  disabled={busy || !selected.length}
                  onChange={chooseTarget}
                  options={STATUSES.filter(
                    (value) => value !== sourceStatus,
                  ).map((value) => ({ value, label: STATUS_LABELS[value] }))}
                />
              </div>
            )}
            {sameStatus && (
              <Button
                type="button"
                size="sm"
                disabled={
                  busy || !selected.length || !target || target === sourceStatus
                }
                onClick={() => void act("move")}
              >
                {pending === "move" ? "Moving…" : "Move selected"}
              </Button>
            )}
            {allUnfocused && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void changeFocus(true)}
              >
                <Star size={15} />{" "}
                {pending === "focus" ? "Saving…" : "Focus today"}
              </Button>
            )}
            {allFocused && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void changeFocus(false)}
              >
                {pending === "focus" ? "Saving…" : "Remove focus"}
              </Button>
            )}
            <Button
              type="button"
              variant="danger"
              size="sm"
              className={styles.delete}
              disabled={busy || !selected.length}
              onClick={() => void act("delete")}
            >
              <Trash2 size={15} />{" "}
              {pending === "delete" ? "Deleting…" : "Delete selected"}
            </Button>
          </div>
        </div>
      ) : (
        !externalTrigger &&
        tasks.length > 0 && (
          <div className={styles.standalone}>
            <TaskSelectionToggle
              selection={selection}
              disabled={busy}
              idPrefix={idPrefix}
            />
          </div>
        )
      )}
      {renderedTasks.length ? (
        <ul
          className={[className, draggingId && styles["dragging-list"]]
            .filter(Boolean)
            .join(" ")}
          onPointerMove={trackPointer}
          onPointerUp={finishDrag}
          onPointerCancel={() => {
            resetDrag();
            suppressClick.current = false;
          }}
        >
          {renderedTasks.map((task) => {
            const taskDragIndex = dragGroup.findIndex(
              (item) => item.id === task.id,
            );
            return (
              <TaskRow
                key={
                  activeAnimation?.task.id === task.id
                    ? `${task.id}:motion`
                    : task.id
                }
                task={task}
                motion={
                  activeAnimation?.task.id === task.id
                    ? activeAnimation.kind
                    : undefined
                }
                motionHeight={
                  activeAnimation?.task.id === task.id
                    ? activeAnimation.height
                    : undefined
                }
                showStatus={showStatus}
                compactView={compactView}
                focusView={focusView}
                searchView={searchView}
                subtaskCount={subtaskCounts.get(task.id) ?? 0}
                parentTitle={
                  parentId === null && task.parent_id
                    ? taskTitles.get(task.parent_id)
                    : undefined
                }
                busy={busy || !!activeAnimation}
                onEdit={() => onOpenTask(task.id)}
                onUpdate={(patch, label) =>
                  updateWithMotion(task, patch, label)
                }
                selection={
                  active
                    ? {
                        selected: ids.includes(task.id),
                        disabled:
                          (!showStatus &&
                            parentId === null &&
                            !!task.parent_id) ||
                          (!ids.includes(task.id) &&
                            selected.length >= MAX_BATCH_TASKS),
                        toggle: () => selection.toggle(task.id),
                      }
                    : undefined
                }
                dragging={draggingId === task.id}
                dragOffsetY={draggingId === task.id ? dragOffsetY : 0}
                justDropped={settledId === task.id}
                dropPosition={
                  indicatorTarget?.id === task.id
                    ? indicatorTarget.position
                    : undefined
                }
                shiftDirection={
                  draggingIndex >= 0 &&
                  dropPosition !== null &&
                  dropPosition > draggingIndex &&
                  taskDragIndex > draggingIndex &&
                  taskDragIndex <= dropPosition
                    ? "up"
                    : draggingIndex >= 0 &&
                        dropPosition !== null &&
                        dropPosition < draggingIndex &&
                        taskDragIndex >= dropPosition &&
                        taskDragIndex < draggingIndex
                      ? "down"
                      : undefined
                }
                reorderInteraction={
                  reorderEnabled &&
                  !active &&
                  tasks.filter((item) => item.pinned === task.pinned).length > 1
                    ? {
                        onPointerDown: (event) => {
                          if (busy || event.button !== 0) return;
                          const rowRect = event.currentTarget
                            .closest("[data-task-row]")
                            ?.getBoundingClientRect();
                          const activate = () => {
                            if (!drag.current) return;
                            drag.current.positions = snapshotPositions(task.id);
                            drag.current.active = true;
                            drag.current.timer = null;
                            suppressClick.current = true;
                            setDraggingId(task.id);
                          };
                          drag.current = {
                            id: task.id,
                            pointerId: event.pointerId,
                            pointerType: event.pointerType,
                            startX: event.clientX,
                            startY: event.clientY,
                            startScrollY: window.scrollY,
                            lastClientY: event.clientY,
                            centerOffsetY:
                              (rowRect?.top ?? event.clientY) +
                              (rowRect?.height ?? 0) / 2 -
                              event.clientY,
                            active: false,
                            positions: [],
                            timer:
                              event.pointerType === "touch"
                                ? setTimeout(activate, 360)
                                : null,
                          };
                          if (event.pointerType === "touch")
                            lockTouchSelection();
                          event.currentTarget.setPointerCapture(
                            event.pointerId,
                          );
                        },
                        onKeyDown: (event) => {
                          if (
                            busy ||
                            !event.altKey ||
                            !["ArrowUp", "ArrowDown"].includes(event.key)
                          )
                            return;
                          event.preventDefault();
                          moveByKey(task.id, event.key);
                        },
                        consumeClick: () => {
                          if (!suppressClick.current) return false;
                          suppressClick.current = false;
                          return true;
                        },
                      }
                    : undefined
                }
              />
            );
          })}
        </ul>
      ) : (
        children
      )}
    </div>
  );
}
