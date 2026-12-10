import {
  readLocalNotebook,
  request,
  withLocalNotebookLock,
  writeLocalNotebook,
  type StorageMode,
} from "@/features/tasks/client/task-gateway";
import {
  applyTaskPatch,
  createTaskSchema,
  makeTask,
  type Task,
} from "@/features/tasks/domain/task";
import { rankBetween } from "@/features/tasks/domain/task-rank";
import {
  planCommandSchema,
  planReadSchema,
  type Block,
  type PlanCommand,
  type PlanRead,
} from "../domain/plan";
import { calendarDates, homeDate, type CalendarSpan } from "../domain/calendar";
import {
  applyRoutineCommand,
  routineStateForDates,
  routineStreaksForDate,
} from "../domain/routines";
import { roadmapConflict, sameRoadmap } from "../domain/roadmap";
import { recordedMinutes } from "../domain/effort";
import { canCompletePlan, futurePlanMessage } from "../domain/completion";

function topRank(tasks: Task[], status: Task["status"]) {
  const first = tasks
    .filter(
      (task) =>
        task.show_in_tasks &&
        !task.parent_id &&
        !task.deleted_at &&
        !task.pinned &&
        task.status === status,
    )
    .sort((a, b) => a.rank.localeCompare(b.rank))[0];
  return rankBetween(null, first?.rank ?? null);
}

function nextVersion(previous: string) {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

function writeLocal(command: PlanCommand) {
  const { tasks, plan } = readLocalNotebook();
  if (command.action === "zone") {
    writeLocalNotebook(tasks, { ...plan, zone: command.zone });
    return;
  }
  if (!plan.zone) throw new Error("Choose your home time zone first.");
  if (
    command.action === "routine-save" ||
    command.action === "routine-move" ||
    command.action === "routine-status" ||
    command.action === "routine-delete" ||
    command.action === "routine-close-day"
  ) {
    const now = new Date();
    const routineState = applyRoutineCommand(
      plan.routineState,
      command,
      homeDate(plan.zone, now),
      now.toISOString(),
      plan.zone,
    );
    if (routineState !== plan.routineState)
      writeLocalNotebook(tasks, { ...plan, routineState });
    return;
  }
  if (command.action === "estimate" || command.action === "finish") {
    const index = tasks.findIndex(
      (task) => task.id === command.taskId && !task.deleted_at,
    );
    const task = tasks[index];
    if (!task || (command.action === "finish" && task.show_in_tasks))
      throw new Error("This task is unavailable.");
    if (command.action === "finish") {
      if (task.status === "done") return;
      tasks[index] = {
        ...applyTaskPatch(task, { status: "done" }),
        rank: topRank(tasks, "done"),
      };
      writeLocalNotebook(tasks, plan);
      return;
    }
    if (task.estimated_minutes === command.minutes) return;
    if (task.status === "done" || task.estimated_minutes !== command.previous)
      throw new Error("This task changed. Refresh and try again.");
    tasks[index] = {
      ...task,
      estimated_minutes: command.minutes,
      updated_at: nextVersion(task.updated_at),
    };
    // Move any still-actionable bookings to session semantics atomically.
    const blocks = command.minutes
      ? plan.blocks.map(
          (block): Block =>
            block.task_id === task.id &&
            block.kind === "one-off" &&
            block.status !== "done"
              ? {
                  ...block,
                  kind: "session",
                  updated_at: nextVersion(block.updated_at),
                }
              : block,
        )
      : plan.blocks;
    writeLocalNotebook(tasks, { ...plan, blocks });
    return;
  }
  if (command.action === "roadmap-save") {
    const current = plan.roadmaps.find(({ id }) => id === command.roadmap.id);
    if (current && sameRoadmap(current, command.roadmap)) return;
    if ((current?.revision ?? null) !== command.previous ||
        current?.revision === command.roadmap.revision)
      throw new Error(roadmapConflict);
    const roadmaps = current
      ? plan.roadmaps.map((entry) => entry.id === current.id ? command.roadmap : entry)
      : [...plan.roadmaps, command.roadmap];
    writeLocalNotebook(tasks, { ...plan, roadmaps });
    return;
  }
  if (command.action === "progress-create") {
    const existingProgressItem = tasks.find(
      (task) => task.id === command.taskId,
    );
    if (existingProgressItem) {
      if (
        existingProgressItem.title === command.title &&
        !existingProgressItem.show_in_tasks &&
        existingProgressItem.status === "todo" &&
        !existingProgressItem.deleted_at &&
        existingProgressItem.estimated_minutes === command.estimatedMinutes
      )
        return;
      throw new Error("This progress item changed. Refresh and try again.");
    }
    const input = createTaskSchema.parse({
      id: command.taskId,
      title: command.title,
    });
    tasks.push({
      ...makeTask(input, undefined, topRank(tasks, input.status)),
      show_in_tasks: false,
      estimated_minutes: command.estimatedMinutes,
    });
    writeLocalNotebook(tasks, plan);
    return;
  }
  const existing = plan.blocks.find((block) => block.id === command.id);
  const today = homeDate(plan.zone, new Date());
  if (
    command.action === "one-off" ||
    command.action === "link" ||
    command.action === "log-session"
  ) {
    const sourceTaskId =
      command.action === "one-off" || command.action === "link"
        ? command.sourceTaskId
        : undefined;
    if (sourceTaskId) {
      const sourceTask = tasks.find(
        (task) =>
          task.id === sourceTaskId &&
          task.show_in_tasks &&
          !task.deleted_at &&
          task.status !== "done",
      );
      if (!sourceTask)
        throw new Error("This Little List task is unavailable for scheduling.");
      const prior = plan.blocks.find(
        (block) =>
          block.id !== command.id &&
          (block.source_task_id === sourceTaskId ||
            (block.task_id === sourceTaskId && !block.source_task_id)),
      );
      if (prior) throw new Error("This task is already scheduled in Planner.");
      if (existing?.source_task_id && existing.source_task_id !== sourceTaskId)
        throw new Error("This booking changed. Refresh and try again.");
    }
    const linked =
      command.action === "link" || command.action === "log-session";
    const taskId =
      command.action === "one-off"
        ? command.task.id
        : linked
          ? command.taskId
          : null;
    const logging = command.action === "log-session";
    const booking = logging
      ? { date: command.date, time: null, minutes: command.minutes }
      : command.booking;
    const kind =
      command.action === "link"
        ? (command.bookingKind ?? "session")
        : command.action === "log-session"
          ? "session"
          : command.action === "one-off" && command.task.estimated_minutes
            ? "session"
            : command.action;
    if (existing) {
      const createdTask =
        command.action === "one-off"
          ? tasks.find((task) => task.id === command.task.id)
          : undefined;
      if (
        (command.action === "one-off" &&
          (!createdTask ||
            createdTask.deleted_at ||
            createdTask.title !== command.task.title ||
            createdTask.estimated_minutes !==
              (command.task.estimated_minutes ?? null))) ||
        existing.task_id !== taskId ||
        (existing.source_task_id ?? null) !== (sourceTaskId ?? null) ||
        existing.title !== null ||
        existing.kind !== kind ||
        existing.booking.date !== booking.date ||
        existing.booking.time !== booking.time ||
        existing.booking.minutes !== booking.minutes ||
        (existing.fixed ?? false) !==
          (command.action === "log-session"
            ? false
            : (command.fixed ?? false)) ||
        (logging && recordedMinutes(existing) !== command.minutes)
      ) {
        throw new Error("This booking changed. Refresh and try again.");
      }
      return;
    }
    if (command.action === "one-off") {
      if (tasks.some((task) => task.id === command.task.id))
        throw new Error("This task already exists.");
      const input = createTaskSchema.parse({
        id: command.task.id,
        title: command.task.title,
      });
      tasks.push({
        ...makeTask(input, undefined, topRank(tasks, input.status)),
        show_in_tasks: false,
        estimated_minutes: command.task.estimated_minutes ?? null,
      });
    }
    if (
      linked &&
      !tasks.some(
        (task) =>
          task.id === taskId &&
          (task.show_in_tasks ||
            task.estimated_minutes !== null ||
            plan.blocks.some(
              (block) => block.task_id === task.id && block.kind === "session",
            )) &&
          !task.deleted_at &&
          task.status !== "done",
      )
    ) {
      throw new Error("This task is unavailable for scheduling.");
    }
    if (logging && booking.date > today)
      throw new Error("Choose today or an earlier date to log time.");
    const now = new Date().toISOString();
    const block: Block = {
      id: command.id,
      task_id: taskId,
      ...(sourceTaskId ? { source_task_id: sourceTaskId } : {}),
      title: null,
      kind,
      fixed:
        command.action === "log-session" ? false : (command.fixed ?? false),
      booking,
      status: logging ? "done" : "open",
      actual_minutes: logging ? command.minutes : null,
      recorded_at: logging ? now : null,
      updated_at: now,
    };
    writeLocalNotebook(tasks, { ...plan, blocks: [...plan.blocks, block] });
    return;
  }
  if (!existing || existing.updated_at !== command.version)
    throw new Error("This booking changed. Refresh and try again.");
  const now = nextVersion(existing.updated_at);
  if (command.action === "delete-task") {
    const index = tasks.findIndex((task) => task.id === existing.task_id);
    const task = tasks[index];
    if (!task || task.deleted_at || task.show_in_tasks)
      throw new Error("This Planner task is unavailable for deletion.");
    tasks[index] = applyTaskPatch(task, { deleted_at: now }, now);
    writeLocalNotebook(tasks, {
      ...plan,
      blocks: plan.blocks.filter((block) => block.task_id !== task.id),
    });
    return;
  }
  if (command.action === "remove") {
    const blocks = plan.blocks.filter((block) => block.id !== existing.id);
    const index = tasks.findIndex((task) => task.id === existing.task_id);
    const task = tasks[index];
    if (
      task &&
      !task.show_in_tasks &&
      !task.deleted_at &&
      !blocks.some((block) => block.task_id === task.id)
    )
      tasks[index] = applyTaskPatch(task, { deleted_at: now }, now);
    writeLocalNotebook(tasks, { ...plan, blocks });
    return;
  }
  if (
    command.action === "edit" &&
    existing.kind === "commitment" &&
    !command.booking.time
  )
    throw new Error("A fixed commitment needs a start time.");
  if (
    command.action === "status" &&
    command.actualMinutes !== undefined &&
    existing.kind !== "session"
  ) {
    throw new Error("Only sessions can record actual time.");
  }
  const completedSession =
    command.action === "status" &&
    command.status === "done" &&
    existing.kind === "session";
  if (
    command.action === "status" &&
    command.status === "done" &&
    !canCompletePlan(existing.booking, plan.zone)
  )
    throw new Error(futurePlanMessage);
  if (
    completedSession &&
    existing.status !== "done" &&
    !tasks.some(
      (task) =>
        task.id === existing.task_id &&
        !task.deleted_at &&
        task.status !== "done",
    )
  ) {
    throw new Error("This task is unavailable for logging time.");
  }
  if (
    command.action === "edit" &&
    existing.kind === "session" &&
    existing.status === "done"
  )
    throw new Error("Edit the recorded time for a completed session.");
  if (
    command.action === "status" &&
    existing.kind === "one-off" &&
    (command.status === "done" ||
      (command.status === "open" && existing.status === "done"))
  ) {
    const index = tasks.findIndex(
      (task) => task.id === existing.task_id && !task.deleted_at,
    );
    if (index < 0) throw new Error("This task is unavailable.");
    if (command.status === "done" && tasks[index].status !== "done") {
      tasks[index] = {
        ...applyTaskPatch(tasks[index], { status: "done" }, now),
        rank: topRank(tasks, "done"),
      };
    } else if (command.status === "open" && tasks[index].status === "done") {
      tasks[index] = {
        ...applyTaskPatch(tasks[index], { status: "todo" }, now),
        rank: topRank(tasks, "todo"),
      };
    }
  }
  const blocks = plan.blocks.map((block) =>
    block.id === existing.id
      ? {
          ...block,
          ...(command.action === "edit"
            ? {
                booking: command.booking,
                fixed: command.fixed ?? existing.fixed ?? false,
              }
            : {
                status: command.status,
                actual_minutes: completedSession
                  ? (command.actualMinutes ??
                    existing.actual_minutes ??
                    existing.booking.minutes)
                  : null,
                recorded_at: completedSession
                  ? (existing.recorded_at ?? now)
                  : null,
              }),
          updated_at: now,
        }
      : block,
  );
  writeLocalNotebook(tasks, { ...plan, blocks });
}

export function createPlannerGateway(
  mode: StorageMode,
  userId?: string | null,
) {
  return {
    async list(
      date: string | null,
      taskId?: string,
      span: CalendarSpan = "day",
      includeRoadmaps = false,
    ): Promise<PlanRead> {
      if (mode === "cloud") {
        const params = new URLSearchParams();
        if (date) params.set("date", date);
        if (taskId) params.set("task", taskId);
        if (includeRoadmaps) params.set("roadmaps", "1");
        if (span !== "day") params.set("span", span);
        return planReadSchema.parse(
          await request(
            params.size ? `/api/planner?${params}` : "/api/planner",
          ),
        );
      }
      return withLocalNotebookLock(() => {
        const { tasks, plan } = readLocalNotebook();
        const visibleTask =
          taskId &&
          tasks.find(
            (task) =>
              task.id === taskId && task.show_in_tasks && !task.deleted_at,
          );
        const dates = date ? calendarDates(date, span) : [];
        const blocks = taskId
          ? visibleTask
            ? plan.blocks
                .filter(
                  (block) =>
                    block.task_id === taskId || block.source_task_id === taskId,
                )
                .sort((a, b) => b.booking.date.localeCompare(a.booking.date))
                .slice(0, 12)
            : []
          : plan.blocks.filter((block) => dates.includes(block.booking.date));
        const ids = new Set(blocks.map((block) => block.task_id));
        const sessionTaskIds = new Set(
          plan.blocks
            .filter((block) => block.kind === "session")
            .map((block) => block.task_id),
        );
        const effortTasks = visibleTask
          ? [visibleTask]
          : !taskId && date
            ? tasks.filter(
                (task) =>
                  !task.deleted_at &&
                  task.status !== "done" &&
                  (task.estimated_minutes !== null ||
                    (!task.show_in_tasks && sessionTaskIds.has(task.id))),
              )
            : [];
        const totals = new Map(effortTasks.map((task) => [task.id, 0]));
        const today = plan.zone ? homeDate(plan.zone, new Date()) : null;
        if (totals.size && today) {
          for (const block of plan.blocks) {
            if (!block.task_id || block.booking.date > today) continue;
            const total = totals.get(block.task_id);
            if (total !== undefined)
              totals.set(block.task_id, total + recordedMinutes(block));
          }
        }
        return planReadSchema.parse({
          zone: plan.zone,
          roadmaps: includeRoadmaps ? plan.roadmaps : [],
          userId: null,
          blocks,
          routineStreaks:
            date && !taskId && today
              ? routineStreaksForDate(plan.routineState, today)
              : [],
          routineState:
            date && !taskId
              ? routineStateForDates(plan.routineState, dates)
              : undefined,
          linked: tasks.filter((task) => ids.has(task.id)),
          effort: effortTasks.map((task) => ({
            ...task,
            recorded_minutes: totals.get(task.id) ?? 0,
          })),
        });
      });
    },
    async write(command: PlanCommand) {
      const parsed = planCommandSchema.parse(command);
      if (mode === "cloud") {
        if (!userId) throw new Error("Refresh your notebook before saving.");
        await request("/api/planner", {
          method: "POST",
          headers: { "X-Notebook-User": userId },
          body: JSON.stringify(parsed),
        });
      } else {
        await withLocalNotebookLock(() => writeLocal(parsed));
      }
    },
  };
}
