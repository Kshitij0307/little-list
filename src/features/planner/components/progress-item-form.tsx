"use client";

import { useRef, useState, type FormEvent } from "react";
import fields from "@/components/ui/fields.module.css";
import { planCommandSchema, type PlanCommand } from "../domain/plan";
import { EstimatedEffortFields, readEstimatedEffort } from "./effort-form";
import { PlannerDialog } from "./planner-dialog";
import styles from "./planner.module.css";

export function ProgressItemForm({
  busy,
  paused,
  save,
  close,
}: {
  busy: boolean;
  paused: boolean;
  save(command: PlanCommand): Promise<void>;
  close(): void;
}) {
  const [error, setError] = useState("");
  const taskId = useRef<string>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    taskId.current ??= crypto.randomUUID();
    const command = {
      action: "progress-create",
      taskId: taskId.current,
      title: String(values.get("title") ?? ""),
      estimatedMinutes: readEstimatedEffort(values),
    };
    const parsed = planCommandSchema.safeParse(command);
    if (!parsed.success) {
      setError(
        parsed.error.issues[0]?.message ??
          "Add a name and the total time you need.",
      );
      return;
    }
    try {
      await save(parsed.data);
      close();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn’t add to progress.",
      );
    }
  }

  return (
    <PlannerDialog
      title="Add to progress"
      submitLabel="Add item"
      error={error}
      busy={busy}
      paused={paused}
      close={close}
      submit={submit}
    >
      <label className={styles.label} htmlFor="progress-item-title">
        Name
        <input
          id="progress-item-title"
          className={fields.field}
          name="title"
          maxLength={200}
          required
          autoFocus
        />
      </label>
      <EstimatedEffortFields />
      <p className={styles.muted}>
        Log time or plan blocks whenever you have room for it.
      </p>
    </PlannerDialog>
  );
}
