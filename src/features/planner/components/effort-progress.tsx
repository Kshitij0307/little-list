import Link from "next/link";
import { Button } from "@/components/ui/button";
import { minutesLabel } from "../domain/effort";
import type { ProgressItem } from "../domain/plan";
import styles from "./planner.module.css";

export function EffortProgress({ item }: { item: ProgressItem }) {
  const estimate = item.estimated_minutes;
  const recorded = item.recorded_minutes;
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
        aria-label={`${item.title} time progress`}
        max={estimate}
        value={Math.min(recorded, estimate)}
      />
    </div>
  );
}

export function ProgressItems({
  items,
  busy,
  plan,
  log,
  edit,
  finish,
}: {
  items: ProgressItem[];
  busy: boolean;
  plan(item: ProgressItem): void;
  log(item: ProgressItem): void;
  edit(item: ProgressItem): void;
  finish(item: ProgressItem): void;
}) {
  if (!items.length) return null;
  return (
    <section className={styles.effortShelf}>
      <h2>In progress</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <h3>
              {item.show_in_tasks ? (
                <Link href={`/tasks/${item.id}`}>{item.title}</Link>
              ) : (
                item.title
              )}
            </h3>
            <EffortProgress item={item} />
            <div className={styles.blockActions}>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => log(item)}
              >
                Log time
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => plan(item)}
              >
                Plan another block
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => edit(item)}
              >
                Edit total time
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => finish(item)}
              >
                Finish
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
