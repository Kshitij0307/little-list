import type { CSSProperties, ReactNode } from "react";
import {
  arrangeCalendarItems,
  calendarBounds,
  type CalendarPlacement as LayoutPlacement,
} from "../domain/calendar-layout";
import styles from "./planner.module.css";

export type CalendarPlacement = LayoutPlacement & {
  minLaneWidth: number;
};

export type CalendarItem = {
  id: string;
  start: string;
  duration: number;
  render(placement: CalendarPlacement): ReactNode;
  renderMobile(): ReactNode;
};

const hourLabel = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  timeZone: "UTC",
});
const pixelsPerMinute = 2;
const minLaneWidth = 360;

function labelHour(minutes: number) {
  return hourLabel.format(new Date(Date.UTC(2000, 0, 1, minutes / 60)));
}

export function DayCalendar({
  items,
  empty,
}: {
  items: CalendarItem[];
  empty: ReactNode;
}) {
  if (items.length === 0) return <>{empty}</>;

  const { start, end } = calendarBounds(items);
  const height = (end - start) * pixelsPerMinute;
  const hours = Array.from(
    { length: Math.floor((end - start) / 60) + 1 },
    (_, index) => start + index * 60,
  );
  const arranged = arrangeCalendarItems(items, start, pixelsPerMinute);
  const maxLanes = Math.max(
    1,
    ...arranged.map(({ placement }) => placement.lanes),
  );
  const overflowWidth = maxLanes > 1 ? `${maxLanes * minLaneWidth}px` : "0px";

  return (
    <div className={styles.calendarView}>
      <div className={styles.calendarDesktop}>
        <div
          className={styles.calendarTimeline}
          role="region"
          aria-label="Daily schedule"
          tabIndex={0}
        >
          <div className={styles.calendarAxis} style={{ height }}>
            {hours.map((hour) => (
              <time
                key={hour}
                dateTime={`${String(Math.floor(hour / 60)).padStart(2, "0")}:00`}
                style={{ top: (hour - start) * pixelsPerMinute }}
              >
                {labelHour(hour)}
              </time>
            ))}
          </div>
          <ul
            className={styles.calendarCanvas}
            style={
              {
                height,
                "--calendar-overflow-width": overflowWidth,
              } as CSSProperties
            }
          >
            {arranged.map(({ item, placement }) =>
              item.render({ ...placement, minLaneWidth }),
            )}
          </ul>
        </div>
      </div>
      <div className={styles.calendarMobile}>
        <ul>{items.map((item) => item.renderMobile())}</ul>
      </div>
    </div>
  );
}
