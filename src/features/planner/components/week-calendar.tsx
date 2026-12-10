import { useEffect, useRef } from "react";
import {
  arrangeCalendarItems,
  calendarBounds,
} from "../domain/calendar-layout";
import styles from "./planner.module.css";

export type WeekCalendarEntry = {
  id: string;
  date: string;
  start: string | null;
  duration: number;
  title: string;
  time: string;
  kind: string;
  status: "open" | "done" | "skipped" | "excused";
};

const weekday = new Intl.DateTimeFormat("en", {
  weekday: "short",
  timeZone: "UTC",
});
const fullDate = new Intl.DateTimeFormat("en", {
  dateStyle: "full",
  timeZone: "UTC",
});
const hourLabel = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  timeZone: "UTC",
});
const boardTime = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "UTC",
});
const pixelsPerMinute = 1.4;
const minOverlapLaneWidth = 112;

function dateValue(date: string) {
  return new Date(`${date}T00:00:00Z`);
}

function startLabel(start: string | null) {
  if (!start) return "Anytime";
  const [hour, minute] = start.split(":").map(Number);
  return boardTime.format(new Date(Date.UTC(2000, 0, 1, hour, minute)));
}

export function WeekCalendar({
  dates,
  selected,
  today,
  entries,
  choose,
}: {
  dates: string[];
  selected: string;
  today: string;
  entries: WeekCalendarEntry[];
  choose(date: string): void;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const container = scroll.current;
    if (!container) return;
    const alignSelected = () => {
      const current = container.querySelector<HTMLElement>(
        'button[data-selected="true"]',
      );
      if (!current) return;
      const frame = container.getBoundingClientRect();
      const column = current.getBoundingClientRect();
      if (column.left < frame.left)
        container.scrollLeft += column.left - frame.left;
      else if (column.right > frame.right)
        container.scrollLeft += column.right - frame.right;
    };
    alignSelected();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(alignSelected);
    observer?.observe(container);
    window.addEventListener("resize", alignSelected);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", alignSelected);
    };
  }, [selected]);

  const timed = entries.filter(
    (entry): entry is WeekCalendarEntry & { start: string } =>
      entry.start !== null,
  );
  const { start, end } = calendarBounds(timed, 7 * 60, 20 * 60);
  const hours = Array.from(
    { length: Math.floor((end - start) / 60) + 1 },
    (_, index) => start + index * 60,
  );
  const height = (end - start) * pixelsPerMinute;
  const dayLayouts = dates.map((date) => {
    const dayEntries = timed.filter((entry) => entry.date === date);
    const placed = arrangeCalendarItems(dayEntries, start, pixelsPerMinute);
    const laneCount = Math.max(
      1,
      ...placed.map(({ placement }) => placement.lanes),
    );
    return {
      date,
      placed,
      minWidth: Math.max(120, laneCount * minOverlapLaneWidth),
    };
  });
  const gridTemplateColumns = `52px ${dayLayouts.map(({ minWidth }) => `minmax(${minWidth}px, 1fr)`).join(" ")}`;
  const contentMinWidth = Math.max(
    950,
    52 + dayLayouts.reduce((total, day) => total + day.minWidth, 0),
  );

  return (
    <>
      <section className={styles.weekBoard} aria-label="Week board">
        {dates.map((date) => {
          const value = dateValue(date);
          const dayEntries = entries
            .filter((entry) => entry.date === date)
            .sort((a, b) =>
              (a.start ?? "99:99").localeCompare(b.start ?? "99:99"),
            );
          return (
            <button
              type="button"
              key={date}
              className={styles.weekBoardDay}
              data-selected={date === selected}
              aria-pressed={date === selected}
              aria-current={date === today ? "date" : undefined}
              aria-label={`${fullDate.format(value)}, ${dayEntries.length} ${dayEntries.length === 1 ? "plan" : "plans"}`}
              onClick={() => choose(date)}
            >
              <span className={styles.weekBoardDate}>
                <span>{weekday.format(value)}</span>
                <strong>{value.getUTCDate()}</strong>
              </span>
              <span className={styles.weekBoardPlans}>
                {dayEntries.length === 0 ? (
                  <span className={styles.weekBoardEmpty}>No plans</span>
                ) : (
                  dayEntries.map((entry) => (
                    <span
                      key={entry.id}
                      className={styles.weekBoardPlan}
                      data-kind={entry.kind}
                      data-status={entry.status}
                    >
                      <strong>{entry.title}</strong>
                      <small>
                        {entry.status === "excused"
                          ? `Excused · ${startLabel(entry.start)}`
                          : startLabel(entry.start)}
                      </small>
                    </span>
                  ))
                )}
              </span>
            </button>
          );
        })}
      </section>
      <section className={styles.weekCalendar} aria-label="Week calendar">
        <div className={styles.weekCalendarScroll} ref={scroll}>
          <div
            className={styles.weekCalendarContent}
            style={{ minWidth: contentMinWidth }}
          >
            <div
              className={styles.weekCalendarHeader}
              style={{ gridTemplateColumns }}
            >
              <span aria-hidden="true" />
              {dates.map((date) => {
                const count = entries.filter(
                  (entry) => entry.date === date,
                ).length;
                const value = dateValue(date);
                return (
                  <button
                    type="button"
                    key={date}
                    data-selected={date === selected}
                    aria-pressed={date === selected}
                    aria-current={date === today ? "date" : undefined}
                    aria-label={`${fullDate.format(value)}, ${count} ${count === 1 ? "plan" : "plans"}`}
                    onClick={() => choose(date)}
                  >
                    <span>{weekday.format(value)}</span>
                    <strong>{value.getUTCDate()}</strong>
                    <small>{count} planned</small>
                  </button>
                );
              })}
            </div>
            <div
              className={styles.weekCalendarBody}
              style={{ gridTemplateColumns }}
            >
              <div className={styles.weekCalendarAxis} style={{ height }}>
                {hours.map((hour) => (
                  <time
                    key={hour}
                    dateTime={`${String(Math.floor(hour / 60)).padStart(2, "0")}:00`}
                    style={{ top: (hour - start) * pixelsPerMinute }}
                  >
                    {hourLabel.format(
                      new Date(Date.UTC(2000, 0, 1, hour / 60)),
                    )}
                  </time>
                ))}
              </div>
              {dayLayouts.map(({ date, placed }) => {
                return (
                  <div
                    key={date}
                    className={styles.weekCalendarDay}
                    data-selected={date === selected}
                    style={{ height }}
                  >
                    {placed.map(({ item, placement }) => (
                      <button
                        type="button"
                        key={item.id}
                        className={styles.weekCalendarEvent}
                        data-kind={item.kind}
                        data-status={item.status}
                        data-compact={placement.compact}
                        aria-label={`${item.title}, ${item.time}${item.status === "excused" ? ", excused, streak kept" : ""}, ${fullDate.format(dateValue(date))}`}
                        title={`${item.title} · ${item.time}${item.status === "excused" ? " · Excused, streak kept" : ""}`}
                        style={{
                          top: placement.top + 2,
                          height: Math.max(placement.height - 4, 2),
                          left: `calc(${(placement.lane / placement.lanes) * 100}% + 2px)`,
                          width: `calc(${100 / placement.lanes}% - 4px)`,
                        }}
                        onClick={() => choose(date)}
                      >
                        <strong>{item.title}</strong>
                        <small>
                          {item.status === "excused"
                            ? `Excused · ${item.time}`
                            : item.time}
                        </small>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
