import "server-only";
import { requireTaskSession } from "@/features/auth/server/session";
import {
  TaskConflictError,
  TaskRepositoryError,
} from "@/features/tasks/server/repository";
import { planReadSchema, type PlanCommand } from "../domain/plan";
import { roadmapConflict, roadmapSchema, sameRoadmap, type SaveRoadmap } from "../domain/roadmap";
import { calendarDates, homeDate, type CalendarSpan } from "../domain/calendar";
import {
  applyRoutineCommand,
  emptyRoutines,
  RoutineConflict,
  routineStateForDates,
  routineStreaksForDate,
  routineStateSchema,
  type RoutineCommand,
} from "../domain/routines";

type Session = Awaited<ReturnType<typeof requireTaskSession>>;

async function readRoutineState({ client, user }: Session) {
  const { data, error } = await client
    .from("planner_routine_state")
    .select("state, revision")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new TaskRepositoryError("Unable to load routines.");
  return {
    state: data ? routineStateSchema.parse(data.state) : emptyRoutines,
    revision: data?.revision ?? 0,
  };
}

export async function readPlanner(
  date: string | null,
  taskId?: string,
  span: CalendarSpan = "day",
  includeRoadmaps = false,
) {
  const { client, user } = await requireTaskSession();
  const settings = await client
    .from("planner_settings")
    .select("home_zone")
    .eq("user_id", user.id)
    .maybeSingle();
  if (settings.error)
    throw new TaskRepositoryError("Unable to load Planner settings.");
  const zone = settings.data?.home_zone ?? null;
  if ((!date && !taskId) || !zone)
    return { userId: user.id, zone, blocks: [], linked: [] };

  const dates = date ? calendarDates(date, span) : [];
  if (taskId) {
    const selectedTask = await client
      .from("tasks")
      .select("id")
      .eq("id", taskId)
      .eq("show_in_tasks", true)
      .is("deleted_at", null)
      .maybeSingle();
    if (selectedTask.error)
      throw new TaskRepositoryError("Unable to load this task’s plan.");
    if (!selectedTask.data)
      return {
        userId: user.id,
        zone,
        blocks: [],
        linked: [],
        effort: [],
      };
  }
  const effort = await client.rpc("read_planner_effort", {
    selected_task: taskId ?? null,
  });
  if (effort?.error)
    throw new TaskRepositoryError("Unable to load effort progress.");
  const blocks = [];
  let offset = 0;
  const pageSize = 500;
  for (;;) {
    const query = client
      .from("planner_blocks")
      .select(
        `id, task_id, source_task_id, title, kind, day, start_time, minutes, fixed, status, actual_minutes, recorded_at, updated_at, tasks${taskId ? "!inner" : ""}(id,title,status,deleted_at,show_in_tasks,estimated_minutes)`,
      )
      .eq("user_id", user.id);
    const page = await (taskId
      ? query
          .or(`task_id.eq.${taskId},source_task_id.eq.${taskId}`)
          .order("day", { ascending: false })
          .order("id")
          .limit(12)
      : query
          .in("day", dates)
          .order("day")
          .order("id")
          .range(offset, offset + pageSize - 1));
    if (page.error) throw new TaskRepositoryError("Unable to load your plan.");
    blocks.push(...page.data);
    if (taskId || page.data.length < pageSize) break;
    offset += pageSize;
  }
  const linked = new Map();
  for (const block of blocks) {
    const task = Array.isArray(block.tasks) ? block.tasks[0] : block.tasks;
    if (task) linked.set(task.id, task);
  }
  const routineState =
    date && !taskId
      ? (await readRoutineState({ client, user })).state
      : undefined;
  const today = zone ? homeDate(zone, new Date()) : null;
  return planReadSchema.parse({
    userId: user.id,
    zone,
    routineState: routineState
      ? routineStateForDates(routineState, dates)
      : undefined,
    routineStreaks:
      routineState && today ? routineStreaksForDate(routineState, today) : [],
    linked: [...linked.values()],
    roadmaps: includeRoadmaps && !taskId ? await readRoadmaps({ client, user }) : [],
    effort: effort?.data ?? [],
    blocks: blocks.map((block) => ({
      ...block,
      booking: {
        date: block.day,
        time: block.start_time?.slice(0, 5) ?? null,
        minutes: block.minutes,
      },
    })),
  });
}

export async function writePlanner(
  command: PlanCommand,
  expectedUserId: string,
) {
  const session = await requireTaskSession();
  if (session.user.id !== expectedUserId)
    throw new TaskConflictError(
      "Your account changed. Refresh your notebook before saving.",
    );
  const { client } = session;
  if (
    command.action === "routine-save" ||
    command.action === "routine-move" ||
    command.action === "routine-status" ||
    command.action === "routine-delete" ||
    command.action === "routine-close-day"
  ) {
    await writeRoutine(session, command);
    return;
  }
  if (command.action === "roadmap-save") {
    await writeRoadmap(session, command);
    return;
  }
  if (command.action === "progress-create") {
    const { error } = await client.rpc("create_planner_progress_item", {
      task_id: command.taskId,
      item_title: command.title,
      total_minutes: command.estimatedMinutes,
    });
    if (error?.code === "23505" || error?.code === "23514")
      throw new TaskConflictError("This progress item could not be added.");
    if (error) throw new TaskRepositoryError("Unable to add to progress.");
    return;
  }
  if (
    (command.action === "link" || command.action === "one-off") &&
    command.sourceTaskId
  ) {
    const { error } = await client.rpc("write_planner_task_schedule", {
      command,
    });
    if (error?.code === "23505" || error?.code === "23514")
      throw new TaskConflictError(
        error.message.includes("already scheduled")
          ? "This task is already scheduled in Planner."
          : "This booking or task changed. Refresh and try again.",
      );
    if (error) throw new TaskRepositoryError("Unable to save your plan.");
    return;
  }
  const { error } = await client.rpc("write_planner", { command });
  if (error?.code === "23505" || error?.code === "23514")
    throw new TaskConflictError(
      "This booking or task changed. Refresh and try again.",
    );
  if (error) throw new TaskRepositoryError("Unable to save your plan.");
}

async function writeRoutine(session: Session, command: RoutineCommand) {
  const { client, user } = session;
  const settings = await client
    .from("planner_settings")
    .select("home_zone")
    .eq("user_id", user.id)
    .maybeSingle();
  if (settings.error)
    throw new TaskRepositoryError("Unable to load Planner settings.");
  if (!settings.data)
    throw new TaskConflictError("Choose your home time zone first.");
  const now = new Date();
  const today = homeDate(settings.data.home_zone, now);
  // An unrelated change can advance the stored revision without changing
  // this rule or occurrence. Reread once and revalidate the specific edit.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { state, revision } = await readRoutineState(session);
    let next;
    try {
      next = applyRoutineCommand(
        state,
        command,
        today,
        now.toISOString(),
        settings.data.home_zone,
      );
    } catch (error) {
      if (error instanceof RoutineConflict)
        throw new TaskConflictError(error.message);
      throw error;
    }
    if (next === state) return;
    const response = await client.rpc("save_planner_routines", {
      expected_revision: revision,
      next_state: next,
    });
    if (response.error)
      throw new TaskRepositoryError("Unable to save your routine.");
    if (response.data === true) return;
  }
  throw new TaskConflictError(
    "Your routines changed. Refresh Planner and try again.",
  );
}

async function readRoadmaps({ client, user }: Session) {
  const roadmaps = [];
  const size = 100;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await client.from("planner_roadmaps")
      .select("roadmap").eq("user_id", user.id)
      .order("created_at").order("id").range(offset, offset + size - 1);
    if (error) throw new TaskRepositoryError("Unable to load your roadmaps.");
    roadmaps.push(...data.map(({ roadmap }) => roadmapSchema.parse(roadmap)));
    if (data.length < size) return roadmaps;
  }
}

async function writeRoadmap({ client, user }: Session, { previous, roadmap }: SaveRoadmap) {
  const table = () => client.from("planner_roadmaps");
  if (previous === roadmap.revision) throw new TaskConflictError(roadmapConflict);
  const result = previous === null
    ? await table().insert({ id: roadmap.id, user_id: user.id, revision: roadmap.revision, roadmap }).select("id").maybeSingle()
    : await table().update({ revision: roadmap.revision, roadmap })
        .eq("id", roadmap.id).eq("user_id", user.id).eq("revision", previous)
        .select("id").maybeSingle();
  if (result.data) return;
  if (result.error && result.error.code !== "23505")
    throw new TaskRepositoryError("Unable to save your roadmap.");
  const current = await table().select("roadmap").eq("id", roadmap.id)
    .eq("user_id", user.id).maybeSingle();
  if (current.error) throw new TaskRepositoryError("Unable to save your roadmap.");
  if (current.data && sameRoadmap(roadmapSchema.parse(current.data.roadmap), roadmap)) return;
  throw new TaskConflictError(roadmapConflict);
}
