import Link from "next/link";
import { Button } from "@/components/ui/button";
import { minutesLabel } from "../domain/effort";
import type { ProgressTask } from "../domain/plan";
import styles from "./planner.module.css";

export function EffortProgress({ task }: { task: ProgressTask }) {
  const estimate = task.estimated_minutes;
  const recorded = task.recorded_minutes;
  if (estimate === null)
    return recorded ? <p>{minutesLabel(recorded)} recorded</p> : null;
  const remaining = Math.max(0, estimate - recorded);
  return (
    <div className={styles.effortProgress}>
      <div>
        <span>
          {minutesLabel(recorded)} of ~{minutesLabel(estimate)} recorded
        </span>
        <strong>
          {remaining ? `~${minutesLabel(remaining)} left` : "Estimate reached"}
        </strong>
      </div>
      <progress
        aria-label={`${task.title} effort progress`}
        max={estimate}
        value={Math.min(recorded, estimate)}
      />
    </div>
  );
}

export function ProgressTasks({
  tasks,
  busy,
  plan,
  log,
  edit,
  finish,
}: {
  tasks: ProgressTask[];
  busy: boolean;
  plan(task: ProgressTask): void;
  log(task: ProgressTask): void;
  edit(task: ProgressTask): void;
  finish(task: ProgressTask): void;
}) {
  if (!tasks.length) return null;
  return (
    <section className={styles.effortShelf}>
      <h2>Tasks in progress</h2>
      <ul>
        {tasks.map((task) => (
          <li key={task.id}>
            <h3>
              {task.show_in_tasks ? (
                <Link href={`/tasks/${task.id}`}>{task.title}</Link>
              ) : (
                task.title
              )}
            </h3>
            <EffortProgress task={task} />
            <div className={styles.blockActions}>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => log(task)}
              >
                Log time
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => plan(task)}
              >
                Plan another block
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => edit(task)}
              >
                Edit total time
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => finish(task)}
              >
                Finish task
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
