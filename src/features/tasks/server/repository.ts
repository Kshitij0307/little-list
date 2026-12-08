import "server-only";
import { requireTaskSession } from "@/features/auth/server/session";
export { storageMode } from "@/lib/supabase/config";
import {
  createTaskSchema,
  taskSchema,
  updateTaskSchema,
  type CreateTask,
  type Task,
  type TaskPatch,
} from "../domain/task";
import {
  parseMovedTasks,
  taskMoveSchema,
  type TaskMove,
  parseDeletedTasks,
  taskDeletionSchema,
  type TaskDeletion,
  parseFocusedTasks,
  taskFocusSchema,
  type TaskFocus,
} from "../domain/task-batch";
import { taskRankMoveSchema, type TaskRankMove } from "../domain/task-rank";

export class TaskRepositoryError extends Error {}
export class TaskConflictError extends Error {}

export async function reorderTask(input: TaskRankMove) {
  const move = taskRankMoveSchema.parse(input);
  const { client } = await requireTaskSession();
  const { data, error } = await client.rpc("move_task_rank", {
    task_id: move.id,
    before_id: move.before_id,
    after_id: move.after_id,
    destination_status: move.status,
    destination_parent_id: move.parent_id,
    destination_pinned: move.pinned,
  });
  if (error?.code === "23514")
    throw new TaskConflictError("The list changed. Refresh and try again.");
  if (error) throw new TaskRepositoryError("Unable to save the task order.");
  return taskSchema.parse(data);
}

export async function deleteTasks(input: TaskDeletion) {
  const deletion = taskDeletionSchema.parse(input);
  const { client } = await requireTaskSession();
  const { data, error } = await client.rpc("delete_tasks_anywhere", {
    task_ids: deletion.ids,
    deletion_time: deletion.deleted_at,
    restoring: deletion.restore,
  });
  if (error?.code === "23514")
    throw new TaskConflictError(
      "Selected tasks changed. Refresh your list and select them again.",
    );
  if (error)
    throw new TaskRepositoryError("Unable to update the selected tasks.");
  return parseDeletedTasks(data, deletion);
}

export async function moveTasks(input: TaskMove) {
  const move = taskMoveSchema.parse(input);
  const { client } = await requireTaskSession();
  const { data, error } = await client.rpc("move_tasks_across_lists", {
    task_ids: move.ids,
    from_status: move.from_status,
    to_status: move.to_status,
  });
  if (error?.code === "23514")
    throw new TaskConflictError(
      "Selected tasks changed. Refresh your list and select them again.",
    );
  if (error)
    throw new TaskRepositoryError("Unable to move the selected tasks.");
  return parseMovedTasks(data, move);
}

export async function focusTasks(input: TaskFocus) {
  const focus = taskFocusSchema.parse(input);
  const { client } = await requireTaskSession();
  const { data, error } = await client.rpc("focus_tasks", {
    task_ids: focus.ids,
    focused: focus.focus_today,
  });
  if (error?.code === "23514")
    throw new TaskConflictError(
      "Selected tasks changed. Refresh your list and select them again.",
    );
  if (error) throw new TaskRepositoryError("Unable to update focus today.");
  return parseFocusedTasks(data, focus);
}

export async function listTasks(
  session?: Awaited<ReturnType<typeof requireTaskSession>>,
) {
  const { client, user } = session ?? (await requireTaskSession());
  const tasks: Task[] = [];
  const pageSize = 500;
  // Supabase caps individual responses; page through so older tasks remain visible.
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from("tasks")
      .select("*")
      .eq("user_id", user.id)
      .eq("show_in_tasks", true)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) throw new TaskRepositoryError("Unable to load tasks.");
    const page = taskSchema.array().parse(data);
    tasks.push(...page);
    if (page.length < pageSize) return { userId: user.id, tasks };
  }
}

export async function createTask(input: CreateTask) {
  const { client, user } = await requireTaskSession();
  const { data, error } = await client
    .from("tasks")
    .insert({ ...createTaskSchema.parse(input), user_id: user.id })
    .select()
    .single();
  if (error) throw new TaskRepositoryError("Unable to create the task.");
  return taskSchema.parse(data);
}

export async function updateTask(id: string, input: TaskPatch) {
  const { client, user } = await requireTaskSession();
  const { data, error } = await client
    .from("tasks")
    .update(updateTaskSchema.parse(input))
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("show_in_tasks", true)
    .select()
    .maybeSingle();
  if (error) throw new TaskRepositoryError("Unable to update the task.");
  return data ? taskSchema.parse(data) : null;
}
