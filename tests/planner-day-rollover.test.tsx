// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import { usePlannerDay } from "@/features/planner/components/use-planner-day";

afterEach(cleanup);

it("holds the viewed date across midnight and resets an undated navigation to the real today", () => {
  const { result, rerender } = renderHook(
    ({ route, requested, today }) => usePlannerDay(route, requested, today),
    {
      initialProps: {
        route: "",
        requested: undefined as string | undefined,
        today: "2026-12-31",
      },
    },
  );
  rerender({ route: "", requested: undefined, today: "2027-01-01" });
  expect(result.current).toBe("2026-12-31");
  rerender({
    route: "date=2027-01-01",
    requested: "2027-01-01",
    today: "2027-01-01",
  });
  expect(result.current).toBe("2027-01-01");
  rerender({ route: "", requested: undefined, today: "2027-01-02" });
  expect(result.current).toBe("2027-01-02");
});

it("holds explicit dates and undated week/month periods when the clock changes", () => {
  const { result, rerender } = renderHook(
    ({ route, requested, today }) => usePlannerDay(route, requested, today),
    {
      initialProps: {
        route: "view=week",
        requested: undefined as string | undefined,
        today: "2026-12-06",
      },
    },
  );
  rerender({ route: "view=week", requested: undefined, today: "2026-12-07" });
  expect(result.current).toBe("2026-12-06");
  rerender({
    route: "date=2026-12-08",
    requested: "2026-12-08",
    today: "2026-12-07",
  });
  rerender({
    route: "date=2026-12-08",
    requested: "2026-12-08",
    today: "2026-12-08",
  });
  expect(result.current).toBe("2026-12-08");
});
