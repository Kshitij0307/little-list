import { afterEach, expect, it, vi } from "vitest";
import { readPlanner } from "@/features/planner/server/repository";

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/features/auth/server/session", () => ({
  requireTaskSession: session,
}));

afterEach(() => {
  vi.restoreAllMocks();
  session.mockReset();
});

function plannerReadClient(selections: string[]) {
  const client = {
    from: vi.fn((table: string) => {
      const query: Record<string, unknown> = {};
      const chain = () => query;
      query.select = vi.fn((columns: string) => {
        if (table === "planner_blocks") selections.push(columns);
        return chain();
      });
      for (const method of [
        "eq",
        "is",
        "in",
        "order",
        "range",
        "limit",
        "or",
      ]) {
        query[method] = vi.fn(chain);
      }
      query.maybeSingle = vi.fn(async () => ({
        data:
          table === "planner_settings"
            ? { home_zone: "UTC" }
            : table === "tasks"
              ? { id: "33333333-3333-4333-8333-333333333333" }
              : null,
        error: null,
      }));
      query.then = (
        resolve: (value: unknown) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve({ data: [], error: null }).then(resolve, reject);
      return query;
    }),
    rpc: vi.fn(async () => ({ data: [], error: null })),
  };
  return client;
}

it("selects Planner tasks through the task_id relationship", async () => {
  const selections: string[] = [];
  const client = plannerReadClient(selections);
  session.mockResolvedValue({
    user: { id: "11111111-1111-4111-8111-111111111111" },
    client,
  });

  await readPlanner("2026-12-07", undefined, "week");

  expect(selections).toHaveLength(1);
  expect(selections[0]).toContain(
    "tasks!planner_task_same_owner(id,title,status,deleted_at,show_in_tasks,estimated_minutes)",
  );
});

it("keeps task-specific Planner reads inner-joined to task_id", async () => {
  const selections: string[] = [];
  const client = plannerReadClient(selections);
  session.mockResolvedValue({
    user: { id: "11111111-1111-4111-8111-111111111111" },
    client,
  });

  await readPlanner(null, "33333333-3333-4333-8333-333333333333");

  expect(selections).toHaveLength(1);
  expect(selections[0]).toContain(
    "tasks!planner_task_same_owner!inner(id,title,status,deleted_at,show_in_tasks,estimated_minutes)",
  );
});
