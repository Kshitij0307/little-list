import type { Block } from "./plan";

export function recordedMinutes(block: Block) {
  return block.kind === "session" && block.status === "done"
    ? (block.actual_minutes ?? block.booking.minutes)
    : 0;
}

export function minutesLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder}m`;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}
