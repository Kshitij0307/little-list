export type CalendarLayoutItem = {
  start: string;
  duration: number;
};

export type CalendarPlacement = {
  top: number;
  height: number;
  lane: number;
  lanes: number;
  compact: boolean;
};

export function minutesOf(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

export function timelineScrollOffset(
  start: number,
  time: string,
  viewportHeight: number,
  pixelsPerMinute: number,
) {
  const timePosition = (minutesOf(time) - start) * pixelsPerMinute;
  return Math.max(0, timePosition - viewportHeight / 2);
}

export function calendarBounds(
  items: CalendarLayoutItem[],
  defaultStart = 6 * 60,
  defaultEnd = 22 * 60,
) {
  if (!items.length) return { start: defaultStart, end: defaultEnd };
  const starts = items.map((item) => minutesOf(item.start));
  const ends = items.map((item, index) => starts[index] + item.duration);
  return {
    start: Math.min(defaultStart, Math.floor(Math.min(...starts) / 60) * 60),
    end: Math.max(defaultEnd, Math.ceil(Math.max(...ends) / 60) * 60),
  };
}

export function arrangeCalendarItems<T extends CalendarLayoutItem>(
  items: T[],
  start: number,
  pixelsPerMinute: number,
) {
  const sorted = items
    .map((item) => ({ item, start: minutesOf(item.start) }))
    .sort((a, b) => a.start - b.start || b.item.duration - a.item.duration);
  const groups: (typeof sorted)[] = [];
  let group: typeof sorted = [];
  let groupEnd = -1;

  for (const entry of sorted) {
    if (group.length && entry.start >= groupEnd) {
      groups.push(group);
      group = [];
      groupEnd = -1;
    }
    group.push(entry);
    groupEnd = Math.max(groupEnd, entry.start + entry.item.duration);
  }
  if (group.length) groups.push(group);

  return groups.flatMap((cluster) => {
    const laneEnds: number[] = [];
    const placed = cluster.map((entry) => {
      let lane = laneEnds.findIndex((end) => end <= entry.start);
      if (lane < 0) lane = laneEnds.length;
      laneEnds[lane] = entry.start + entry.item.duration;
      return { ...entry, lane };
    });
    const lanes = laneEnds.length;
    return placed.map(({ item, start: itemStart, lane }) => {
      const height = item.duration * pixelsPerMinute;
      return {
        item,
        placement: {
          top: (itemStart - start) * pixelsPerMinute,
          height,
          lane,
          lanes,
          compact: height < 76,
        } satisfies CalendarPlacement,
      };
    });
  });
}
