import Link from "next/link";
import { Flame, Repeat2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { minutesLabel } from "../domain/effort";
import {
  lastRule,
  ruleOn,
  type Routine,
  type RoutineStreak,
} from "../domain/routines";
import styles from "./planner.module.css";

const shortDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const readableDate = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const weekdayDate = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export function StreakBadge({ current }: { current: number }) {
  return (
    <span className={styles.streakBadge}>
      <Flame size={14} aria-hidden="true" />
      {current > 0 ? `${current} in a row` : "Start a streak"}
    </span>
  );
}

export function RoutineStreakPanel({
  routines,
  streaks,
  today,
  title = "Streaks",
}: {
  routines: Routine[];
  streaks: RoutineStreak[];
  today: string;
  title?: string;
}) {
  const rows = streaks.flatMap((streak) => {
    const routine = routines.find((item) => item.id === streak.routineId);
    const rule = routine && ruleOn(routine, today);
    return rule?.schedule.trackStreak
      ? [{ streak, title: rule.schedule.title }]
      : [];
  });

  return (
    <section className={`${styles.panel} ${styles.streakPanel}`}>
      <div className={styles.streakPanelHeader}>
        <div>
          <span className={styles.overline}>Tracked routines</span>
          <h2>{title}</h2>
        </div>
      </div>
      {rows.length > 0 ? (
        <ul className={styles.streakList}>
          {rows.map(({ streak, title: routineTitle }) => {
            const status = streak.paused
              ? "Paused"
              : streak.todayStatus === "excused"
                ? "Excused today · streak kept"
                : !streak.todayClosed && streak.todayStatus
                  ? `${streak.todayStatus === "open" ? "Due" : streak.todayStatus === "done" ? "Done" : "Skipped"} today · close day to update`
                  : streak.todayStatus === "done"
                    ? "Done today"
                    : streak.todayStatus === "skipped"
                      ? "Skipped today"
                      : streak.todayStatus === "open"
                        ? "Missed today"
                        : streak.nextDate
                          ? `Next ${weekdayDate.format(new Date(`${streak.nextDate}T00:00:00Z`))}`
                          : "No upcoming sessions";
            return (
              <li key={streak.routineId}>
                <div className={styles.streakText}>
                  <strong>{routineTitle}</strong>
                  <span>{status}</span>
                </div>
                <div className={styles.streakNumbers}>
                  <strong>
                    <Flame size={14} aria-hidden="true" />
                    {streak.current}
                  </strong>
                  <span>Best {streak.best}</span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={styles.streakEmpty}>
          <p>Turn on Track streak for a routine to start a run.</p>
          <Button variant="outline" size="sm" asChild>
            <Link href="/planner?view=routines">Choose routines</Link>
          </Button>
        </div>
      )}
    </section>
  );
}

export function RoutineLibrary({
  routines,
  streaks = [],
  today,
  edit,
  busy,
}: {
  routines: Routine[];
  streaks?: RoutineStreak[];
  today: string;
  edit(routine: Routine): void;
  busy: boolean;
}) {
  const streakByRoutine = new Map(
    streaks.map((streak) => [streak.routineId, streak]),
  );
  if (!routines.length)
    return (
      <p className={styles.empty}>
        No routines yet. Add one to repeat on the days you choose.
      </p>
    );
  return (
    <ul className={styles.routineList}>
      {routines.map((routine) => {
        const next = lastRule(routine);
        const { schedule } = ruleOn(routine, today) ?? next;
        const streak = schedule.trackStreak
          ? streakByRoutine.get(routine.id)
          : undefined;
        return (
          <li className={styles.block} key={routine.id}>
            <Repeat2
              size={40}
              className={styles.routineIcon}
              aria-hidden="true"
            />
            <div className={styles.blockText}>
              <h2>{schedule.title}</h2>
              <p>
                {[...schedule.days]
                  .sort((a, b) => a - b)
                  .map((day) => shortDays[day - 1])
                  .join(", ")}{" "}
                · {schedule.time} · {minutesLabel(schedule.minutes)}
              </p>
              {schedule.paused && <p className={styles.badge}>Paused</p>}
              {streak && (
                <div className={styles.routineStreak}>
                  <StreakBadge current={streak.current} />
                  <span>Best {streak.best}</span>
                </div>
              )}
              {next.from > today && (
                <p>
                  Schedule change on{" "}
                  {readableDate.format(new Date(`${next.from}T00:00:00Z`))}
                </p>
              )}
            </div>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => edit(routine)}
            >
              Edit routine
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
