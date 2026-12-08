"use client";

import { useRef, useState, type FormEvent } from "react";
import type { Block, PlanCommand } from "../domain/plan";
import type { Occurrence } from "../domain/routines";
import { PlannerDialog } from "./planner-dialog";
import styles from "./planner.module.css";

type DeleteEntry = Block | Occurrence;
type RoutineTarget = { routineId: string; version: string };

export function DeleteForm({
  entry,
  routineTarget,
  title,
  allowWhole,
  fromLittleList,
  routineVersion,
  busy,
  paused,
  save,
  close,
}: {
  entry?: DeleteEntry;
  routineTarget?: RoutineTarget;
  title: string;
  allowWhole: boolean;
  fromLittleList: boolean;
  routineVersion?: string;
  busy: boolean;
  paused: boolean;
  save(command: PlanCommand): Promise<void>;
  close(): void;
}) {
  const [scope, setScope] = useState<"one" | "all" | null>(null);
  const [error, setError] = useState("");
  const changeId = useRef(crypto.randomUUID());
  const routine = Boolean(routineTarget) || entry?.kind === "routine";
  const whole = routine || allowWhole;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!scope && !routineTarget) {
      setError("Choose what to delete.");
      return;
    }
    const command: PlanCommand = routine
      ? {
          action: "routine-delete",
          scope: routineTarget ? "all" : scope!,
          routineId:
            routineTarget?.routineId ?? (entry as Occurrence).routineId,
          originalDate:
            !routineTarget && scope === "one"
              ? (entry as Occurrence).originalDate
              : undefined,
          version: routineTarget
            ? routineTarget.version
            : scope === "all"
              ? (routineVersion ?? (entry as Occurrence).version)
              : (entry as Occurrence).version,
          changeId: changeId.current,
        }
      : {
          action: scope === "all" ? "delete-task" : "remove",
          id: (entry as Block).id,
          version: (entry as Block).updated_at,
        };
    try {
      await save(command);
      close();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Couldn’t delete this item.",
      );
    }
  }

  return (
    <PlannerDialog
      title={`Delete ${routine ? "routine" : "task"}?`}
      submitLabel="Delete"
      submitVariant="danger"
      error={error}
      busy={busy}
      paused={paused}
      close={close}
      submit={submit}
    >
      <p className={styles.muted}>{title}</p>
      {!routineTarget && (
        <fieldset className={styles.deleteChoices}>
          <legend>Choose what to delete</legend>
          <label className={styles.check}>
            <input
              type="radio"
              name="delete-scope"
              checked={scope === "one"}
              onChange={() => {
                setScope("one");
                setError("");
              }}
            />
            {routine ? "Only this occurrence" : "Only this block"}
          </label>
          {whole && (
            <label className={styles.check}>
              <input
                type="radio"
                name="delete-scope"
                checked={scope === "all"}
                onChange={() => {
                  setScope("all");
                  setError("");
                }}
              />
              {routine ? "The entire routine" : "The task and all its blocks"}
            </label>
          )}
        </fieldset>
      )}
      {routineTarget && (
        <p className={styles.muted}>
          This will delete the routine and its scheduled occurrences.
        </p>
      )}
      {fromLittleList && (
        <p className={styles.muted}>The task will stay in Little List.</p>
      )}
    </PlannerDialog>
  );
}
