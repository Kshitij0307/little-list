export function homeDate(zone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function offsetDate(date: string, days: number) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export function weekday(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
}

export function weekDates(date: string) {
  const monday = offsetDate(date, 1 - weekday(date));
  return Array.from({ length: 7 }, (_, index) => offsetDate(monday, index));
}

export function monthStart(date: string) {
  return `${date.slice(0, 7)}-01`;
}

export function offsetMonth(date: string, months: number) {
  const month = new Date(`${monthStart(date)}T00:00:00Z`);
  month.setUTCMonth(month.getUTCMonth() + months);
  const last = new Date(month);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  month.setUTCDate(Math.min(Number(date.slice(8)), last.getUTCDate()));
  return month.toISOString().slice(0, 10);
}

export type CalendarSpan = "day" | "week" | "month";

export function calendarDates(date: string, span: CalendarSpan) {
  if (span === "day") return [date];
  if (span === "week") return weekDates(date);
  const first = monthStart(date);
  const last = offsetDate(offsetMonth(first, 1), -1);
  return Array.from({ length: Number(last.slice(8)) }, (_, index) =>
    offsetDate(first, index),
  );
}
