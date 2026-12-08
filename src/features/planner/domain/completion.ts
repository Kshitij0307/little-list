import { homeDate } from "./calendar";

export function canCompletePlan(
  booking: { date: string; time: string | null },
  zone: string,
  now = new Date(),
) {
  const today = homeDate(zone, now);
  if (booking.date !== today) return booking.date < today;
  if (!booking.time) return true;
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  return booking.time <= time;
}

export const futurePlanMessage = "You can mark this plan done once it starts.";
