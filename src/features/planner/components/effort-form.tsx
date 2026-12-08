"use client";

import { useRef, useState, type FormEvent } from "react";
import fields from "@/components/ui/fields.module.css";
import { DatePicker } from "@/components/ui/date-picker";
import {
  planCommandSchema,
  type Block,
  type LinkedTask,
  type PlanCommand,
} from "../domain/plan";
import { PlannerDialog } from "./planner-dialog";
import styles from "./planner.module.css";

export function EstimatedEffortFields({
  minutes,
}: {
  minutes?: number | null;
}) {
  return (
    <fieldset className={styles.scope}>
      <legend>Total time needed</legend>
      <div className={styles.effortFields}>
        <label className={styles.label}>
          Hours
          <input
            className={fields.field}
            name="effort_hours"
            type="number"
            min={0}
            max={1000}
            defaultValue={minutes ? Math.floor(minutes / 60) : undefined}
          />
        </label>
        <label className={styles.label}>
          Minutes
          <input
            className={fields.field}
            name="effort_minutes"
            type="number"
            min={0}
            max={59}
            defaultValue={minutes ? minutes % 60 : undefined}
          />
        </label>
      </div>
    </fieldset>
  );
}

export function readEstimatedEffort(values: FormData) {
  return (
    Number(values.get("effort_hours")) * 60 +
      Number(values.get("effort_minutes")) || null
  );
}

export type EffortEdit =
  | { kind: "estimate"; task: LinkedTask }
  | { kind: "log"; task: LinkedTask; date: string; minutes: number }
  | { kind: "actual"; block: Block; title: string };

export function EffortForm({
  edit,
  busy,
  paused = false,
  save,
  close,
}: {
  edit: EffortEdit;
  busy: boolean;
  paused?: boolean;
  save(command: PlanCommand): Promise<void>;
  close(): void;
}) {
  const [error, setError] = useState("");
  const [workedDate, setWorkedDate] = useState(
    edit.kind === "log" ? edit.date : "",
  );
  const logId = useRef<string>(null);
  const title =
    edit.kind === "estimate"
      ? "Edit total time"
      : edit.kind === "log"
        ? "Log time"
        : edit.block.status === "done"
          ? "Edit recorded time"
          : "Complete session";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const minutes = Number(values.get("actual"));
    let command: PlanCommand;
    if (edit.kind === "estimate") {
      command = {
        action: "estimate",
        taskId: edit.task.id,
        previous: edit.task.estimated_minutes,
        minutes: readEstimatedEffort(values),
      };
    } else if (edit.kind === "log") {
      logId.current ??= crypto.randomUUID();
      command = {
        action: "log-session",
        id: logId.current,
        taskId: edit.task.id,
        date: String(values.get("date")),
        minutes,
      };
    } else {
      command = {
        action: "status",
        id: edit.block.id,
        version: edit.block.updated_at,
        status: "done",
        actualMinutes: minutes,
      };
    }
    try {
      const result = planCommandSchema.safeParse(command);
      if (!result.success)
        throw new Error(
          edit.kind === "estimate"
            ? "Enter up to 1,000 hours of total time."
            : "Check the date and enter between 1 and 1,440 minutes.",
        );
      await save(result.data);
      close();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn’t save your progress.",
      );
    }
  }

  return (
    <PlannerDialog
      title={title}
      submitLabel={
        edit.kind === "log"
          ? "Log session"
          : edit.kind === "actual" && edit.block.status === "open"
            ? title
            : "Save"
      }
      error={error}
      busy={busy}
      paused={paused}
      close={close}
      submit={submit}
    >
      <p className={styles.linkedTitle}>
        {edit.kind === "actual" ? edit.title : edit.task.title}
      </p>
      {edit.kind === "estimate" ? (
        <>
          <EstimatedEffortFields minutes={edit.task.estimated_minutes} />
          <p className={styles.muted}>
            Clear both fields to remove the total time. Recorded sessions stay
            in your history.
          </p>
        </>
      ) : (
        <>
          {edit.kind === "log" && (
            <div className={styles.label}>
              <label id="effort-date-label" htmlFor="effort-date">
                Date worked
              </label>
              <DatePicker
                id="effort-date"
                labelId="effort-date-label"
                calendarLabel="Choose date worked"
                value={workedDate}
                onChange={setWorkedDate}
                max={edit.date}
                disabled={busy}
              />
              <input type="hidden" name="date" value={workedDate} />
            </div>
          )}
          <label className={styles.label}>
            Actual minutes
            <input
              className={fields.field}
              name="actual"
              type="number"
              min={1}
              max={1440}
              defaultValue={
                edit.kind === "log"
                  ? edit.minutes
                  : (edit.block.actual_minutes ?? edit.block.booking.minutes)
              }
              required
            />
          </label>
        </>
      )}
    </PlannerDialog>
  );
}
