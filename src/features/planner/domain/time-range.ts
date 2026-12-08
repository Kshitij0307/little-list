const minutesPerDay = 24 * 60;

export function minutesAt(time: string) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

export function timeAfterMinutes(time: string, minutes: number) {
  const total = (minutesAt(time) + minutes) % minutesPerDay;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function minutesBetween(start: string, end: string) {
  const difference = minutesAt(end) - minutesAt(start);
  return difference < 0 ? difference + minutesPerDay : difference;
}

export function endsByMidnight(start: string, duration: number) {
  return minutesAt(start) + duration <= minutesPerDay;
}

export function endsNextDay(start: string, duration: number) {
  return duration > 0 && minutesAt(start) + duration >= minutesPerDay;
}
