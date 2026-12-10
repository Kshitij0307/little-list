"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { TimePicker } from "@/components/ui/time-picker";
import fields from "@/components/ui/fields.module.css";
import type { Task } from "@/features/tasks/domain/task";
import { homeDate, offsetDate } from "../domain/calendar";
import {
  planCommandSchema,
  type Block,
  type PlanCommand,
  type PlanRead,
} from "../domain/plan";
import {
  occurrencesForDates,
  tracksRoutineStreak,
  type Occurrence,
  type RoutineStatus,
} from "../domain/routines";
import { minutesBetween, timeAfterMinutes } from "../domain/time-range";
import { canCompletePlan, futurePlanMessage } from "../domain/completion";
import { carryIds } from "../domain/carry";
import { PlannerDialog } from "./planner-dialog";
import styles from "./planner.module.css";

type Entry = Block | Occurrence;
const dateLabel = new Intl.DateTimeFormat("en", {
  dateStyle: "full",
  timeZone: "UTC",
});

function label(entry: Entry, read?: PlanRead) {
  return (
    read?.linked.find((task) => task.id === entry.task_id)?.title ??
    entry.title ??
    "Task unavailable"
  );
}

function timeLabel(time: string | null) {
  if (!time) return "Anytime";
  const [hour, minute] = time.split(":").map(Number);
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2000, 0, 1, hour, minute)));
}

function readTomorrow(read: PlanRead, date: string): Entry[] {
  return [
    ...read.blocks.filter((entry) => entry.booking.date === date),
    ...occurrencesForDates(read.routineState, [date]),
  ].sort((a, b) =>
    (a.booking.time ?? "99:99").localeCompare(b.booking.time ?? "99:99"),
  );
}

function TomorrowRow({
  entry,
  read,
  busy,
  save,
  trackedRoutine,
  cancelExcuse,
  onEditingChange,
}: {
  entry: Entry;
  read: PlanRead;
  busy: boolean;
  save(command: PlanCommand): Promise<void>;
  trackedRoutine: boolean;
  cancelExcuse(entry: Occurrence): void;
  onEditingChange(editing: boolean): void;
}) {
  const [editing, setEditing] = useState(false);
  const [start, setStart] = useState(entry.booking.time ?? "");
  const [end, setEnd] = useState(
    entry.booking.time
      ? timeAfterMinutes(entry.booking.time, entry.booking.minutes)
      : "09:30",
  );
  const [error, setError] = useState("");
  const [draftTime, setDraftTime] = useState<string | null | undefined>(
    undefined,
  );
  const [draftStatus, setDraftStatus] = useState<RoutineStatus | null>(null);
  const [reopenVersion, setReopenVersion] = useState<string | null>(null);
  const [savedTiming, setSavedTiming] = useState({ start, end });
  const duration = start ? minutesBetween(start, end) : entry.booking.minutes;
  const pendingStatus = draftStatus === entry.status ? null : draftStatus;
  const effectiveStatus = pendingStatus ?? entry.status;

  async function reopen() {
    const changeId = crypto.randomUUID();
    const command: PlanCommand =
      entry.kind === "routine"
        ? {
            action: "routine-status",
            routineId: entry.routineId,
            originalDate: entry.originalDate,
            version: entry.version,
            changeId,
            status: "open",
          }
        : {
            action: "status",
            id: entry.id,
            version: entry.updated_at,
            status: "open",
          };
    try {
      await save(command);
      setDraftStatus("open");
      setReopenVersion(changeId);
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn’t reopen this plan.",
      );
    }
  }

  async function submit() {
    const command: PlanCommand =
      entry.kind === "routine"
        ? {
            action: "routine-move",
            routineId: entry.routineId,
            originalDate: entry.originalDate,
            version:
              entry.status === "open"
                ? entry.version
                : (reopenVersion ?? entry.version),
            changeId: crypto.randomUUID(),
            booking: {
              date: entry.booking.date,
              time: start,
              minutes: duration,
            },
          }
        : {
            action: "edit",
            id: entry.id,
            version: entry.updated_at,
            booking: {
              date: entry.booking.date,
              time: start || null,
              minutes: duration,
            },
            fixed: entry.fixed,
          };
    const parsed = planCommandSchema.safeParse(command);
    if (!parsed.success) {
      setError(
        start && duration <= 0
          ? "End time must be after start time."
          : (parsed.error.issues[0]?.message ?? "Check the time."),
      );
      return;
    }
    try {
      await save(parsed.data);
      setDraftTime(start || null);
      setError("");
      setEditing(false);
      setSavedTiming({ start, end });
      onEditingChange(false);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Couldn’t save time.",
      );
    }
  }

  async function excuse() {
    if (entry.kind !== "routine") return;
    try {
      await save({
        action: "routine-status",
        routineId: entry.routineId,
        originalDate: entry.originalDate,
        version: entry.version,
        changeId: crypto.randomUUID(),
        status: "excused",
      });
      setDraftStatus("excused");
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn’t excuse this occurrence.",
      );
    }
  }

  return (
    <div className={styles.eveningItem}>
      <div className={styles.eveningItemHeader}>
        <div className={styles.eveningItemText}>
          <strong>{label(entry, read)}</strong>
          <span>
            {entry.kind === "routine" ? "Routine" : "Plan"} ·{" "}
            {timeLabel(
              draftTime === undefined ? entry.booking.time : draftTime,
            )}
            {effectiveStatus === "excused"
              ? " · Excused · streak kept"
              : effectiveStatus !== "open"
                ? ` · ${effectiveStatus === "done" ? "Done" : "Skipped"}`
                : ""}
          </span>
        </div>
        <div className={styles.eveningActions}>
          {trackedRoutine && effectiveStatus === "open" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void excuse()}
            >
              Excuse this time
            </Button>
          )}
          {trackedRoutine && pendingStatus === "excused" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (entry.kind === "routine") cancelExcuse(entry);
                setDraftStatus(null);
              }}
            >
              Undo choice
            </Button>
          )}
          {effectiveStatus === "open" ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (editing) {
                  setStart(savedTiming.start);
                  setEnd(savedTiming.end);
                }
                setEditing(!editing);
                onEditingChange(!editing);
              }}
            >
              {editing ? "Cancel" : "Change time"}
            </Button>
          ) : entry.kind === "routine" &&
            (effectiveStatus !== "excused" || pendingStatus === null) ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void reopen()}
            >
              Reopen
            </Button>
          ) : null}
        </div>
      </div>
      {editing && (
        <div className={styles.eveningTiming}>
          <div>
            <span>Start time</span>
            <TimePicker
              id={`evening-start-${entry.id}`}
              value={start}
              optional={entry.kind !== "routine"}
              disabled={busy}
              onChange={(value) => {
                setStart(value);
                if (value && !start) setEnd(timeAfterMinutes(value, duration));
              }}
            />
          </div>
          {start && (
            <div>
              <span>End time</span>
              <TimePicker
                id={`evening-end-${entry.id}`}
                label="End time"
                value={end}
                disabled={busy}
                onChange={setEnd}
              />
            </div>
          )}
          {error && (
            <p role="alert" className={fields["form-error"]}>
              {error}
            </p>
          )}
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void submit()}
          >
            Save time
          </Button>
        </div>
      )}
    </div>
  );
}

export function EveningFlow({
  today,
  now = new Date(),
  todayEntries,
  todayRead,
  tasks,
  loadTomorrow,
  save,
  close,
  busy,
  paused,
}: {
  today: string;
  now?: Date;
  todayEntries: Entry[];
  todayRead: PlanRead;
  tasks: Task[];
  loadTomorrow(date: string): Promise<PlanRead>;
  save(command: PlanCommand): Promise<void>;
  close(): void;
  busy: boolean;
  paused: boolean;
}) {
  const [reviewDate] = useState(today);
  const tomorrow = offsetDate(reviewDate, 1);
  const actualToday = homeDate(todayRead.zone ?? "UTC", now);
  function relativeLabel(date: string) {
    if (date === actualToday) return "today";
    if (date === offsetDate(actualToday, -1)) return "yesterday";
    if (date === offsetDate(actualToday, 1)) return "tomorrow";
    return new Intl.DateTimeFormat("en", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${date}T00:00:00Z`));
  }
  const reviewLabel = relativeLabel(reviewDate);
  const nextLabel = relativeLabel(tomorrow);
  const [step, setStep] = useState<"review" | "plan">("review");
  const discardHeadingId = useId();
  const [read, setRead] = useState<PlanRead>();
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const [saveAttempted, setSaveAttempted] = useState(false);
  const [kind, setKind] = useState<"one-off" | "link" | "progress">("one-off");
  const [title, setTitle] = useState("");
  const [taskId, setTaskId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("09:30");
  const addIds = useRef<{ block: string; task: string } | null>(null);
  const [decisions, setDecisions] = useState<
    Record<string, "done" | "skipped" | "carry" | "excused">
  >({});
  const [confirmClose, setConfirmClose] = useState(false);
  const [tomorrowDraft, setTomorrowDraft] = useState<PlanCommand[]>([]);
  const [pendingTimeEdits, setPendingTimeEdits] = useState(new Set<string>());
  const [carryTargets, setCarryTargets] = useState<
    Record<string, Awaited<ReturnType<typeof carryIds>>>
  >({});
  const decisionEntries = useRef(new Map<string, Entry>());
  const entryIds = todayEntries
    .filter((entry) => entry.kind !== "routine")
    .map((entry) => entry.id)
    .join(",");

  function decide(
    entry: Entry,
    choice: "done" | "skipped" | "carry" | "excused",
  ) {
    decisionEntries.current.set(entry.id, entry);
    setDecisions((current) => ({ ...current, [entry.id]: choice }));
  }

  useEffect(() => {
    let active = true;
    void Promise.all([
      loadTomorrow(tomorrow),
      Promise.all(
        entryIds
          ? entryIds
              .split(",")
              .map(async (id) => [id, await carryIds(id, tomorrow)] as const)
          : [],
      ),
    ])
      .then(([data, targets]) => {
        if (active) {
          setRead(data);
          setCarryTargets(Object.fromEntries(targets));
        }
      })
      .catch((failure: unknown) => {
        if (active)
          setError(
            failure instanceof Error
              ? failure.message
              : "Couldn’t load tomorrow.",
          );
      });
    return () => {
      active = false;
    };
  }, [loadTomorrow, tomorrow, entryIds]);

  const tomorrowEntries = read ? readTomorrow(read, tomorrow) : [];
  const unresolved = todayEntries.filter((entry) => entry.status === "open");
  const done = todayEntries.filter((entry) => entry.status === "done");
  const skipped = todayEntries.filter((entry) => entry.status === "skipped");
  const excused = todayEntries.filter((entry) => entry.status === "excused");
  const doneCount =
    done.length +
    Object.values(decisions).filter((choice) => choice === "done").length;
  const skippedCount =
    skipped.length +
    Object.values(decisions).filter(
      (choice) => choice === "skipped" || choice === "carry",
    ).length;
  const excusedCount =
    excused.length +
    Object.values(decisions).filter((choice) => choice === "excused").length;
  const openCount = unresolved.filter((entry) => !decisions[entry.id]).length;
  const allDone =
    todayEntries.length > 0 && done.length === todayEntries.length;
  const reviewComplete =
    todayEntries.length > 0 &&
    todayEntries.every(
      (entry) => entry.status !== "open" || Boolean(decisions[entry.id]),
    );
  const available = tasks.filter(
    (task) =>
      task.show_in_tasks &&
      !task.parent_id &&
      !task.deleted_at &&
      task.status !== "done",
  );
  const progressItems = todayRead.effort.filter(
    (task) => !task.deleted_at && task.status !== "done",
  );

  async function persist(command: PlanCommand) {
    setSaveAttempted(true);
    await save(command);
  }

  async function status(entry: Entry, next: RoutineStatus) {
    if (entry.kind === "routine") {
      await persist({
        action: "routine-status",
        routineId: entry.routineId,
        originalDate: entry.originalDate,
        version: entry.version,
        changeId: crypto.randomUUID(),
        status: next,
      });
      return;
    }
    if (next === "excused")
      throw new Error("Only tracked routines can be excused.");
    await persist({
      action: "status",
      id: entry.id,
      version: entry.updated_at,
      status: next,
      ...(entry.kind === "session" && next === "done"
        ? { actualMinutes: entry.booking.minutes }
        : {}),
    });
  }

  async function carry(entry: Block) {
    const targets =
      carryTargets[entry.id] ?? (await carryIds(entry.id, tomorrow));
    const id = targets.block;
    if (read?.blocks.some((block) => block.id === id)) return;
    const original = todayRead.linked.find((task) => task.id === entry.task_id);
    const booking = { ...entry.booking, date: tomorrow };
    const command: PlanCommand =
      original &&
      (original.show_in_tasks ||
        original.estimated_minutes ||
        entry.kind === "session")
        ? {
            action: "link",
            id,
            taskId: original.id,
            bookingKind: entry.kind === "session" ? "session" : "one-off",
            booking,
            fixed: entry.fixed,
          }
        : {
            action: "one-off",
            id,
            task: {
              id: targets.task,
              title: label(entry, todayRead),
            },
            booking,
            fixed: entry.fixed,
          };
    await persist(command);
  }

  async function applyReview() {
    setWorking(true);
    setError("");
    try {
      if (pendingTimeEdits.size)
        throw new Error(
          "Save or cancel your open time edits before finishing.",
        );
      if (title.trim() || taskId || start)
        throw new Error(
          "Add your new plan before finishing, or clear its fields.",
        );
      const selected = Object.keys(decisions).map((id) => {
        const original = decisionEntries.current.get(id);
        const current = todayEntries.find((entry) => entry.id === id);
        const version = (entry: Entry) =>
          entry.kind === "routine" ? entry.version : entry.updated_at;
        if (!original || !current || version(original) !== version(current))
          throw new Error(
            "A plan changed while you were reviewing. Close this review and check the updated day before trying again.",
          );
        return original;
      });
      for (const entry of selected) {
        const choice = decisions[entry.id];
        if (!choice) continue;
        if (choice === "carry" && entry.kind !== "routine") await carry(entry);
        await status(entry, choice === "carry" ? "skipped" : choice);
        setDecisions((current) => {
          const next = { ...current };
          delete next[entry.id];
          return next;
        });
      }
      for (const command of tomorrowDraft) {
        await persist(command);
        setTomorrowDraft((current) =>
          current.filter((item) => item !== command),
        );
      }
      await persist({ action: "routine-close-day", date: reviewDate });
      close();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn’t save your review.",
      );
      // Refresh revisions after a partial save, retaining the remaining drafts.
      try {
        setRead(await loadTomorrow(tomorrow));
      } catch {
        /* Keep the original save error and pending choices. */
      }
    } finally {
      setWorking(false);
    }
  }

  function requestClose() {
    if (
      Object.keys(decisions).length ||
      tomorrowDraft.length ||
      pendingTimeEdits.size ||
      title ||
      taskId ||
      start ||
      kind !== "one-off"
    )
      setConfirmClose(true);
    else close();
  }

  async function queueTomorrow(command: PlanCommand) {
    setTomorrowDraft((current) => [
      ...current.filter((item) =>
        command.action === "edit" && item.action === "edit"
          ? item.id !== command.id
          : command.action === "routine-move" && item.action === "routine-move"
            ? item.routineId !== command.routineId ||
              item.originalDate !== command.originalDate
            : command.action === "routine-status" &&
                item.action === "routine-status"
              ? item.routineId !== command.routineId ||
                item.originalDate !== command.originalDate
              : true,
      ),
      command,
    ]);
  }

  function cancelTomorrowExcuse(entry: Occurrence) {
    setTomorrowDraft((current) =>
      current.filter(
        (command) =>
          command.action !== "routine-status" ||
          command.routineId !== entry.routineId ||
          command.originalDate !== entry.originalDate,
      ),
    );
  }

  async function add() {
    const booking = {
      date: tomorrow,
      time: start || null,
      minutes: start ? minutesBetween(start, end) : 30,
    };
    addIds.current ??= {
      block: crypto.randomUUID(),
      task: crypto.randomUUID(),
    };
    if (
      kind !== "one-off" &&
      !(kind === "link" ? available : progressItems).some(
        (task) => task.id === taskId,
      )
    ) {
      setError("Choose a task.");
      return;
    }
    const command =
      kind !== "one-off"
        ? {
            action: "link",
            id: addIds.current.block,
            taskId,
            bookingKind: kind === "progress" ? "session" : "one-off",
            booking,
            fixed: false,
          }
        : {
            action: "one-off",
            id: addIds.current.block,
            task: { id: addIds.current.task, title: title.trim() },
            booking,
            fixed: false,
          };
    const parsed = planCommandSchema.safeParse(command);
    if (!parsed.success) {
      setError(
        start && booking.minutes <= 0
          ? "End time must be after start time."
          : (parsed.error.issues[0]?.message ?? "Check the plan details."),
      );
      return;
    }
    try {
      await queueTomorrow(parsed.data);
      addIds.current = null;
      setTitle("");
      setTaskId("");
      setStart("");
      setError("");
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Couldn’t add this plan.",
      );
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmClose) return;
    if (step === "review") setStep("plan");
    else void applyReview();
  }

  return (
    <PlannerDialog
      title={step === "review" ? `Review ${reviewLabel}` : `Plan ${nextLabel}`}
      submitLabel={step === "review" ? `Continue to ${nextLabel}` : "Close day"}
      cancelLabel="Close"
      hasChanges={
        Object.keys(decisions).length > 0 ||
        tomorrowDraft.length > 0 ||
        pendingTimeEdits.size > 0
      }
      error={error}
      busy={busy || working}
      paused={paused}
      close={confirmClose ? () => setConfirmClose(false) : requestClose}
      submit={submit}
      hideCloseButton={confirmClose}
      footer={
        confirmClose ? (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={busy || working}
              onClick={() => setConfirmClose(false)}
            >
              Continue editing
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={busy || working}
              onClick={close}
            >
              Discard changes
            </Button>
          </>
        ) : undefined
      }
    >
      <div className={styles.eveningFlow}>
        <p className={styles.dayContext}>
          {dateLabel.format(
            new Date(`${step === "review" ? reviewDate : tomorrow}T00:00:00Z`),
          )}
        </p>
        {!confirmClose && step === "plan" && (
          <p className={styles.muted}>
            Close {reviewLabel} to update its routine streaks. Any tracked
            routine left open will count as missed. Your plan is for {nextLabel}
            .
          </p>
        )}
        {confirmClose ? (
          <div
            className={styles.eveningItem}
            role="group"
            aria-labelledby={discardHeadingId}
          >
            <h3 id={discardHeadingId}>Discard review changes?</h3>
            <p>
              {saveAttempted
                ? "Some changes may already be saved. Closing discards only the remaining draft changes."
                : "Your choices in this review haven’t been saved."}
            </p>
          </div>
        ) : step === "review" ? (
          <>
            <p className={styles.muted}>
              {doneCount} done · {openCount} open · {skippedCount} skipped
              {excusedCount > 0 && <> · {excusedCount} excused · streak kept</>}
            </p>
            {allDone ? (
              <>
                <h3>All done</h3>
                <p>Everything planned for {reviewLabel} is complete.</p>
              </>
            ) : todayEntries.length === 0 ? (
              <>
                <h3>Nothing to review</h3>
                <p>No plans were scheduled for {reviewLabel}.</p>
              </>
            ) : (
              <>
                <h3>
                  {reviewComplete
                    ? Object.keys(decisions).length > 0
                      ? "Ready to finish"
                      : "Review complete"
                    : "Still to decide"}
                </h3>
                {reviewComplete && Object.keys(decisions).length === 0 && (
                  <p>Every plan for {reviewLabel} has been accounted for.</p>
                )}
                {unresolved
                  .filter(
                    (entry) => entry.status === "open" || decisions[entry.id],
                  )
                  .map((entry) => (
                    <div className={styles.eveningItem} key={entry.id}>
                      <div className={styles.eveningItemHeader}>
                        <div className={styles.eveningItemText}>
                          <strong>{label(entry, todayRead)}</strong>
                          <span>
                            {decisions[entry.id] === "carry"
                              ? `Carrying to ${nextLabel}`
                              : decisions[entry.id] === "done"
                                ? `Done for ${reviewLabel}`
                                : decisions[entry.id] === "excused" ||
                                    entry.status === "excused"
                                  ? "Excused · streak kept"
                                  : decisions[entry.id] === "skipped" ||
                                      entry.status === "skipped"
                                    ? "Skipped"
                                    : "Open"}
                            {entry.kind === "routine"
                              ? " · repeats on its usual days"
                              : ""}
                          </span>
                        </div>
                      </div>
                      <div className={styles.eveningActions}>
                        {!decisions[entry.id] && entry.status === "open" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={
                              busy ||
                              working ||
                              !canCompletePlan(
                                entry.booking,
                                todayRead.zone ?? "UTC",
                                now,
                              )
                            }
                            title={
                              !canCompletePlan(
                                entry.booking,
                                todayRead.zone ?? "UTC",
                                now,
                              )
                                ? futurePlanMessage
                                : undefined
                            }
                            onClick={() => decide(entry, "done")}
                          >
                            {entry.kind === "session"
                              ? `Done for ${reviewLabel}`
                              : "Done"}
                          </Button>
                        )}
                        {!decisions[entry.id] &&
                          entry.status === "open" &&
                          entry.kind === "routine" &&
                          tracksRoutineStreak(
                            todayRead.routineState,
                            entry,
                          ) && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={busy || working}
                              onClick={() => decide(entry, "excused")}
                            >
                              Excuse this time
                            </Button>
                          )}
                        {!decisions[entry.id] && entry.status === "open" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy || working}
                            onClick={() => decide(entry, "skipped")}
                          >
                            Skip
                          </Button>
                        )}
                        {!decisions[entry.id] &&
                          entry.status === "open" &&
                          entry.kind !== "routine" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={
                                busy ||
                                working ||
                                tomorrowEntries.some(
                                  (item) =>
                                    item.id === carryTargets[entry.id]?.block,
                                )
                              }
                              onClick={() => decide(entry, "carry")}
                            >
                              Carry to {nextLabel}
                            </Button>
                          )}
                      </div>
                    </div>
                  ))}
              </>
            )}
            {done.length > 0 && (
              <details className={styles.dayReview}>
                <summary>
                  Completed {reviewLabel} · {done.length}
                </summary>
                <ul>
                  {done.map((entry) => (
                    <li key={entry.id}>{label(entry, todayRead)}</li>
                  ))}
                </ul>
              </details>
            )}
            {skipped.length > 0 && (
              <details className={styles.dayReview}>
                <summary>
                  Skipped {reviewLabel} · {skipped.length}
                </summary>
                <ul>
                  {skipped.map((entry) => (
                    <li key={entry.id}>{label(entry, todayRead)}</li>
                  ))}
                </ul>
              </details>
            )}
            {excused.length > 0 && (
              <details className={styles.dayReview}>
                <summary>Excused · streak kept · {excused.length}</summary>
                <ul>
                  {excused.map((entry) => (
                    <li key={entry.id}>{label(entry, todayRead)}</li>
                  ))}
                </ul>
              </details>
            )}
          </>
        ) : (
          <>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setStep("review")}
            >
              ← Back to review
            </Button>
            <p className={styles.muted}>
              Your routines are already here. Adjust a time or add something
              new. Changes stay in this window until you finish.
            </p>
            <h3>
              {nextLabel === "today"
                ? "Today’s plans"
                : nextLabel === "tomorrow"
                  ? "Tomorrow’s plans"
                  : `Plans for ${nextLabel}`}
            </h3>
            {!read ? (
              <p role="status">Loading {nextLabel}’s plan…</p>
            ) : tomorrowEntries.length === 0 ? (
              <p>No plans yet for {nextLabel}.</p>
            ) : (
              tomorrowEntries.map((entry) => (
                <TomorrowRow
                  key={entry.id}
                  entry={entry}
                  read={read}
                  busy={busy || working}
                  save={queueTomorrow}
                  trackedRoutine={
                    entry.kind === "routine" &&
                    tracksRoutineStreak(read.routineState, entry)
                  }
                  cancelExcuse={cancelTomorrowExcuse}
                  onEditingChange={(editing) =>
                    setPendingTimeEdits((current) => {
                      const next = new Set(current);
                      if (editing) next.add(entry.id);
                      else next.delete(entry.id);
                      return next;
                    })
                  }
                />
              ))
            )}
            {tomorrowDraft
              .filter(
                (command) =>
                  command.action === "one-off" || command.action === "link",
              )
              .map((command) => (
                <div className={styles.eveningItem} key={command.id}>
                  <strong>
                    {command.action === "one-off"
                      ? command.task.title
                      : (tasks.find((task) => task.id === command.taskId)
                          ?.title ??
                        todayRead.effort.find(
                          (task) => task.id === command.taskId,
                        )?.title ??
                        "Task")}
                  </strong>
                  <span>
                    New · {timeLabel(command.booking.time)} · saves when you
                    finish
                  </span>
                </div>
              ))}
            <h3>Add something</h3>
            <div className={styles.label}>
              <label htmlFor="evening-kind">Type</label>
              <ChoiceMenu
                id="evening-kind"
                menuLabel="Plan type"
                value={kind}
                options={[
                  { value: "one-off", label: "One-off" },
                  { value: "link", label: "Pick from Little List" },
                  { value: "progress", label: "Progress" },
                ]}
                onChange={(value) => {
                  setKind(value as "one-off" | "link" | "progress");
                  setTaskId("");
                }}
                disabled={busy || working}
              />
            </div>
            {kind === "one-off" ? (
              <label className={styles.label}>
                Title
                <input
                  className={fields.field}
                  value={title}
                  maxLength={200}
                  onChange={(event) => setTitle(event.target.value)}
                  disabled={busy || working}
                />
              </label>
            ) : (
              <div className={styles.label}>
                <label htmlFor="evening-task">
                  {kind === "progress" ? "Progress item" : "Little List task"}
                </label>
                <ChoiceMenu
                  id="evening-task"
                  menuLabel={
                    kind === "progress" ? "Progress item" : "Little List task"
                  }
                  value={taskId}
                  options={[
                    { value: "", label: "Choose a task" },
                    ...(kind === "progress" ? progressItems : available).map(
                      (task) => ({
                        value: task.id,
                        label: task.title,
                      }),
                    ),
                  ]}
                  onChange={setTaskId}
                  disabled={busy || working}
                />
              </div>
            )}
            <div className={styles.eveningTiming}>
              <div>
                <span>Start time</span>
                <TimePicker
                  id="evening-new-start"
                  value={start}
                  optional
                  disabled={busy || working}
                  onChange={(value) => {
                    setStart(value);
                    if (value && !start) setEnd(timeAfterMinutes(value, 30));
                  }}
                />
              </div>
              {start && (
                <div>
                  <span>End time</span>
                  <TimePicker
                    id="evening-new-end"
                    label="End time"
                    value={end}
                    disabled={busy || working}
                    onChange={setEnd}
                  />
                </div>
              )}
            </div>
            <Button
              type="button"
              variant="outline"
              disabled={busy || working || !read}
              onClick={() => void add()}
            >
              Add to {nextLabel}
            </Button>
          </>
        )}
      </div>
    </PlannerDialog>
  );
}
