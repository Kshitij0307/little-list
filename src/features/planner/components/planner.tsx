"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  Plus,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { NotebookStatus } from "@/components/notebook-status";
import { NotebookFooter } from "@/components/notebook-footer";
import feedbackStyles from "@/components/ui/feedback.module.css";
import paper from "@/components/ui/paper.module.css";
import { useTaskContext } from "@/features/tasks/hooks/tasks-provider";
import { dateOnly } from "@/features/tasks/domain/task";
import { createPlannerGateway } from "../client/gateway";
import {
  calendarDates,
  homeDate,
  monthStart,
  offsetDate,
  offsetMonth,
  weekDates,
  type CalendarSpan,
} from "../domain/calendar";
import {
  type Block,
  type PlanCommand,
  type PlanRead,
  type ProgressItem,
} from "../domain/plan";
import { minutesLabel, recordedMinutes } from "../domain/effort";
import { AgendaCard, type AgendaOption, type CardAction } from "./agenda-card";
import { DayCalendar, type CalendarPlacement } from "./day-calendar";
import { BookingForm } from "./booking-form";
import { DeleteForm } from "./delete-form";
import { EffortForm, type EffortEdit } from "./effort-form";
import { ProgressItemForm } from "./progress-item-form";
import { EffortProgress, ProgressItems } from "./effort-progress";
import { EveningFlow } from "./evening-flow";
import { RoutineForm } from "./routine-form";
import { RoutineLibrary, RoutineStreakPanel } from "./routine-panels";
import { SelectedDayAgenda } from "./selected-day-agenda";
import { WeekCalendar } from "./week-calendar";
import { MonthCalendar } from "./month-calendar";
import { usePlannerDay } from "./use-planner-day";
import { canCompletePlan } from "../domain/completion";
import {
  occurrencesForDates,
  tracksRoutineStreak,
  type Occurrence,
  type Routine,
  type RoutineStatus,
} from "../domain/routines";
import styles from "./planner.module.css";

type AgendaEntry = Block | Occurrence;
type View = "today" | "week" | "month" | "routines" | "progress" | "review";

const dayLabel = new Intl.DateTimeFormat("en", {
  dateStyle: "full",
  timeZone: "UTC",
});
const timeLabel = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});
const formatTimeRange = (time: string, duration: number) => {
  const [hour, minute] = time.split(":").map(Number);
  const start = new Date(Date.UTC(2000, 0, 1, hour, minute));
  const end = new Date(start.getTime() + duration * 60_000);
  return `${timeLabel.format(start)}–${timeLabel.format(end)}`;
};
const compactDate = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const monthLabel = new Intl.DateTimeFormat("en", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
function PlanSummary({
  title,
  reviewLabel,
  entries,
  labelFor,
  groupByDay = false,
}: {
  title: string;
  reviewLabel: string;
  entries: AgendaEntry[];
  labelFor(entry: AgendaEntry): string;
  groupByDay?: boolean;
}) {
  const counts = {
    done: entries.filter((entry) => entry.status === "done").length,
    open: entries.filter((entry) => entry.status === "open").length,
    skipped: entries.filter((entry) => entry.status === "skipped").length,
    excused: entries.filter((entry) => entry.status === "excused").length,
  };
  const dayGroups = new Map<string, AgendaEntry[]>();
  if (groupByDay) {
    for (const entry of entries) {
      const group = dayGroups.get(entry.booking.date) ?? [];
      group.push(entry);
      dayGroups.set(entry.booking.date, group);
    }
  }

  return (
    <section className={styles.panel}>
      <span className={styles.overline}>{title}</span>
      <h2>
        {counts.open > 0
          ? `${counts.open} still open`
          : entries.length > 0
            ? "Everything accounted for"
            : "A fresh page"}
      </h2>
      <div className={styles.summaryCounts}>
        {(["done", "open", "skipped", "excused"] as const)
          .filter((status) => status !== "excused" || counts.excused > 0)
          .map((status) => (
            <span key={status}>
              <b>{counts[status]}</b> {status}
            </span>
          ))}
      </div>
      {entries.length > 0 && (
        <details className={styles.dayReview}>
          <summary>Review {reviewLabel}</summary>
          {groupByDay ? (
            <div className={styles.reviewDays}>
              {[...dayGroups].map(([date, dayEntries]) => (
                <section className={styles.reviewDay} key={date}>
                  <div className={styles.reviewDayHeader}>
                    <h3>{dayLabel.format(new Date(`${date}T00:00:00Z`))}</h3>
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/planner?date=${date}`}>Open day</Link>
                    </Button>
                  </div>
                  <ul>
                    {dayEntries.map((entry) => (
                      <li key={entry.id}>
                        <strong>{labelFor(entry)}</strong>
                        <span>{statusLabel(entry.status)}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ) : (
            <ul>
              {entries.map((entry) => (
                <li key={entry.id}>
                  <strong>{labelFor(entry)}</strong>
                  <span>{statusLabel(entry.status)}</span>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
    </section>
  );
}

function statusLabel(status: AgendaEntry["status"]) {
  return status === "excused" ? "Excused · streak kept" : status;
}

export function Planner() {
  const {
    mode,
    userId,
    tasks,
    reload: reloadTasks,
    loading: tasksLoading,
    busy: tasksBusy,
    update: updateTask,
  } = useTaskContext();
  const router = useRouter();
  const params = useSearchParams();
  const requestedView = params.get("view");
  const view: View =
    requestedView === "week" ||
    requestedView === "month" ||
    requestedView === "routines" ||
    requestedView === "progress" ||
    requestedView === "review"
      ? requestedView
      : "today";
  const requested = dateOnly.safeParse(params.get("date")).data;
  const selectedTask = tasks.find(
    (task) => task.id === params.get("task") && task.status !== "done",
  );
  const gateway = useMemo(
    () => createPlannerGateway(mode, userId),
    [mode, userId],
  );
  const [now, setNow] = useState(() => new Date());
  const [plan, setPlan] = useState<{
    data: PlanRead;
    anchor: string | null;
    span: CalendarSpan;
  }>();
  const [revision, refresh] = useState(0);
  const [editor, setEditor] = useState<
    Block | { item: ProgressItem } | "add" | "progress" | null
  >(null);
  const [effortEditor, setEffortEditor] = useState<EffortEdit | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AgendaEntry | null>(null);
  const [routineDeleteTarget, setRoutineDeleteTarget] = useState<{
    routineId: string;
    version: string;
    title: string;
  } | null>(null);
  const [routineEditor, setRoutineEditor] = useState<{
    routine?: Routine;
    occurrence?: Occurrence;
  } | null>(null);
  const [eveningOpen, setEveningOpen] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dayChanged, setDayChanged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [privatePaused, setPrivatePaused] = useState(false);
  const route = params.toString();
  const [draftRoute, setDraftRoute] = useState(route);
  if (draftRoute !== route) {
    setDraftRoute(route);
    setEditor(null);
    setEffortEditor(null);
    setDeleteTarget(null);
    setRoutineDeleteTarget(null);
    setRoutineEditor(null);
    setEveningOpen(false);
  }
  const writeLock = useRef(false);
  const syncedZone = useRef<string | null>(null);
  const focusAfterSave = useRef<string | null>(null);
  const monthPreview = useRef<HTMLElement>(null);
  const scrollPreview = useRef<string | null>(null);
  const zone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    [],
  );
  const loadTomorrow = useCallback(
    async (date: string) => {
      const result = await gateway.list(weekDates(date)[0], undefined, "week");
      if (mode === "cloud" && result.userId !== userId)
        throw new Error(
          "Your account changed. Refresh your notebook to continue.",
        );
      return result;
    },
    [gateway, mode, userId],
  );
  const today = homeDate(zone, now);
  const day = usePlannerDay(params.toString(), requested, today);
  const isYesterday = day === offsetDate(today, -1);
  const isTomorrow = day === offsetDate(today, 1);
  const week = day ? weekDates(day) : [];
  const span = view === "month" ? "month" : "week";
  const anchor = day && span === "month" ? monthStart(day) : (week[0] ?? null);
  const dates = anchor ? calendarDates(anchor, span) : [];
  const bookingDateRange =
    editor === "add" && day && (view === "week" || view === "month")
      ? view === "week"
        ? { min: week[0], max: week[6], period: "week" as const }
        : {
            min: monthStart(day),
            max: offsetDate(offsetMonth(monthStart(day), 1), -1),
            period: "month" as const,
          }
      : undefined;
  const prefill = selectedTask && params.has("task");
  const canRead =
    !privatePaused &&
    plan &&
    plan.anchor === anchor &&
    plan.span === span &&
    plan.data.zone === zone;
  const title =
    view === "review"
      ? "Weekly review"
      : view === "progress"
        ? "Progress"
        : view === "routines"
          ? "Your routines"
          : view === "week"
            ? "This week"
            : view === "month" && day
              ? monthLabel.format(new Date(`${day}T00:00:00Z`))
              : isYesterday
                ? "Yesterday"
                : day === today
                  ? "Today"
                  : today && day === offsetDate(today, 1)
                    ? "Tomorrow"
                    : "Day plan";
  const period =
    view === "month"
      ? "month"
      : view === "week" || view === "review"
        ? "week"
        : "day";

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await gateway.list(anchor, undefined, span);
        if (!active) return;
        if (mode === "cloud" && data.userId !== userId) {
          setPlan(undefined);
          window.location.replace("/");
          return;
        }
        setPlan({ data, anchor, span });
        setPrivatePaused(false);
        setError("");
      } catch (failure) {
        if (active)
          setError(
            failure instanceof Error
              ? failure.message
              : "Couldn’t load Planner.",
          );
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [gateway, anchor, span, mode, userId, revision]);

  useEffect(() => {
    if (
      privatePaused ||
      !plan ||
      plan.anchor !== anchor ||
      plan.span !== span ||
      plan.data.zone === zone ||
      syncedZone.current === zone
    )
      return;
    syncedZone.current = zone;
    void gateway
      .write({ action: "zone", zone })
      .then(() => refresh((current) => current + 1))
      .catch((failure: unknown) => {
        syncedZone.current = null;
        setError(
          failure instanceof Error
            ? failure.message
            : "Couldn’t update Planner’s time zone.",
        );
      });
  }, [gateway, plan, anchor, span, zone, privatePaused]);

  useEffect(() => {
    if (view !== "month" || day !== scrollPreview.current) return;
    const preview = monthPreview.current;
    if (!preview) return;
    scrollPreview.current = null;
    if (preview.getBoundingClientRect().top >= window.innerHeight - 80)
      preview.scrollIntoView({ block: "start" });
  }, [day, view]);

  useEffect(() => {
    const id = focusAfterSave.current;
    if (!id || !plan) return;
    focusAfterSave.current = null;
    Array.from(document.querySelectorAll<HTMLElement>("[data-entry-focus]"))
      .find(
        (element) =>
          element.dataset.entryFocus === id && element.getClientRects().length,
      )
      ?.focus({ preventScroll: true });
  }, [plan]);

  useEffect(() => {
    let clockDate = homeDate(zone, new Date());
    let midnightTimer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const next = new Date();
      const nextDate = homeDate(zone, next);
      setNow(next);
      if (nextDate !== clockDate) {
        clockDate = nextDate;
        setDayChanged(true);
        refresh((current) => current + 1);
      }
    };
    const scheduleMidnight = () => {
      const next = new Date();
      next.setHours(24, 0, 0, 0);
      midnightTimer = setTimeout(
        () => {
          tick();
          scheduleMidnight();
        },
        next.getTime() - Date.now() + 50,
      );
    };
    scheduleMidnight();
    const onReturn = () => {
      tick();
      refresh((current) => current + 1);
    };
    const visibility = () => {
      if (document.visibilityState === "hidden" && mode === "cloud")
        setPrivatePaused(true);
      else if (document.visibilityState === "visible") onReturn();
    };
    const pageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        if (mode === "cloud") setPrivatePaused(true);
        onReturn();
      }
    };
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", pageShow);
    if (mode === "local") window.addEventListener("storage", onReturn);
    return () => {
      window.clearInterval(timer);
      clearTimeout(midnightTimer);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", pageShow);
      window.removeEventListener("storage", onReturn);
    };
  }, [mode, zone]);

  function goToDate(date: string | null, destination: View = view) {
    setDayChanged(false);
    const next = new URLSearchParams();
    next.set("date", date ?? homeDate(zone, new Date()));
    if (destination !== "today") next.set("view", destination);
    router.push(next.size ? `/planner?${next}` : "/planner", { scroll: false });
  }

  function stepDate(date: string, step: number) {
    goToDate(
      period === "month"
        ? offsetMonth(date, step)
        : offsetDate(date, period === "week" ? step * 7 : step),
    );
  }

  async function save(command: PlanCommand) {
    if (privatePaused) throw new Error("Wait for your notebook to reconnect.");
    if (writeLock.current) throw new Error("A save is still in progress.");
    writeLock.current = true;
    setBusy(true);
    try {
      await gateway.write(command);
      setNotice(
        command.action === "remove"
          ? "Block removed."
          : command.action === "delete-task"
            ? "Task deleted."
            : command.action === "routine-delete"
              ? command.scope === "all"
                ? "Routine deleted."
                : "Occurrence removed."
              : command.action === "zone"
                ? "Planner updated."
                : command.action === "finish"
                  ? "Task finished."
                  : command.action === "progress-create"
                    ? "Added to progress."
                    : command.action === "log-session"
                      ? "Time logged."
                      : "Plan saved.",
      );
      refresh((current) => current + 1);
      if (
        command.action === "one-off" ||
        command.action === "delete-task" ||
        command.action === "remove" ||
        command.action === "status" ||
        command.action === "estimate"
      )
        void reloadTasks();
    } finally {
      writeLock.current = false;
      setBusy(false);
    }
  }

  async function apply(command: PlanCommand, focusId?: string) {
    try {
      await save(command);
      if (focusId) focusAfterSave.current = focusId;
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn’t save your change.",
      );
    }
  }

  function closeEditor() {
    setEditor(null);
    if (prefill) goToDate(requested ?? null);
  }

  async function finishProgressItem(item: ProgressItem) {
    if (!item.show_in_tasks) {
      await apply({ action: "finish", taskId: item.id });
    } else if (await updateTask(item.id, { status: "done" }, "Task finished")) {
      setNotice("Task finished.");
      refresh((current) => current + 1);
    } else {
      setError("Couldn’t finish the task. Refresh your plan and try again.");
    }
  }

  const routineState = canRead ? plan.data.routineState : null;
  const occurrences = routineState
    ? occurrencesForDates(routineState, dates)
    : [];
  const entries: AgendaEntry[] = canRead
    ? [...plan.data.blocks, ...occurrences]
    : [];
  entries.sort((a, b) =>
    (a.booking.time ?? "99").localeCompare(b.booking.time ?? "99"),
  );
  const blocks = entries.filter((entry) => entry.booking.date === day);
  const periodEntries = entries
    .filter((entry) => dates.includes(entry.booking.date))
    .sort(
      (a, b) =>
        a.booking.date.localeCompare(b.booking.date) ||
        (a.booking.time ?? "99").localeCompare(b.booking.time ?? "99"),
    );
  const isTrackedRoutine = (entry: AgendaEntry): entry is Occurrence =>
    entry.kind === "routine" &&
    !!routineState &&
    tracksRoutineStreak(routineState, entry);
  const routineStreaks = canRead ? plan.data.routineStreaks : [];
  const streakByRoutine = new Map(
    routineStreaks.map((streak) => [streak.routineId, streak]),
  );
  const unfinished = entries.filter(
    (entry) => entry.status === "open" && today && entry.booking.date < today,
  );
  const progressItems = canRead ? plan.data.effort : [];
  const plannedSession =
    editor && editor !== "add" && editor !== "progress" && "item" in editor
      ? editor.item
      : undefined;
  const suggestedMinutes = (item: ProgressItem) =>
    Math.min(
      30,
      Math.max(0, (item.estimated_minutes ?? 0) - item.recorded_minutes),
    ) || 30;
  const renderProgressItems = () =>
    today ? (
      <ProgressItems
        items={progressItems}
        busy={busy || tasksBusy}
        plan={(item) => setEditor({ item })}
        log={(item) =>
          setEffortEditor({
            kind: "log",
            task: item,
            date: today,
            minutes: suggestedMinutes(item),
          })
        }
        edit={(item) => setEffortEditor({ kind: "estimate", task: item })}
        finish={(item) => void finishProgressItem(item)}
      />
    ) : null;
  const linked = (block: AgendaEntry) => {
    const entry = plan?.data.linked.find((task) => task.id === block.task_id);
    if (!entry?.show_in_tasks) return entry;
    // Keep visible task fields in the shared task provider.
    const live = tasks.find((task) => task.id === block.task_id);
    return live && !entry.deleted_at ? live : entry;
  };
  const selectedDayEntries =
    view === "week" || view === "month"
      ? blocks.filter((entry) => entry.kind !== "session")
      : blocks;
  const needsReview = (block: AgendaEntry) => {
    const task = linked(block);
    return (
      block.task_id &&
      block.status === "open" &&
      (!task || task.deleted_at || task.status === "done")
    );
  };
  const deleteTask = deleteTarget ? linked(deleteTarget) : null;
  const labelFor = (entry: AgendaEntry) =>
    linked(entry)?.title ?? entry.title ?? "Linked task unavailable";
  const monthCounts = new Map<
    string,
    {
      total: number;
      done: number;
      skipped: number;
      excused: number;
      statuses: AgendaEntry["status"][];
    }
  >();
  for (const entry of entries) {
    if (view === "month") {
      const count = monthCounts.get(entry.booking.date) ?? {
        total: 0,
        done: 0,
        skipped: 0,
        excused: 0,
        statuses: [],
      };
      count.total += 1;
      if (entry.status === "done") count.done += 1;
      if (entry.status === "skipped") count.skipped += 1;
      if (entry.status === "excused") count.excused += 1;
      count.statuses.push(entry.status);
      monthCounts.set(entry.booking.date, count);
    }
  }
  const currentTime = zone
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(now)
    : "";
  const next = blocks.find((block) => {
    const time = block.booking.time;
    if (!time || block.status !== "open" || needsReview(block)) return false;
    if (day !== today) return true;
    const minutes = (clock: string) =>
      Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
    return minutes(time) + block.booking.minutes > minutes(currentTime);
  });
  const currentMinute = currentTime
    ? Number(currentTime.slice(0, 2)) * 60 + Number(currentTime.slice(3, 5))
    : -1;
  const nextStart = next?.booking.time
    ? Number(next.booking.time.slice(0, 2)) * 60 +
      Number(next.booking.time.slice(3, 5))
    : -1;
  const happeningNow =
    day === today &&
    !!next &&
    currentMinute >= nextStart &&
    currentMinute < nextStart + next.booking.minutes;
  const elapsedPercent =
    happeningNow && next
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((currentMinute - nextStart) / next.booking.minutes) * 100,
            ),
          ),
        )
      : 0;
  const conflictsFor = (block: AgendaEntry) => {
    if (!block.booking.time) return [];
    const start =
      Number(block.booking.time.slice(0, 2)) * 60 +
      Number(block.booking.time.slice(3, 5));
    return blocks
      .filter((other) => other.id !== block.id && other.booking.time !== null)
      .filter((other) => {
        const otherStart =
          Number(other.booking.time!.slice(0, 2)) * 60 +
          Number(other.booking.time!.slice(3, 5));
        return (
          start < otherStart + other.booking.minutes &&
          otherStart < start + block.booking.minutes
        );
      })
      .map(labelFor);
  };

  function recordStatus(block: AgendaEntry, status: RoutineStatus) {
    const focusId = `planner-entry-${block.id}`;
    if (block.kind === "routine") {
      return apply(
        {
          action: "routine-status",
          routineId: block.routineId,
          originalDate: block.originalDate,
          version: block.version,
          changeId: crypto.randomUUID(),
          status,
        },
        focusId,
      );
    }
    if (status === "excused")
      throw new Error("Only tracked routine occurrences can be excused.");
    return apply(
      {
        action: "status",
        id: block.id,
        version: block.updated_at,
        status,
      },
      focusId,
    );
  }

  function editBlock(block: AgendaEntry) {
    if (block.kind !== "routine") {
      setEditor(block);
      return;
    }
    const routine = routineState?.routines.find(
      (item) => item.id === block.routineId,
    );
    if (routine) setRoutineEditor({ routine, occurrence: block });
  }

  function renderBlock(
    block: AgendaEntry,
    calendar?: CalendarPlacement,
    mobile = false,
  ) {
    const task = linked(block);
    const review = needsReview(block);
    const label = labelFor(block);
    const isSession = block.kind === "session";
    const tracked = isSession && task?.estimated_minutes != null;
    const sessionReady = isSession && today && block.booking.date <= today;
    const editable = view === "today";
    const open = block.status === "open";
    const canComplete =
      open && !review && canCompletePlan(block.booking, zone, now);
    const canUndo =
      !open &&
      (block.status === "skipped" ||
        isSession ||
        block.kind === "routine" ||
        block.kind === "one-off");
    const primary: CardAction | undefined =
      !editable || (!canComplete && !canUndo)
        ? undefined
        : {
            label: open
              ? isSession
                ? "Complete session"
                : "Mark done"
              : block.status === "skipped"
                ? "Undo skip"
                : block.status === "excused"
                  ? "Undo excuse"
                  : "Undo done",
            run: () =>
              open && isSession
                ? setEffortEditor({ kind: "actual", block, title: label })
                : void recordStatus(block, open ? "done" : "open"),
          };
    const actions: AgendaOption[] = [];
    if (editable) {
      if (open) actions.push("Move");
      if (open && !review) actions.push("Skip");
      if (open && !review && isTrackedRoutine(block))
        actions.push("Excuse this time");
      if (sessionReady && block.status === "done")
        actions.push("Edit recorded time");
      actions.push("Delete…");
    }
    function chooseAction(action: AgendaOption) {
      switch (action) {
        case "Move":
          return editBlock(block);
        case "Skip":
          return void recordStatus(block, "skipped");
        case "Excuse this time":
          return void recordStatus(block, "excused");
        case "Edit recorded time":
          if (isSession)
            setEffortEditor({ kind: "actual", block, title: label });
          return;
        case "Delete…":
          setDeleteTarget(block);
          return;
      }
    }
    const effort =
      tracked && progressItems.find((item) => item.id === block.task_id);
    const detail = [
      block.booking.time ? null : "Anytime",
      minutesLabel(block.booking.minutes),
      block.fixed || block.kind === "commitment" ? "Fixed" : null,
      tracked ? "Progress" : null,
      block.status === "done"
        ? isSession
          ? minutesLabel(recordedMinutes(block)) + " recorded"
          : "Done"
        : block.status === "skipped"
          ? "Skipped"
          : block.status === "excused"
            ? "Excused · streak kept"
            : null,
      review
        ? "Needs review · " +
          (task?.status === "done" && !task.deleted_at
            ? "Task finished"
            : "Task unavailable")
        : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const streak = isTrackedRoutine(block)
      ? streakByRoutine.get(block.routineId)?.current
      : undefined;
    return (
      <AgendaCard
        key={block.id}
        id={block.id}
        title={label}
        href={
          task?.show_in_tasks && !task.deleted_at
            ? `/tasks/${task.id}`
            : undefined
        }
        time={
          block.booking.time
            ? formatTimeRange(block.booking.time, block.booking.minutes)
            : null
        }
        calendar={calendar}
        mobile={mobile}
        conflicts={conflictsFor(block)}
        kind={
          {
            commitment: "One-off",
            session: "Session",
            routine: "Routine",
            "one-off": "One-off",
          }[block.kind]
        }
        status={block.status}
        detail={detail}
        active={view === "today" && block === next}
        streak={view === "today" ? streak : undefined}
        progress={effort ? <EffortProgress item={effort} /> : undefined}
        chooseAction={chooseAction}
        actions={actions}
        primary={primary}
        busy={busy}
      />
    );
  }

  return (
    <main className={styles.workspace}>
      <section
        className={`${paper.surface} ${paper.margin} ${styles.paper}`}
        data-view={view}
        aria-labelledby="planner-title"
      >
        <header className={styles.heading}>
          <div>
            <p className={styles.overline}>Your little list planner</p>
            <h1 id="planner-title">{title}</h1>
            {day && view !== "progress" && (
              <p className={styles.muted}>
                {view === "month" ? (
                  zone.replaceAll("_", " ")
                ) : (
                  <>
                    {view === "week" || view === "review"
                      ? [week[0], week[6]]
                          .map((date) =>
                            compactDate.format(new Date(`${date}T00:00:00Z`)),
                          )
                          .join(" – ")
                      : view === "today"
                        ? dayLabel.format(new Date(`${day}T00:00:00Z`))
                        : "Repeating schedule"}{" "}
                    · {zone.replaceAll("_", " ")}
                  </>
                )}
              </p>
            )}
          </div>
          {day && zone && view !== "routines" && view !== "progress" && (
            <div
              className={styles.dateNav}
              aria-label={`Browse plan ${period}s`}
            >
              <Button
                aria-label={`Previous ${period}`}
                variant="outline"
                size="icon"
                onClick={() => stepDate(day, -1)}
              >
                <ChevronLeft size={18} />
              </Button>
              <Button variant="outline" onClick={() => goToDate(null)}>
                {period === "day" ? "Today" : `This ${period}`}
              </Button>
              <Button
                aria-label={`Next ${period}`}
                variant="outline"
                size="icon"
                onClick={() => stepDate(day, 1)}
              >
                <ChevronRight size={18} />
              </Button>
            </div>
          )}
        </header>
        {dayChanged && (
          <div className={styles.dayChangeNotice} role="status">
            <span>A new day has started.</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => goToDate(null, "today")}
            >
              Open today
            </Button>
          </div>
        )}
        {error && (
          <div className={styles.error} role="alert">
            <p>{error}</p>
            <Button
              variant="outline"
              onClick={() => refresh((current) => current + 1)}
            >
              Refresh plan
            </Button>
          </div>
        )}
        {privatePaused || (!plan && !error) ? (
          <NotebookStatus embedded />
        ) : (
          day && (
            <>
              <nav className={styles.viewNav} aria-label="Planner views">
                <Button
                  type="button"
                  aria-current={
                    view === "today" && isYesterday ? "page" : undefined
                  }
                  variant="ghost"
                  onClick={() => goToDate(offsetDate(today, -1), "today")}
                >
                  Yesterday
                </Button>
                <Button
                  type="button"
                  aria-current={
                    view === "today" && day === today ? "page" : undefined
                  }
                  variant="ghost"
                  onClick={() => goToDate(null, "today")}
                >
                  Today
                </Button>
                <Button
                  type="button"
                  aria-current={
                    view === "today" && isTomorrow ? "page" : undefined
                  }
                  variant="ghost"
                  onClick={() => goToDate(offsetDate(today, 1), "today")}
                >
                  Tomorrow
                </Button>
                <Button
                  type="button"
                  aria-current={view === "week" ? "page" : undefined}
                  variant="ghost"
                  onClick={() => goToDate(requested ?? null, "week")}
                >
                  Week
                </Button>
                <Button
                  type="button"
                  aria-current={view === "month" ? "page" : undefined}
                  variant="ghost"
                  onClick={() => goToDate(requested ?? null, "month")}
                >
                  Month
                </Button>
                <Button
                  type="button"
                  aria-current={view === "routines" ? "page" : undefined}
                  variant="ghost"
                  onClick={() => goToDate(null, "routines")}
                >
                  Routines
                </Button>
                <Button
                  type="button"
                  aria-current={view === "progress" ? "page" : undefined}
                  variant="ghost"
                  onClick={() => goToDate(null, "progress")}
                >
                  Progress
                </Button>
                <Button
                  variant="ghost"
                  aria-current={view === "review" ? "page" : undefined}
                  onClick={() => goToDate(requested ?? null, "review")}
                >
                  Review
                </Button>
              </nav>
              {canRead &&
                view !== "today" &&
                view !== "review" &&
                view !== "progress" && (
                  <div className={styles.sectionHead}>
                    <div>
                      <h2>
                        {view === "routines"
                          ? "Repeat what matters"
                          : view === "week"
                            ? "Your week"
                            : "The month at a glance"}
                      </h2>
                      <p>
                        {view === "routines"
                          ? "Edit a routine here or move a single occurrence from its day."
                          : view === "week"
                            ? "Select a day to see its plans below."
                            : "Select a date to see its agenda."}
                      </p>
                    </div>
                    <Button
                      variant={view === "routines" ? "default" : "outline"}
                      disabled={busy}
                      onClick={() =>
                        view === "routines"
                          ? setRoutineEditor({})
                          : setEditor("add")
                      }
                    >
                      <Plus size={16} />
                      {view === "routines"
                        ? "New routine"
                        : view === "week"
                          ? "Add to week"
                          : "Add to month"}
                    </Button>
                  </div>
                )}
              {canRead && view === "review" ? (
                <>
                  <div className={styles.reviewGrid}>
                    <div className={styles.reviewHighlights}>
                      <section className={styles.panel}>
                        <span className={styles.overline}>This week</span>
                        <h2>The work you did</h2>
                        <p>
                          {entries.filter((e) => e.status === "done").length}{" "}
                          completed blocks ·{" "}
                          {entries.filter((e) => e.status === "skipped").length}{" "}
                          skipped
                          {entries.some((e) => e.status === "excused") && (
                            <>
                              {" · "}
                              {
                                entries.filter((e) => e.status === "excused")
                                  .length
                              }{" "}
                              excused · streak kept
                            </>
                          )}
                        </p>
                      </section>
                      <RoutineStreakPanel
                        routines={routineState?.routines ?? []}
                        streaks={routineStreaks}
                        today={today ?? day}
                        title="Current runs"
                      />
                    </div>
                    <section className={styles.panel}>
                      <span className={styles.overline}>Clear the page</span>
                      <h2>Unfinished plans</h2>
                      {unfinished.length ? (
                        <ul>
                          {unfinished.map((e) => (
                            <li key={e.id}>
                              <Link href={`/planner?date=${e.booking.date}`}>
                                {labelFor(e)} ·{" "}
                                {compactDate.format(
                                  new Date(e.booking.date + "T00:00:00Z"),
                                )}
                              </Link>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>No open bookings from earlier days this week.</p>
                      )}
                    </section>
                  </div>
                  {progressItems.length > 0 && (
                    <div className={styles.reviewProgress}>
                      {renderProgressItems()}
                    </div>
                  )}
                </>
              ) : canRead && view === "routines" && today && routineState ? (
                <RoutineLibrary
                  routines={routineState.routines}
                  streaks={routineStreaks}
                  today={today}
                  busy={busy}
                  edit={(routine) => setRoutineEditor({ routine })}
                />
              ) : canRead && view === "progress" && today ? (
                <div className={styles.progressPage}>
                  <div className={styles.sectionHead}>
                    <p>Track time spent and plan the next block.</p>
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => setEditor("progress")}
                    >
                      <Plus size={16} />
                      Add to progress
                    </Button>
                  </div>
                  {progressItems.length > 0 ? (
                    renderProgressItems()
                  ) : (
                    <section className={styles.panel}>
                      <p>Nothing to track yet. Add an item to get started.</p>
                    </section>
                  )}
                </div>
              ) : canRead && view === "week" && today ? (
                <div className={styles.calendarLayout}>
                  <WeekCalendar
                    dates={week}
                    selected={day}
                    today={today}
                    entries={entries.map((entry) => ({
                      id: entry.id,
                      date: entry.booking.date,
                      start: entry.booking.time,
                      duration: entry.booking.minutes,
                      title: labelFor(entry),
                      time: entry.booking.time
                        ? formatTimeRange(
                            entry.booking.time,
                            entry.booking.minutes,
                          )
                        : "Anytime",
                      kind: entry.kind,
                      status: entry.status,
                    }))}
                    choose={goToDate}
                  />
                  <SelectedDayAgenda
                    dateLabel={dayLabel.format(new Date(`${day}T00:00:00Z`))}
                    href={`/planner?date=${day}`}
                    entries={selectedDayEntries}
                    renderEntry={renderBlock}
                    emptyMessage="No other plans for this day."
                  />
                  <PlanSummary
                    title="The week so far"
                    reviewLabel="this week"
                    entries={periodEntries}
                    labelFor={labelFor}
                    groupByDay
                  />
                </div>
              ) : canRead && view === "month" && today ? (
                <div className={styles.calendarLayout}>
                  <MonthCalendar
                    dates={dates}
                    selected={day}
                    today={today}
                    counts={monthCounts}
                    choose={(date, fromPointer) => {
                      if (fromPointer && date === day)
                        monthPreview.current?.scrollIntoView({
                          block: "nearest",
                        });
                      else if (fromPointer) scrollPreview.current = date;
                      goToDate(date);
                    }}
                  />
                  <SelectedDayAgenda
                    dateLabel={dayLabel.format(new Date(`${day}T00:00:00Z`))}
                    href={`/planner?date=${day}`}
                    entries={selectedDayEntries}
                    renderEntry={renderBlock}
                    previewRef={monthPreview}
                    emptyMessage="No other plans for this day."
                  />
                  <PlanSummary
                    title="The month so far"
                    reviewLabel="this month"
                    entries={periodEntries}
                    labelFor={labelFor}
                    groupByDay
                  />
                </div>
              ) : canRead ? (
                <div className={styles.grid}>
                  <div className={styles.sidebar}>
                    {view === "today" && (
                      <aside
                        className={styles.now}
                        data-happening={happeningNow}
                      >
                        {next ? (
                          <>
                            <h2>
                              {happeningNow
                                ? "Happening now"
                                : day === today
                                  ? "Up next"
                                  : "Next up"}
                              {next.booking.time && (
                                <span>
                                  {formatTimeRange(
                                    next.booking.time,
                                    next.booking.minutes,
                                  )}
                                </span>
                              )}
                            </h2>
                            <strong>{labelFor(next)}</strong>
                            <p className={styles.muted}>
                              {minutesLabel(next.booking.minutes)} planned
                              {conflictsFor(next).length > 0 &&
                                ` · Overlaps ${conflictsFor(next).join(", ")}`}
                            </p>
                            {happeningNow && (
                              <div
                                className={styles.elapsedTrack}
                                role="progressbar"
                                aria-label="Time elapsed in this block"
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={elapsedPercent}
                              >
                                <span style={{ width: `${elapsedPercent}%` }} />
                              </div>
                            )}
                            <div className={styles.blockActions}>
                              {canCompletePlan(next.booking, zone, now) && (
                                <Button
                                  disabled={busy}
                                  onClick={() =>
                                    next.kind === "session"
                                      ? setEffortEditor({
                                          kind: "actual",
                                          block: next,
                                          title: labelFor(next),
                                        })
                                      : void recordStatus(next, "done")
                                  }
                                >
                                  {next.kind === "session"
                                    ? "Complete session"
                                    : "Mark done"}
                                </Button>
                              )}
                              <Button
                                variant="outline"
                                disabled={busy}
                                onClick={() => editBlock(next)}
                              >
                                Edit
                              </Button>
                            </div>
                          </>
                        ) : (
                          <>
                            <h2>{day === today ? "Right now" : "Your day"}</h2>
                            <strong>Time is yours</strong>
                            <p className={styles.muted}>
                              No upcoming timed blocks.
                            </p>
                          </>
                        )}
                      </aside>
                    )}
                    {view === "today" && (
                      <RoutineStreakPanel
                        routines={routineState?.routines ?? []}
                        streaks={routineStreaks}
                        today={today ?? day}
                      />
                    )}
                    {view === "today" && (day === today || isYesterday) && (
                      <section className={styles.panel}>
                        <span className={styles.overline}>
                          When you are ready
                        </span>
                        <h2>
                          {isYesterday
                            ? "Review yesterday. Shape today."
                            : "Close today. Shape tomorrow."}
                        </h2>
                        <p>
                          Review what happened, carry what matters, and add to
                          {isYesterday ? "today" : "tomorrow"} around your usual
                          routines.
                        </p>
                        <Button
                          type="button"
                          className={styles.reviewPlanButton}
                          onClick={() => setEveningOpen(true)}
                        >
                          {isYesterday
                            ? "Review yesterday & plan today"
                            : "Review & plan tomorrow"}
                        </Button>
                      </section>
                    )}
                    {view === "today" && (
                      <PlanSummary
                        title="The day so far"
                        reviewLabel={day === today ? "today" : "this day"}
                        entries={blocks}
                        labelFor={labelFor}
                      />
                    )}
                  </div>
                  <div className={styles.agenda}>
                    <section>
                      <div className={styles.sectionHead}>
                        <h2>Your day</h2>
                        <Button
                          variant="outline"
                          disabled={busy}
                          onClick={() => setEditor("add")}
                        >
                          <Plus size={15} />
                          {day === today ? "Add to today" : "Add to day"}
                        </Button>
                      </div>
                      <DayCalendar
                        focusKey={day === today ? day : undefined}
                        focusTime={day === today ? currentTime : undefined}
                        focusItemId={day === today ? next?.id : undefined}
                        items={blocks
                          .filter(
                            (
                              block,
                            ): block is AgendaEntry & {
                              booking: AgendaEntry["booking"] & {
                                time: string;
                              };
                            } => !!block.booking.time,
                          )
                          .map((block) => ({
                            id: block.id,
                            start: block.booking.time,
                            duration: block.booking.minutes,
                            render: (placement: CalendarPlacement) =>
                              renderBlock(block, placement),
                            renderMobile: () =>
                              renderBlock(block, undefined, true),
                          }))}
                        empty={
                          <p className={styles.empty}>
                            No timed blocks on this day.
                          </p>
                        }
                      />
                    </section>
                    {view === "today" && (
                      <section>
                        <div className={styles.sectionHead}>
                          <div>
                            <h2>
                              {day === today ? "Anytime today" : "Anytime"}
                            </h2>
                            <p>Tasks without a set time.</p>
                          </div>
                        </div>
                        {blocks.some((block) => !block.booking.time) ? (
                          <ul>
                            {blocks
                              .filter((block) => !block.booking.time)
                              .map((block) => renderBlock(block))}
                          </ul>
                        ) : (
                          <p className={styles.empty}>
                            No items without a set time.
                          </p>
                        )}
                      </section>
                    )}
                  </div>
                </div>
              ) : (
                !error && <NotebookStatus embedded />
              )}
              {canRead && !tasksLoading && params.has("task") && !prefill && (
                <p className={styles.muted}>
                  This task is unavailable for scheduling.
                </p>
              )}
            </>
          )
        )}
        <NotebookFooter
          bleed
          alignEnd={view === "progress"}
          status={
            busy ? (
              <>
                <LoaderCircle size={13} className={feedbackStyles.spin} />
                Saving…
              </>
            ) : notice ? (
              <>
                <Check size={14} />
                {notice}
              </>
            ) : null
          }
          note="Every small step counts."
        />
      </section>
      {day && zone && editor === "progress" && (
        <ProgressItemForm
          busy={busy}
          paused={privatePaused}
          save={save}
          close={closeEditor}
        />
      )}
      {day && zone && ((editor && editor !== "progress") || prefill) && (
        <BookingForm
          key={
            prefill
              ? selectedTask?.id
              : editor &&
                  editor !== "add" &&
                  editor !== "progress" &&
                  "id" in editor
                ? editor.id
                : (plannedSession?.id ?? "new")
          }
          day={day}
          dateRange={bookingDateRange}
          linkedTask={plannedSession ?? (prefill ? selectedTask : undefined)}
          defaultMinutes={
            plannedSession ? suggestedMinutes(plannedSession) : undefined
          }
          block={
            editor &&
            editor !== "add" &&
            editor !== "progress" &&
            "booking" in editor
              ? editor
              : undefined
          }
          tasks={tasks}
          progressItems={progressItems}
          initialKind={
            view === "routines"
              ? "routine"
              : view === "progress"
                ? "progress"
                : "one-off"
          }
          busy={busy}
          paused={privatePaused}
          save={save}
          close={closeEditor}
        />
      )}
      {eveningOpen && today && plan && (
        <EveningFlow
          today={day}
          now={now}
          todayEntries={entries.filter((entry) => entry.booking.date === day)}
          todayRead={plan.data}
          tasks={tasks}
          loadTomorrow={loadTomorrow}
          save={save}
          close={() => setEveningOpen(false)}
          busy={busy}
          paused={privatePaused}
        />
      )}
      {effortEditor && (
        <EffortForm
          edit={effortEditor}
          paused={privatePaused}
          busy={busy}
          save={save}
          close={() => setEffortEditor(null)}
        />
      )}
      {today && routineEditor && (
        <RoutineForm
          {...routineEditor}
          today={today}
          busy={busy}
          paused={privatePaused}
          save={save}
          close={() => setRoutineEditor(null)}
          deleteRoutine={(routine) => {
            setRoutineEditor(null);
            const rule = routine.rules.at(-1);
            if (rule)
              setRoutineDeleteTarget({
                routineId: routine.id,
                version: rule.version,
                title: rule.schedule.title,
              });
          }}
        />
      )}
      {deleteTarget && (
        <DeleteForm
          key={deleteTarget.id}
          entry={deleteTarget}
          title={labelFor(deleteTarget)}
          allowWhole={
            deleteTarget.kind !== "routine" &&
            !!deleteTask &&
            !deleteTask.show_in_tasks &&
            !deleteTask.deleted_at
          }
          fromLittleList={!!deleteTask?.show_in_tasks}
          routineVersion={
            deleteTarget.kind === "routine"
              ? routineState?.routines
                  .find((item) => item.id === deleteTarget.routineId)
                  ?.rules.at(-1)?.version
              : undefined
          }
          busy={busy}
          paused={privatePaused}
          save={save}
          close={() => setDeleteTarget(null)}
        />
      )}
      {routineDeleteTarget && (
        <DeleteForm
          key={routineDeleteTarget.routineId}
          routineTarget={routineDeleteTarget}
          title={routineDeleteTarget.title}
          allowWhole={false}
          fromLittleList={false}
          busy={busy}
          paused={privatePaused}
          save={save}
          close={() => setRoutineDeleteTarget(null)}
        />
      )}
    </main>
  );
}
