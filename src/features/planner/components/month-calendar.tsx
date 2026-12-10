import { weekday } from "../domain/calendar";
import styles from "./planner.module.css";

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const fullDate = new Intl.DateTimeFormat("en", {
  dateStyle: "full",
  timeZone: "UTC",
});

export function MonthCalendar({
  dates,
  selected,
  today,
  counts,
  choose,
}: {
  dates: string[];
  selected: string;
  today: string;
  counts: Map<
    string,
    {
      total: number;
      done: number;
      skipped: number;
      excused: number;
      statuses: Array<"open" | "done" | "skipped" | "excused">;
    }
  >;
  choose(date: string, fromPointer: boolean): void;
}) {
  const lead = weekday(dates[0]) - 1;
  const cells = [...Array<null>(lead).fill(null), ...dates];
  const hasExcused = [...counts.values()].some((count) => count.excused > 0);

  return (
    <div
      className={styles.monthCalendar}
      role="group"
      aria-label="Choose a date this month"
    >
      <div className={styles.monthWeekdays} aria-hidden="true">
        {weekdays.map((name) => (
          <span key={name}>{name}</span>
        ))}
      </div>
      {Array.from({ length: Math.ceil(cells.length / 7) }, (_, week) => (
        <div className={styles.monthWeek} key={week}>
          {cells.slice(week * 7, week * 7 + 7).map((day, index) => {
            if (!day) return <span key={index} aria-hidden="true" />;
            const count = counts.get(day);
            const total = count?.total ?? 0;
            const dateLabel = fullDate.format(new Date(`${day}T00:00:00Z`));
            const summary = total
              ? `${total} ${total === 1 ? "item" : "items"}, ${count?.done ?? 0} done, ${count?.skipped ?? 0} skipped, ${count?.excused ?? 0} excused`
              : "No items";
            return (
              <button
                key={day}
                type="button"
                className={styles.monthDay}
                aria-label={`${dateLabel}, ${summary}`}
                aria-current={day === today ? "date" : undefined}
                aria-pressed={day === selected}
                onClick={(event) => choose(day, event.detail > 0)}
              >
                <span className={styles.monthMobileWeekday} aria-hidden="true">
                  {weekdays[index]}
                </span>
                <strong>{Number(day.slice(8))}</strong>
                {total > 0 && (
                  <>
                    <span className={styles.monthDots} aria-hidden="true">
                      {(count?.statuses ?? []).slice(0, 5).map((status, i) => (
                        <i key={i} data-status={status} />
                      ))}
                    </span>
                    <span className={styles.monthCount}>
                      {count?.done ?? 0}/{total}
                      <span> done</span>
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      ))}
      {hasExcused && (
        <p className={styles.monthExcusedLegend}>
          <i aria-hidden="true" /> Excused · streak kept
        </p>
      )}
    </div>
  );
}
