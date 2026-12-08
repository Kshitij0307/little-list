import { expect, it } from "vitest";
import { z } from "zod";
import { carryIds } from "@/features/planner/domain/carry";
import { offsetDate } from "@/features/planner/domain/calendar";

it("keeps retries stable and many consecutive daily carries distinct", async () => {
  let id = "11111111-1111-4111-8111-111111111111";
  const seen = new Set([id]);
  for (let day = 0; day < 60; day++) {
    const date = offsetDate("2026-12-08", day);
    const next = await carryIds(id, date);
    expect(await carryIds(id, date)).toEqual(next);
    for (const key of [next.block, next.task]) {
      expect(z.uuid().safeParse(key).success).toBe(true);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    id = next.block;
  }
});
