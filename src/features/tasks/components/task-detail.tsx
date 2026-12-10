"use client";
import feedbackStyles from "@/components/ui/feedback.module.css";
import detailStyles from "./task-detail.module.css";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { NotebookStatus } from "@/components/notebook-status";
import { NotebookNotice } from "@/components/notebook-notice";
import { Button } from "@/components/ui/button";
import { NotebookToast } from "@/components/notebook-toast";
import { useTaskContext } from "../hooks/tasks-provider";
import { TaskForm, type ScheduleStatus } from "./task-form";
import { TaskDetailPanels } from "./task-detail-panels";
import { SubtaskSection } from "./subtask-section";
import { TaskErrorBanner } from "./task-error-banner";
import { useGuardedNavigation } from "@/components/unsaved-changes-provider";
import { BookingForm } from "@/features/planner/components/booking-form";
import { createPlannerGateway } from "@/features/planner/client/gateway";
import {
  homeDate,
  monthStart,
  offsetDate,
  offsetMonth,
} from "@/features/planner/domain/calendar";
import type { PlanCommand } from "@/features/planner/domain/plan";

type ScheduleWindow = {
  day: string;
  dateRange: { min: string; max: string; period: "month" };
};
function scheduledDateLabel(date: string) {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function TaskDetail({ taskId }: { taskId: string }) {
  const { tasks, loading, busy, error, update, mode, userId } =
    useTaskContext();
  const router = useRouter();
  const navigate = useGuardedNavigation();
  const [scheduleWindow, setScheduleWindow] = useState<ScheduleWindow | null>(
    null,
  );
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [scheduleNotice, setScheduleNotice] = useState(false);
  const [scheduleRetry, setScheduleRetry] = useState(0);
  const [scheduleState, setScheduleState] = useState<{
    taskId: string;
    result: ScheduleStatus;
  }>({
    taskId: "",
    result: { status: "checking" },
  });
  const plannerGateway = useMemo(
    () => createPlannerGateway(mode, userId),
    [mode, userId],
  );
  const task = tasks.find((item) => item.id === taskId && !item.deleted_at);
  const scheduleTaskId = task?.id;
  const scheduleTaskStatus = task?.status;
  useEffect(() => {
    if (!scheduleTaskId || scheduleTaskStatus === "done") return;
    let active = true;
    void plannerGateway
      .list(null, scheduleTaskId)
      .then((plan) => {
        if (!active) return;
        const scheduled = plan.blocks
          .filter(
            (block) =>
              block.task_id === scheduleTaskId ||
              block.source_task_id === scheduleTaskId,
          )
          .sort((a, b) => a.booking.date.localeCompare(b.booking.date))[0];
        setScheduleState({
          taskId: scheduleTaskId,
          result: scheduled
            ? { status: "scheduled", date: scheduled.booking.date }
            : { status: "available" },
        });
      })
      .catch(() => {
        if (active)
          setScheduleState({
            taskId: scheduleTaskId,
            result: { status: "error" },
          });
      });
    return () => {
      active = false;
    };
  }, [plannerGateway, scheduleRetry, scheduleTaskId, scheduleTaskStatus]);
  const scheduleStatus =
    scheduleState.taskId === task?.id
      ? scheduleState.result
      : ({ status: "checking" } satisfies ScheduleStatus);
  useEffect(() => {
    if (!scheduleNotice) return;
    const timer = setTimeout(() => setScheduleNotice(false), 5_000);
    return () => clearTimeout(timer);
  }, [scheduleNotice]);
  if (loading) return <NotebookStatus embedded />;
  if (!task && !error)
    return (
      <NotebookNotice
        kind="not-found"
        embedded
        description="We couldn’t find this task in your notebook. Check the link, or head back to your notebook."
      />
    );
  if (!task)
    return (
      <div
        className={[
          feedbackStyles["empty-state"],
          feedbackStyles["task-route-state"],
        ].join(" ")}
      >
        <h2>Your task could not be loaded.</h2>
        <TaskErrorBanner />
        <Button variant="secondary" size="sm" asChild>
          <Link href="/">
            <ArrowLeft size={14} /> Back to notebook
          </Link>
        </Button>
      </div>
    );
  const currentTask = task;
  const parent = tasks.find(
    (item) => item.id === task.parent_id && !item.deleted_at,
  );

  function openPlannerSchedule() {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    const day = homeDate(zone, new Date());
    const min = monthStart(day);
    setScheduleWindow({
      day,
      dateRange: {
        min,
        max: offsetDate(offsetMonth(min, 1), -1),
        period: "month",
      },
    });
  }

  async function saveSchedule(command: PlanCommand) {
    setScheduleBusy(true);
    try {
      await plannerGateway.write(command);
      setScheduleNotice(true);
      if (
        (command.action === "link" || command.action === "one-off") &&
        command.sourceTaskId === currentTask.id
      ) {
        setScheduleState({
          taskId: currentTask.id,
          result: { status: "scheduled", date: command.booking.date },
        });
      }
    } finally {
      setScheduleBusy(false);
    }
  }

  return (
    <div className={detailStyles["task-detail"]}>
      <TaskErrorBanner />
      <header className={detailStyles["task-detail-header"]}>
        <div
          className={detailStyles["task-breadcrumbs"]}
          aria-label="Task breadcrumb"
        >
          <Link href="/">
            <ArrowLeft size={14} /> All tasks
          </Link>
          {parent && (
            <>
              <span>/</span>
              <Link href={`/tasks/${parent.id}`}>{parent.title}</Link>
            </>
          )}
        </div>
        <p className={detailStyles["eyebrow"]}>A little more detail</p>
        <h2 className={detailStyles["task-detail-title"]}>{task.title}</h2>
        <p className={detailStyles["task-detail-description"]}>
          Shape the task, then move each smaller step at its own pace.
        </p>
      </header>
      <TaskDetailPanels
        details={
          <TaskForm
            key={`form-${task.id}`}
            task={task}
            busy={busy}
            onSave={(patch) => update(task.id, patch)}
            onSchedule={
              task.status === "done" ? undefined : openPlannerSchedule
            }
            scheduleStatus={scheduleStatus}
            scheduledDateLabel={
              scheduleStatus.status === "scheduled"
                ? scheduledDateLabel(scheduleStatus.date)
                : undefined
            }
            onRetrySchedule={() => {
              setScheduleState({
                taskId: task.id,
                result: { status: "checking" },
              });
              setScheduleRetry((current) => current + 1);
            }}
            onMoveToMainList={
              task.parent_id
                ? () =>
                    update(
                      task.id,
                      { parent_id: null },
                      "Subtask moved to main list",
                    )
                : undefined
            }
          />
        }
        subtasks={
          <SubtaskSection
            key={`subtasks-${task.id}`}
            taskId={task.id}
            onOpenTask={(id) => navigate(() => router.push(`/tasks/${id}`))}
          />
        }
      />
      {scheduleWindow && task.status !== "done" && (
        <BookingForm
          key={task.id}
          day={scheduleWindow.day}
          dateRange={scheduleWindow.dateRange}
          linkedTask={task}
          chooseLinkedType
          progressItems={[]}
          tasks={tasks}
          save={saveSchedule}
          close={() => setScheduleWindow(null)}
          busy={scheduleBusy}
          paused={false}
          dialogTitle="Schedule in Planner"
        />
      )}
      {scheduleNotice && (
        <NotebookToast onDismiss={() => setScheduleNotice(false)}>
          Scheduled in Planner
        </NotebookToast>
      )}
    </div>
  );
}
