"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createPlannerGateway } from "../client/gateway";
import type { PlanCommand, PlanRead, ProgressTask } from "../domain/plan";
import { useTaskContext } from "@/features/tasks/hooks/tasks-provider";
import { Button } from "@/components/ui/button";
import { recordedMinutes, minutesLabel } from "../domain/effort";
import { EffortForm } from "./effort-form";
import { EffortProgress } from "./effort-progress";
import styles from "./planner.module.css";

const dateFormatter = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
});

export function TaskBookings({ taskId }: { taskId: string }) {
  const { mode, userId, reload: reloadTasks } = useTaskContext();
  const gateway = useMemo(
    () => createPlannerGateway(mode, userId),
    [mode, userId],
  );
  const [opened, setOpened] = useState(false);
  const [result, setResult] = useState<PlanRead>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  const [editing, setEditing] = useState<ProgressTask>();
  const [saving, setSaving] = useState(false);
  const effort = result?.effort[0];

  async function saveEstimate(command: PlanCommand) {
    setSaving(true);
    try {
      await gateway.write(command);
      retry((current) => current + 1);
      void reloadTasks();
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!opened) return;
    let active = true;
    void gateway
      .list(null, taskId)
      .then((value) => {
        if (!active) return;
        if (mode === "cloud" && value.userId !== userId) {
          setResult(undefined);
          window.location.replace("/");
          return;
        }
        setResult(value);
        setError(false);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [attempt, gateway, mode, opened, taskId, userId]);

  return (
    <details
      className={styles.taskBookings}
      onToggle={(event) => setOpened(event.currentTarget.open)}
    >
      <summary>Planner bookings</summary>
      {opened &&
        (error ? (
          <p role="alert">
            Couldn’t load bookings.{" "}
            <Button
              variant="ghost"
              type="button"
              onClick={() => {
                setError(false);
                retry(attempt + 1);
              }}
            >
              Try again
            </Button>
          </p>
        ) : !result ? (
          <p role="status">Loading bookings…</p>
        ) : (
          <>
            {effort && (
              <>
                <EffortProgress task={effort} />
                {effort.status !== "done" && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={saving}
                    onClick={() => setEditing(effort)}
                  >
                    {effort.estimated_minutes === null
                      ? "Add estimate"
                      : "Edit estimate"}
                  </Button>
                )}
              </>
            )}
            {result.blocks.length ? (
              <ul>
                {result.blocks.map((block) => (
                  <li key={block.id}>
                    <Link href={`/planner?date=${block.booking.date}`}>
                      {dateFormatter.format(
                        new Date(`${block.booking.date}T00:00:00Z`),
                      )}{" "}
                      · {block.booking.time ?? "Anytime"} ·{" "}
                      {block.kind === "session" && block.status === "done"
                        ? `${minutesLabel(recordedMinutes(block))} recorded`
                        : block.status}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No Planner bookings yet.</p>
            )}
          </>
        ))}
      {editing && (
        <EffortForm
          edit={{ kind: "estimate", task: editing }}
          busy={saving}
          save={saveEstimate}
          close={() => setEditing(undefined)}
        />
      )}
    </details>
  );
}
