"use client";

import { useRef, useState, type FormEvent } from "react";
import fields from "@/components/ui/fields.module.css";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { DatePicker } from "@/components/ui/date-picker";
import { TimePicker } from "@/components/ui/time-picker";
import { PlannerDialog } from "./planner-dialog";
import type { Task } from "@/features/tasks/domain/task";
import { weekday } from "../domain/calendar";
import {
  endsByMidnight,
  endsNextDay,
  minutesBetween,
  timeAfterMinutes,
} from "../domain/time-range";
import { minutesLabel } from "../domain/effort";
import {
  planCommandSchema,
  type Block,
  type PlanCommand,
  type LinkedTask,
  type ProgressItem,
} from "../domain/plan";
import { EstimatedEffortFields, readEstimatedEffort } from "./effort-form";
import styles from "./planner.module.css";

type Type = "one-off" | "link" | "progress" | "routine";
const dayLabel = new Intl.DateTimeFormat("en", {
  dateStyle: "full",
  timeZone: "UTC",
});
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function BookingForm({
  day,
  dateRange,
  block,
  linkedTask,
  chooseLinkedType = false,
  dialogTitle,
  progressItems,
  defaultMinutes = 30,
  tasks,
  initialKind = "one-off",
  save,
  close,
  busy,
  paused,
}: {
  day: string;
  dateRange?: { min: string; max: string; period: "week" | "month" };
  block?: Block;
  linkedTask?: LinkedTask;
  chooseLinkedType?: boolean;
  dialogTitle?: string;
  progressItems: ProgressItem[];
  defaultMinutes?: number;
  tasks: Task[];
  initialKind?: Type;
  save(command: PlanCommand): Promise<void>;
  close(): void;
  busy: boolean;
  paused: boolean;
}) {
  const [kind, setKind] = useState<Type>(
    linkedTask && !chooseLinkedType
      ? linkedTask.estimated_minutes || "recorded_minutes" in linkedTask
        ? "progress"
        : "link"
      : linkedTask
        ? "link"
        : initialKind,
  );
  const [taskId, setTaskId] = useState(linkedTask?.id ?? "");
  const [littleListType, setLittleListType] = useState<"one-off" | "progress">(
    "one-off",
  );
  const [progressSource, setProgressSource] = useState<"new" | "existing">(
    linkedTask ? "existing" : "new",
  );
  const [title, setTitle] = useState("");
  const initialDay = block?.booking.date ?? day;
  const [selectedDay, setSelectedDay] = useState(initialDay);
  const [routineDays, setRoutineDays] = useState([weekday(initialDay)]);
  const [routineDaysTouched, setRoutineDaysTouched] = useState(false);
  const [time, setTime] = useState(block?.booking.time ?? "");
  const initialMinutes = block?.booking.minutes ?? defaultMinutes;
  const [endTime, setEndTime] = useState(
    block?.booking.time
      ? timeAfterMinutes(block.booking.time, initialMinutes)
      : "09:30",
  );
  const [fixed, setFixed] = useState(
    block?.fixed ?? block?.kind === "commitment",
  );
  const blockDuration = time ? minutesBetween(time, endTime) : initialMinutes;
  const endTimeError = time
    ? blockDuration <= 0
      ? "End time must be later than start time."
      : !endsByMidnight(time, blockDuration)
        ? "This block must end by midnight on the selected day."
        : ""
    : "";
  const [error, setError] = useState("");
  const ids = useRef<{ block: string; task: string }>(null);
  const eligible = tasks.filter(
    (task) =>
      task.show_in_tasks &&
      !task.parent_id &&
      !task.deleted_at &&
      task.status !== "done",
  );
  const progressChoices = progressItems.filter(
    (task) => !task.deleted_at && task.status !== "done",
  );
  const chosen =
    linkedTask ??
    (kind === "progress"
      ? progressChoices.find((task) => task.id === taskId)
      : eligible.find((task) => task.id === taskId));
  const needsTitle =
    !block &&
    !linkedTask &&
    (kind === "one-off" ||
      kind === "routine" ||
      (kind === "progress" && progressSource === "new"));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const booking = {
      date: selectedDay,
      time: time || null,
      minutes: blockDuration,
    };
    const key = ids.current ?? {
      block: crypto.randomUUID(),
      task: crypto.randomUUID(),
    };
    ids.current = key;
    let command: unknown;
    if (block)
      command = {
        action: "edit",
        id: block.id,
        version: block.updated_at,
        booking,
        fixed,
      };
    else if (kind === "routine")
      command = {
        action: "routine-save",
        id: key.block,
        version: null,
        changeId: key.task,
        from: selectedDay,
        schedule: {
          title,
          time,
          minutes: booking.minutes,
          days: routineDays,
          paused: false,
          fixed,
          trackStreak: values.has("trackStreak"),
        },
      };
    else if (kind === "link" && littleListType === "progress" && chosen)
      command = {
        action: "one-off",
        id: key.block,
        sourceTaskId: linkedTask?.id,
        task: {
          id: key.task,
          title: chosen.title,
          estimated_minutes: readEstimatedEffort(values),
        },
        booking,
        fixed,
      };
    else if (
      kind === "one-off" ||
      (kind === "progress" && progressSource === "new")
    )
      command = {
        action: "one-off",
        id: key.block,
        task: {
          id: key.task,
          title,
          estimated_minutes:
            kind === "progress" ? readEstimatedEffort(values) : null,
        },
        booking,
        fixed,
      };
    else
      command = {
        action: "link",
        id: key.block,
        taskId,
        sourceTaskId:
          linkedTask && chooseLinkedType ? linkedTask.id : undefined,
        bookingKind:
          kind === "progress" || littleListType === "progress"
            ? "session"
            : "one-off",
        booking,
        fixed,
      };
    try {
      if (endTimeError) throw new Error(endTimeError);
      if (
        !block &&
        (kind === "link" ||
          (kind === "progress" && progressSource === "existing")) &&
        !chosen
      )
        throw new Error("Choose an active task.");
      if (
        kind === "progress" &&
        progressSource === "new" &&
        !readEstimatedEffort(values)
      )
        throw new Error("Enter the total time needed for this task.");
      if (
        kind === "link" &&
        littleListType === "progress" &&
        !readEstimatedEffort(values)
      )
        throw new Error("Enter the total time needed for this progress item.");
      const parsed = planCommandSchema.safeParse(command);
      if (!parsed.success)
        throw new Error(parsed.error.issues[0]?.message ?? "Check this block.");
      await save(parsed.data);
      close();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Couldn’t save the block.",
      );
    }
  }

  return (
    <PlannerDialog
      title={block ? "Edit block" : (dialogTitle ?? "Add to Planner")}
      submitLabel={kind === "routine" ? "Save routine" : "Save block"}
      error={error}
      busy={busy}
      paused={paused}
      close={close}
      submit={submit}
    >
      {dateRange ? (
        <div className={styles.label}>
          <label id="planner-booking-date-label" htmlFor="planner-booking-date">
            Date in this {dateRange.period}
          </label>
          <DatePicker
            id="planner-booking-date"
            labelId="planner-booking-date-label"
            calendarLabel={`Choose a date in this ${dateRange.period}`}
            value={selectedDay}
            min={dateRange.min}
            max={dateRange.max}
            onChange={(date) => {
              setSelectedDay(date);
              if (!routineDaysTouched) setRoutineDays([weekday(date)]);
            }}
            disabled={busy}
          />
        </div>
      ) : (
        <p className={styles.dayContext}>
          {dayLabel.format(new Date(`${selectedDay}T00:00:00Z`))}
        </p>
      )}
      {!block && !linkedTask && (
        <div className={styles.label}>
          <label htmlFor="planner-booking-kind">Type</label>
          <ChoiceMenu
            id="planner-booking-kind"
            value={kind}
            menuLabel="Plan type"
            disabled={busy}
            options={[
              { value: "one-off", label: "One-off" },
              { value: "link", label: "Pick from Little List" },
              { value: "progress", label: "Progress" },
              { value: "routine", label: "Routine" },
            ]}
            onChange={(value) => {
              setKind(value as Type);
              if (value === "routine" && !time) setTime("09:00");
              setTaskId("");
              setLittleListType("one-off");
              setError("");
            }}
          />
        </div>
      )}
      {needsTitle && (
        <label className={styles.label}>
          Title
          <input
            name="title"
            className={fields.field}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            required
            disabled={busy}
          />
        </label>
      )}
      {kind === "progress" && !block && !linkedTask && (
        <div
          className={styles.choiceRow}
          role="group"
          aria-label="Progress source"
        >
          <button
            type="button"
            aria-pressed={progressSource === "new"}
            disabled={busy}
            onClick={() => {
              setProgressSource("new");
              setTaskId("");
            }}
          >
            Create new
          </button>
          <button
            type="button"
            aria-pressed={progressSource === "existing"}
            disabled={busy}
            onClick={() => {
              setProgressSource("existing");
              setTaskId("");
            }}
          >
            Continue existing
          </button>
        </div>
      )}
      {!block &&
        !linkedTask &&
        (kind === "link" ||
          (kind === "progress" && progressSource === "existing")) && (
          <div className={styles.label}>
            <label htmlFor="planner-task-selection">
              {kind === "link" ? "Little List task" : "Progress item"}
            </label>
            <ChoiceMenu
              id="planner-task-selection"
              value={taskId}
              placeholder="Choose a task"
              menuLabel="Available tasks"
              disabled={busy}
              options={(kind === "link" ? eligible : progressChoices).map(
                (task) => ({
                  value: task.id,
                  label: task.title,
                  description:
                    "recorded_minutes" in task
                      ? `${task.recorded_minutes} min recorded`
                      : undefined,
                }),
              )}
              onChange={setTaskId}
            />
            {(kind === "link" ? eligible : progressChoices).length === 0 && (
              <p className={styles.muted}>No available tasks yet.</p>
            )}
          </div>
        )}
      {kind === "link" &&
        chosen &&
        !block &&
        (chooseLinkedType || !linkedTask) && (
          <>
            <div className={styles.label}>
              <label htmlFor="planner-little-list-type">Add as</label>
              <ChoiceMenu
                id="planner-little-list-type"
                value={littleListType}
                menuLabel="Add Little List task as"
                disabled={busy}
                options={[
                  { value: "one-off", label: "One-off" },
                  { value: "progress", label: "Progress" },
                ]}
                onChange={(value) =>
                  setLittleListType(value as "one-off" | "progress")
                }
              />
            </div>
            {littleListType === "progress" && <EstimatedEffortFields />}
          </>
        )}
      {linkedTask && (
        <label className={styles.label} htmlFor="planner-linked-task-title">
          Title
          <input
            id="planner-linked-task-title"
            className={fields.field}
            value={linkedTask.title}
            readOnly
          />
        </label>
      )}
      {kind === "routine" && !block && (
        <fieldset className={styles.scope}>
          <legend>Repeat on</legend>
          <div className={styles.weekdayChoices}>
            {weekdays.map((label, index) => (
              <label className={styles.check} key={label}>
                <input
                  type="checkbox"
                  name="day"
                  value={index + 1}
                  checked={routineDays.includes(index + 1)}
                  onChange={(event) => {
                    setRoutineDaysTouched(true);
                    setRoutineDays((current) =>
                      event.target.checked
                        ? [...current, index + 1]
                        : current.filter((value) => value !== index + 1),
                    );
                  }}
                  disabled={busy}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className={styles.label}>
        <span>Start time</span>
        <TimePicker
          id="planner-booking-time"
          value={time}
          onChange={(nextTime) => {
            if (nextTime) {
              const duration = time
                ? minutesBetween(time, endTime)
                : initialMinutes;
              setEndTime(
                timeAfterMinutes(
                  nextTime,
                  duration > 0 ? duration : initialMinutes,
                ),
              );
            }
            setTime(nextTime);
          }}
          optional={kind !== "routine"}
          disabled={busy}
        />
      </div>
      {time ? (
        <div className={`${styles.label} ${styles.endTimeField}`}>
          <span>End time</span>
          <TimePicker
            id="planner-booking-end-time"
            label="End time"
            value={endTime}
            onChange={setEndTime}
            disabled={busy}
          />
          {blockDuration > 0 && !endTimeError && (
            <span className={styles.muted}>
              {minutesLabel(blockDuration)} block
              {endsNextDay(time, blockDuration) &&
                " · ends at 12:00 AM next day"}
            </span>
          )}
          {endTimeError && (
            <span className={fields["form-error"]} role="alert">
              {endTimeError}
            </span>
          )}
        </div>
      ) : (
        <p className={styles.muted}>
          Anytime blocks use a {initialMinutes} min estimate.
        </p>
      )}
      <div
        className={
          kind === "routine" ? styles.routineOptions : styles.bookingOptions
        }
      >
        <label className={styles.check}>
          <input
            type="checkbox"
            aria-label="Keep this slot flexible"
            checked={!fixed}
            onChange={(event) => setFixed(!event.target.checked)}
            disabled={busy}
          />
          Keep this slot flexible
        </label>
        {kind === "routine" && !block && (
          <label className={styles.check}>
            <input name="trackStreak" type="checkbox" />
            Track streak
          </label>
        )}
      </div>
      {kind === "progress" &&
        progressSource === "new" &&
        !block &&
        !linkedTask && <EstimatedEffortFields />}
    </PlannerDialog>
  );
}
