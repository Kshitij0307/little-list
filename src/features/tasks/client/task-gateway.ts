import {
  applyTaskPatch,
  makeTask,
  validateTaskParent,
  taskSchema,
  type Task,
  type CreateTask,
  type TaskPatch,
} from "../domain/task";
import {
  applyTaskMove,
  parseMovedTasks,
  taskMoveSchema,
  type TaskMove,
  applyTaskDeletion,
  parseDeletedTasks,
  taskDeletionSchema,
  taskDeletionTargets,
  repairDeletedTaskTrees,
  type TaskDeletion,
  applyTaskFocus,
  parseFocusedTasks,
  taskFocusSchema,
  type TaskFocus,
} from "../domain/task-batch";
import {
  applyLocalRankMove,
  rankBetween,
  spacedRanks,
  taskRankMoveSchema,
  type TaskRankMove,
} from "../domain/task-rank";
import { planSchema, type Plan } from "@/features/planner/domain/plan";

export type StorageMode = "local" | "cloud";
export interface TaskGateway {
  list(): Promise<{ userId: string | null; tasks: Task[] }>;
  create(input: CreateTask): Promise<Task>;
  update(id: string, input: TaskPatch): Promise<Task>;
  move(input: TaskMove): Promise<Task[]>;
  remove(input: TaskDeletion): Promise<Task[]>;
  setFocus(input: TaskFocus): Promise<Task[]>;
  reorder(input: TaskRankMove): Promise<Task>;
}

const STORAGE_KEY = "little-list.tasks.v1";
const emptyPlan: Plan = planSchema.parse({ zone: null, blocks: [] });

export function readLocalNotebook() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved)
    return { tasks: [] as Task[], plan: emptyPlan, needsUpgrade: false };
  let tasks: Task[];
  let plan = emptyPlan;
  let upgraded = false;
  try {
    const value = JSON.parse(saved);
    const raw = (Array.isArray(value) ? value : value.tasks) as Record<
      string,
      unknown
    >[];
    if (!Array.isArray(value)) plan = planSchema.parse(value.plan);
    const grouped = new Map<string, Record<string, unknown>[]>();
    for (const task of raw) {
      if ("pin_color" in task) {
        delete task.pin_color;
        upgraded = true;
      }
      if (!("pinned" in task) && typeof task.starred === "boolean") {
        task.pinned = task.starred;
        upgraded = true;
      }
      const key = `${String(task.parent_id ?? "root")}:${String(task.status)}:${String(task.pinned ?? false)}`;
      const group = grouped.get(key) ?? [];
      group.push(task);
      grouped.set(key, group);
    }
    for (const group of grouped.values()) {
      const missing = group.some((task) => typeof task.rank !== "string");
      if (!missing) continue;
      upgraded = true;
      group.sort((a, b) =>
        Boolean(a.pinned) !== Boolean(b.pinned)
          ? Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
          : String(b.created_at).localeCompare(String(a.created_at)),
      );
      const ranks = spacedRanks(group.length);
      group.forEach((task, index) => (task.rank = ranks[index]));
    }
    const parsed = taskSchema.array().parse(raw);
    tasks = parsed;
  } catch {
    throw new Error(
      "Your saved list could not be read. It has been left untouched.",
    );
  }
  const repaired = repairDeletedTaskTrees(tasks);
  return {
    tasks: repaired,
    plan,
    needsUpgrade: upgraded || repaired !== tasks,
  };
}

export function writeLocalNotebook(tasks: Task[], plan: Plan) {
  try {
    const value = plan.zone || plan.blocks.length ? { tasks, plan } : tasks;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    throw new Error(
      "This browser could not save your list. Check that storage is available.",
    );
  }
}

export function withLocalNotebookLock<T>(operation: () => T): Promise<T> {
  return typeof window !== "undefined" && navigator.locks
    ? navigator.locks.request(STORAGE_KEY, operation)
    : Promise.resolve().then(operation);
}

function readLocal() {
  return readLocalNotebook().tasks.filter((task) => task.show_in_tasks);
}

function writeLocal(tasks: Task[]) {
  const notebook = readLocalNotebook();
  writeLocalNotebook(
    [...tasks, ...notebook.tasks.filter((task) => !task.show_in_tasks)],
    notebook.plan,
  );
}

export async function request(
  path: string,
  options?: RequestInit,
): Promise<unknown> {
  const headers = new Headers(options?.headers);
  if (!headers.has("Content-Type"))
    headers.set("Content-Type", "application/json");
  const response = await fetch(path, {
    ...options,
    cache: "no-store",
    headers,
  });
  const body = await response.json().catch(() => null);
  if (response.status === 401) {
    window.location.replace("/login");
    throw new Error("Your session expired. Please sign in again.");
  }
  if (!response.ok)
    throw new Error(body?.error ?? "Could not connect. Please try again.");
  return body;
}

export function createGateway(mode: StorageMode): TaskGateway {
  if (mode === "cloud")
    return {
      list: async () => {
        const result = await request("/api/tasks");
        if (
          !result ||
          typeof result !== "object" ||
          !("userId" in result) ||
          typeof result.userId !== "string" ||
          !("tasks" in result)
        )
          throw new Error("Invalid task list response.");
        return {
          userId: result.userId,
          tasks: taskSchema.array().parse(result.tasks),
        };
      },
      create: async (input) =>
        taskSchema.parse(
          await request("/api/tasks", {
            method: "POST",
            body: JSON.stringify(input),
          }),
        ),
      update: async (id, input) =>
        taskSchema.parse(
          await request(`/api/tasks/${id}`, {
            method: "PATCH",
            body: JSON.stringify(input),
          }),
        ),
      move: async (input) => {
        const move = taskMoveSchema.parse(input);
        return parseMovedTasks(
          await request("/api/tasks/batch", {
            method: "PATCH",
            body: JSON.stringify(move),
          }),
          move,
        );
      },
      remove: async (input) => {
        const deletion = taskDeletionSchema.parse(input);
        return parseDeletedTasks(
          await request("/api/tasks/batch", {
            method: "PATCH",
            body: JSON.stringify(deletion),
          }),
          deletion,
        );
      },
      setFocus: async (input) => {
        const focus = taskFocusSchema.parse(input);
        return parseFocusedTasks(
          await request("/api/tasks/batch", {
            method: "PATCH",
            body: JSON.stringify(focus),
          }),
          focus,
        );
      },
      reorder: async (input) =>
        taskSchema.parse(
          await request("/api/tasks/reorder", {
            method: "PATCH",
            body: JSON.stringify(taskRankMoveSchema.parse(input)),
          }),
        ),
    };
  return {
    list: () =>
      withLocalNotebookLock(() => {
        const notebook = readLocalNotebook();
        if (notebook.needsUpgrade) {
          writeLocalNotebook(notebook.tasks, notebook.plan);
        }
        return {
          userId: null,
          tasks: notebook.tasks.filter(
            (task) => task.show_in_tasks && !task.deleted_at,
          ),
        };
      }),
    create: (input) =>
      withLocalNotebookLock(() => {
        const tasks = readLocal();
        const siblings = tasks
          .filter(
            (task) =>
              !task.deleted_at &&
              task.parent_id === input.parent_id &&
              task.status === input.status &&
              task.pinned === input.pinned,
          )
          .sort((a, b) => a.rank.localeCompare(b.rank));
        const task = makeTask(
          input,
          undefined,
          rankBetween(null, siblings.at(0)?.rank ?? null),
        );
        validateTaskParent(tasks, task.id, task.parent_id);
        writeLocal([...tasks, task]);
        return task;
      }),
    update: (id, input) =>
      withLocalNotebookLock(() => {
        const tasks = readLocal();
        const current = tasks.find((task) => task.id === id);
        if (!current) throw new Error("Task not found. Refresh your list.");
        let task = applyTaskPatch(current, input);
        if (
          (input.status !== undefined && input.status !== current.status) ||
          (input.parent_id !== undefined &&
            input.parent_id !== current.parent_id) ||
          (input.pinned !== undefined && input.pinned !== current.pinned)
        ) {
          const first = tasks
            .filter(
              (item) =>
                item.id !== id &&
                !item.deleted_at &&
                item.status === task.status &&
                item.parent_id === task.parent_id &&
                item.pinned === task.pinned,
            )
            .sort((a, b) => a.rank.localeCompare(b.rank))
            .at(0);
          task = { ...task, rank: rankBetween(null, first?.rank ?? null) };
        }
        if (input.parent_id !== undefined)
          validateTaskParent(tasks, id, task.parent_id);
        const patched = tasks.map((item) => (item.id === id ? task : item));
        if (
          input.deleted_at !== undefined &&
          input.deleted_at !== current.deleted_at
        ) {
          const deletion = taskDeletionSchema.parse({
            ids: [id],
            deleted_at: input.deleted_at ?? current.deleted_at,
            restore: input.deleted_at === null,
          });
          // Keep the previous deletion state while applying other patched fields.
          writeLocal(
            applyTaskDeletion(
              patched.map((item) =>
                item.id === id
                  ? { ...task, deleted_at: current.deleted_at }
                  : item,
              ),
              deletion,
            ),
          );
        } else writeLocal(patched);
        return task;
      }),
    move: (input) =>
      withLocalNotebookLock(() => {
        const move = taskMoveSchema.parse(input);
        const tasks = applyTaskMove(readLocal(), move);
        writeLocal(tasks);
        return tasks.filter((task) => move.ids.includes(task.id));
      }),
    remove: (input) =>
      withLocalNotebookLock(() => {
        const deletion = taskDeletionSchema.parse(input);
        const current = readLocal();
        const ids = new Set(
          taskDeletionTargets(current, deletion).map((task) => task.id),
        );
        const tasks = applyTaskDeletion(current, deletion);
        writeLocal(tasks);
        return tasks.filter((task) => ids.has(task.id));
      }),
    setFocus: (input) =>
      withLocalNotebookLock(() => {
        const focus = taskFocusSchema.parse(input);
        const tasks = applyTaskFocus(readLocal(), focus);
        writeLocal(tasks);
        return tasks.filter((task) => focus.ids.includes(task.id));
      }),
    reorder: (input) =>
      withLocalNotebookLock(() => {
        const result = applyLocalRankMove(readLocal(), input);
        writeLocal(result.tasks);
        return result.moved;
      }),
  };
}
