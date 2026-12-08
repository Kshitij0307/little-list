import { useState } from "react";

// Clock changes update relative labels, never the date already being viewed.
// Navigation without a date starts a fresh selection of the actual current day.
export function usePlannerDay(
  route: string,
  requested: string | undefined,
  today: string,
) {
  const [selection, setSelection] = useState({
    route,
    date: requested ?? today,
  });
  if (selection.route !== route) {
    const date = requested ?? today;
    setSelection({ route, date });
    return date;
  }
  return selection.date;
}
