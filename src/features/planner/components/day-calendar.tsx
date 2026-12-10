import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  arrangeCalendarItems,
  calendarBounds,
  minutesOf,
  timelineScrollOffset,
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
  focusKey,
  focusTime,
  focusItemId,
}: {
  items: CalendarItem[];
  empty: ReactNode;
  focusKey?: string;
  focusTime?: string;
  focusItemId?: string;
}) {
  const timelineRef = useRef<HTMLDivElement>(null);
  const lastFocusKey = useRef<string | null>(null);
  const focusMinute = focusTime ? minutesOf(focusTime) : undefined;
  const startLimit =
    focusMinute === undefined
      ? 6 * 60
      : Math.min(
          6 * 60,
          Math.max(0, Math.floor((focusMinute - 180) / 60) * 60),
        );
  const endLimit =
    focusMinute === undefined
      ? 22 * 60
      : Math.max(22 * 60, Math.ceil((focusMinute + 180) / 60) * 60);
  const { start, end } = calendarBounds(items, startLimit, endLimit);
  const height = (end - start) * pixelsPerMinute;

  useLayoutEffect(() => {
    if (!focusKey || !focusTime || items.length === 0) {
      lastFocusKey.current = null;
      return;
    }

    const viewport = window.matchMedia?.("(max-width: 480px)");
    const focusCurrentTime = () => {
      const isMobile = viewport?.matches ?? false;
      const focusMarker = `${focusKey}:${isMobile ? "mobile" : "desktop"}`;
      if (lastFocusKey.current === focusMarker) return;

      if (isMobile) {
        if (!focusItemId) return;
        const currentItem = document.getElementById(
          `planner-entry-${focusItemId}-mobile`,
        );
        if (!currentItem) return;
        currentItem.scrollIntoView({ block: "center" });
      } else {
        const timeline = timelineRef.current;
        if (!timeline || timeline.clientHeight === 0) return;
        timeline.scrollTop = timelineScrollOffset(
          start,
          focusTime,
          timeline.clientHeight,
          pixelsPerMinute,
        );
      }
      lastFocusKey.current = focusMarker;
    };

    focusCurrentTime();
    viewport?.addEventListener("change", focusCurrentTime);
    return () => viewport?.removeEventListener("change", focusCurrentTime);
  }, [focusItemId, focusKey, focusTime, items.length, start]);

  if (items.length === 0) return <>{empty}</>;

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
          ref={timelineRef}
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
