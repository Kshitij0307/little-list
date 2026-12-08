"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import fields from "@/components/ui/fields.module.css";
import { TimePicker } from "@/components/ui/time-picker";
import { weekday } from "../domain/calendar";
import {
  endsByMidnight,
  endsNextDay,
  minutesBetween,
  timeAfterMinutes,
} from "../domain/time-range";
import { minutesLabel } from "../domain/effort";
import { planCommandSchema, type PlanCommand } from "../domain/plan";
import {
  lastRule,
  ruleOn,
  type Occurrence,
  type Routine,
} from "../domain/routines";
import { PlannerDialog } from "./planner-dialog";
import styles from "./planner.module.css";

const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export function RoutineForm({
  routine,
  occurrence,
  today,
  busy,
  paused,
  save,
  close,
  deleteRoutine,
}: {
  routine?: Routine;
  occurrence?: Occurrence;
  today: string;
  busy: boolean;
  paused: boolean;
  save(command: PlanCommand): Promise<void>;
  close(): void;
  deleteRoutine?(routine: Routine): void;
}) {
  const [scope, setScope] = useState(occurrence ? "one" : "future");
  const [openedOn] = useState(today);
  const [fixed, setFixed] = useState(
    routine ? lastRule(routine).schedule.fixed : false,
  );
  const [error, setError] = useState("");
  const keys = useRef<{ id: string; changeId: string }>(null);
  const isOccurrence = scope === "one" && occurrence;
  const from = occurrence
    ? occurrence.originalDate > openedOn
      ? occurrence.originalDate
      : openedOn
    : openedOn;
  const latest = routine ? lastRule(routine) : undefined;
  const current = routine ? (ruleOn(routine, from) ?? latest) : undefined;
  const start = current && current.from > from ? current.from : from;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = keys.current ?? {
      id: crypto.randomUUID(),
      changeId: crypto.randomUUID(),
    };
    keys.current = values;
    const time = String(data.get("time") ?? "");
    const minutes = Number(data.get("minutes"));
    const command = isOccurrence
      ? {
          action: "routine-move",
          routineId: isOccurrence.routineId,
          originalDate: isOccurrence.originalDate,
          version: isOccurrence.version,
          changeId: values.changeId,
          booking: { date: String(data.get("date")), time, minutes },
        }
      : {
          action: "routine-save",
          id: routine?.id ?? values.id,
          version: latest?.version ?? null,
          changeId: values.changeId,
          from: String(data.get("date")),
          schedule: {
            title: String(data.get("title") ?? ""),
            time,
            minutes,
            paused: data.has("paused"),
            fixed: !data.has("flexible"),
            trackStreak: data.has("trackStreak"),
            days: data.getAll("day").map(Number),
          },
        };
    const parsed = planCommandSchema.safeParse(command);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the routine details.");
      return;
    }
    try {
      await save(parsed.data);
      close();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn’t save the routine.",
      );
    }
  }

  return (
    <PlannerDialog
      title={
        occurrence
          ? "Edit routine occurrence"
          : routine
            ? "Edit routine"
            : "New routine"
      }
      submitLabel={isOccurrence ? "Save occurrence" : "Save routine"}
      error={error}
      busy={busy}
      paused={paused}
      close={close}
      submit={submit}
    >
      {occurrence && (
        <fieldset className={styles.scope}>
          <legend>Apply changes to</legend>
          <label className={styles.check}>
            <input
              type="radio"
              name="scope"
              checked={scope === "one"}
              onChange={() => setScope("one")}
            />{" "}
            This occurrence
          </label>
          <label className={styles.check}>
            <input
              type="radio"
              name="scope"
              checked={scope === "future"}
              onChange={() => setScope("future")}
            />{" "}
            This and future
          </label>
        </fieldset>
      )}
      {occurrence && (
        <fieldset
          className={styles.routineFields}
          hidden={!isOccurrence}
          disabled={!isOccurrence}
        >
          <p className={styles.linkedTitle}>{occurrence.title}</p>
          <RoutineTiming
            date={occurrence.booking.date}
            time={occurrence.booking.time}
            minutes={occurrence.booking.minutes}
          />
        </fieldset>
      )}
      <fieldset
        className={styles.routineFields}
        hidden={Boolean(isOccurrence)}
        disabled={Boolean(isOccurrence)}
      >
        <label className={styles.label}>
          Routine name
          <input
            name="title"
            className={fields.field}
            defaultValue={current?.schedule.title}
            maxLength={200}
            required
          />
        </label>
        <fieldset className={styles.scope}>
          <legend>Repeat on</legend>
          <div className={styles.weekdayChoices}>
            {weekdays.map((label, index) => (
              <label key={label} className={styles.check}>
                <input
                  type="checkbox"
                  aria-label={label}
                  name="day"
                  value={index + 1}
                  defaultChecked={
                    current?.schedule.days.includes(index + 1) ??
                    weekday(start) === index + 1
                  }
                />
                {label.slice(0, 3)}
              </label>
            ))}
          </div>
        </fieldset>
        <RoutineTiming
          date={start}
          time={current?.schedule.time ?? "08:00"}
          minutes={current?.schedule.minutes ?? 30}
        />
        {routine && (
          <label className={styles.check}>
            <input
              name="paused"
              type="checkbox"
              defaultChecked={current?.schedule.paused}
            />
            Pause from this date
          </label>
        )}
        {!isOccurrence ? (
          <div className={styles.routineOptions}>
            <label className={styles.check}>
              <input
                name="trackStreak"
                type="checkbox"
                defaultChecked={current?.schedule.trackStreak ?? false}
              />
              Track streak
            </label>
            <label className={styles.check}>
              <input
                name="flexible"
                type="checkbox"
                checked={!fixed}
                onChange={(event) => setFixed(!event.target.checked)}
              />
              Keep this slot flexible
            </label>
          </div>
        ) : (
          <label className={styles.check}>
            <input
              name="flexible"
              type="checkbox"
              checked={!fixed}
              onChange={(event) => setFixed(!event.target.checked)}
            />
            Keep this slot flexible
          </label>
        )}
      </fieldset>
      {routine && !occurrence && deleteRoutine && (
        <Button
          type="button"
          variant="danger"
          disabled={busy}
          onClick={() => deleteRoutine(routine)}
        >
          Delete routine
        </Button>
      )}
    </PlannerDialog>
  );
}

function RoutineTiming({
  date,
  time,
  minutes,
}: {
  date: string;
  time: string;
  minutes: number;
}) {
  const [selectedTime, setSelectedTime] = useState(time);
  const [endTime, setEndTime] = useState(timeAfterMinutes(time, minutes));
  const duration = minutesBetween(selectedTime, endTime);
  const endTimeError =
    duration <= 0
      ? "End time must be later than start time."
      : !endsByMidnight(selectedTime, duration)
        ? "This routine must end by midnight on the selected day."
        : "";
  return (
    <>
      <input type="hidden" name="date" value={date} />
      <div className={styles.timeFields}>
        <div className={styles.label}>
          <span>Start time</span>
          <TimePicker
            id={`routine-time-${date}`}
            value={selectedTime}
            onChange={(nextTime) => {
              const currentDuration = minutesBetween(selectedTime, endTime);
              setEndTime(
                timeAfterMinutes(
                  nextTime,
                  currentDuration > 0 ? currentDuration : minutes,
                ),
              );
              setSelectedTime(nextTime);
            }}
          />
          <input type="hidden" name="time" value={selectedTime} />
        </div>
        <div className={styles.label}>
          <span>End time</span>
          <TimePicker
            id={`routine-end-time-${date}`}
            label="End time"
            value={endTime}
            onChange={setEndTime}
          />
          {duration > 0 && !endTimeError && (
            <span className={styles.muted}>
              {minutesLabel(duration)} block
              {endsNextDay(selectedTime, duration) &&
                " · ends at 12:00 AM next day"}
            </span>
          )}
          <input type="hidden" name="minutes" value={duration} />
          {endTimeError && (
            <span className={fields["form-error"]} role="alert">
              {endTimeError}
            </span>
          )}
        </div>
      </div>
    </>
  );
}
