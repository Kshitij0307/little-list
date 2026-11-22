import { z } from "zod";
import {
  applyTaskPatch,
  STATUSES,
  taskSchema,
  validateTaskParent,
  type Task,
} from "./task";

export const MAX_BATCH_TASKS = 500;
const batchIdsSchema = z
  .object({
    ids: z
      .array(z.uuid())
      .min(1, "Select at least one task.")
      .max(MAX_BATCH_TASKS, "Select at most 500 tasks at a time.")
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "Select each task only once.",
      ),
  })
  .strict();
const batchStatusSchema = batchIdsSchema.extend({
  from_status: z.enum(STATUSES),
});
export const taskFocusSchema = batchIdsSchema.extend({
  focus_today: z.boolean(),
});
export type TaskFocus = z.infer<typeof taskFocusSchema>;
export const taskMoveSchema = batchStatusSchema
  .extend({ to_status: z.enum(STATUSES) })
  .refine(
    (input) => input.from_status !== input.to_status,
    "Choose a different status.",
  );
export type TaskMove = z.infer<typeof taskMoveSchema>;
export const taskDeletionSchema = batchIdsSchema.extend({
  deleted_at: z.iso.datetime({ offset: true }),
  restore: z.boolean(),
});
export type TaskDeletion = z.infer<typeof taskDeletionSchema>;
export const taskBatchSchema = z.union([
  taskMoveSchema,
  taskDeletionSchema,
  taskFocusSchema,
]);

export function applyTaskFocus(tasks: Task[], input: TaskFocus): Task[] {
  const focus = taskFocusSchema.parse(input);
  const ids = new Set(focus.ids);
  if (
    tasks.filter((task) => ids.has(task.id) && !task.deleted_at).length !==
    ids.size
  )
    throw new Error(
      "Selected tasks changed. Refresh your list and select them again.",
    );
  const now = new Date().toISOString();
  return tasks.map((task) =>
    ids.has(task.id)
      ? applyTaskPatch(task, { focus_today: focus.focus_today }, now)
      : task,
  );
}

export function parseFocusedTasks(value: unknown, input: TaskFocus): Task[] {
  const tasks = taskSchema.array().parse(value);
  const ids = new Set(input.ids);
  if (
    tasks.length !== ids.size ||
    new Set(tasks.map((task) => task.id)).size !== ids.size ||
    tasks.some(
      (task) =>
        !ids.has(task.id) ||
        task.focus_today !== input.focus_today ||
        !!task.deleted_at,
    )
  )
    throw new Error("Could not confirm the focus change. Refresh your list.");
  return tasks;
}

function indexChildren(tasks: Task[]): Map<string, Task[]> {
  const children = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.parent_id) continue;
    const siblings = children.get(task.parent_id) ?? [];
    siblings.push(task);
    children.set(task.parent_id, siblings);
  }
  return children;
}

// Upgrade browser data written before deletion included descendants.
export function repairDeletedTaskTrees(tasks: Task[]): Task[] {
  const children = indexChildren(tasks);
  const changed = new Map<string, Task>();
  const queue = tasks.filter((task) => !!task.deleted_at);
  for (let index = 0; index < queue.length; index++)
    for (const child of children.get(queue[index].id) ?? []) {
      if (child.deleted_at || changed.has(child.id)) continue;
      const deleted = applyTaskPatch(child, {
        deleted_at: queue[index].deleted_at,
      });
      changed.set(child.id, deleted);
      queue.push(deleted);
    }
  return changed.size
    ? tasks.map((task) => changed.get(task.id) ?? task)
    : tasks;
}

// Roots share one list scope; descendants can have any status and depth.
export function taskDeletionTargets(
  tasks: Task[],
  input: TaskDeletion,
): Task[] {
  const deletion = taskDeletionSchema.parse(input);
  const ids = new Set(deletion.ids);
  const roots = tasks.filter((task) => ids.has(task.id));
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const matches = (task: Task) =>
    deletion.restore
      ? !!task.deleted_at &&
        Date.parse(task.deleted_at) === Date.parse(deletion.deleted_at)
      : !task.deleted_at;
  if (roots.length !== ids.size || roots.some((task) => !matches(task)))
    throw new Error(
      "Selected tasks changed. Refresh your list and select them again.",
    );
  if (deletion.restore)
    for (const root of roots) {
      let ancestorId = root.parent_id;
      let hasSelectedAncestor = false;
      while (ancestorId) {
        if (ids.has(ancestorId)) {
          hasSelectedAncestor = true;
          break;
        }
        ancestorId = byId.get(ancestorId)?.parent_id ?? null;
      }
      if (!hasSelectedAncestor)
        validateTaskParent(tasks, root.id, root.parent_id);
    }
  const children = indexChildren(tasks.filter(matches));
  const targets = [...roots];
  for (let index = 0; index < targets.length; index++)
    for (const child of children.get(targets[index].id) ?? []) {
      if (ids.has(child.id)) continue;
      ids.add(child.id);
      targets.push(child);
    }
  return targets;
}

export function applyTaskDeletion(tasks: Task[], input: TaskDeletion): Task[] {
  const ids = new Set(taskDeletionTargets(tasks, input).map((task) => task.id));
  return tasks.map((task) =>
    ids.has(task.id)
      ? applyTaskPatch(task, {
          deleted_at: input.restore ? null : input.deleted_at,
        })
      : task,
  );
}

export function parseDeletedTasks(value: unknown, input: TaskDeletion): Task[] {
  const tasks = taskSchema.array().parse(value);
  const roots = new Set(input.ids);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const reached = new Set(roots);
  const queue = tasks.filter((task) => roots.has(task.id));
  const children = indexChildren(tasks);
  for (let index = 0; index < queue.length; index++)
    for (const child of children.get(queue[index].id) ?? []) {
      if (reached.has(child.id)) continue;
      reached.add(child.id);
      queue.push(child);
    }
  if (
    byId.size !== tasks.length ||
    queue.length !== tasks.length ||
    input.ids.some((id) => !byId.has(id)) ||
    tasks.some((task) =>
      input.restore
        ? !!task.deleted_at
        : !task.deleted_at ||
          Date.parse(task.deleted_at) !== Date.parse(input.deleted_at),
    )
  )
    throw new Error("Could not confirm the task deletion. Refresh your list.");
  return tasks;
}

export function applyTaskMove(tasks: Task[], input: TaskMove): Task[] {
  const move = taskMoveSchema.parse(input);
  const ids = new Set(move.ids);
  const selected = tasks.filter((task) => ids.has(task.id));
  if (
    selected.length !== ids.size ||
    selected.some((task) => task.deleted_at || task.status !== move.from_status)
  )
    throw new Error(
      "Selected tasks changed. Refresh your list and select them again.",
    );
  const now = new Date().toISOString();
  return tasks.map((task) =>
    ids.has(task.id)
      ? applyTaskPatch(task, { status: move.to_status }, now)
      : task,
  );
}

export function parseMovedTasks(value: unknown, input: TaskMove): Task[] {
  const tasks = taskSchema.array().parse(value);
  const ids = new Set(input.ids);
  if (
    tasks.length !== ids.size ||
    new Set(tasks.map((task) => task.id)).size !== ids.size ||
    tasks.some(
      (task) =>
        !ids.has(task.id) || task.status !== input.to_status || task.deleted_at,
    )
  )
    throw new Error("Could not confirm the task move. Refresh your list.");
  return tasks;
}
