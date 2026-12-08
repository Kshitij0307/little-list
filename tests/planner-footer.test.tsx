// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Planner } from "@/features/planner/components/planner";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("view=progress"),
}));

vi.mock("@/features/tasks/hooks/tasks-provider", () => ({
  useTaskContext: () => ({
    mode: "local",
    userId: null,
    tasks: [],
    reload: vi.fn(),
    loading: false,
    busy: false,
    update: vi.fn(),
  }),
}));

vi.mock("@/features/planner/client/gateway", () => ({
  createPlannerGateway: () => ({
    list: async (
      anchor: string | null,
      _taskId: string | undefined,
      span: "week" | "month",
    ) => ({
      anchor,
      span,
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      userId: null,
      blocks: [],
      linked: [],
      effort: [],
      routineStreaks: [],
      routineState: { routines: [], exceptions: [] },
    }),
    write: vi.fn(),
  }),
}));

afterEach(cleanup);

it("keeps the notebook footer at the bottom of the empty Progress page", async () => {
  render(<Planner />);

  await screen.findByText(
    "No progress tasks yet. Add one to track time spent.",
  );
  await waitFor(() => {
    const page = document.querySelector('[data-view="progress"]');
    const footer = screen.getByText("Every small step counts.");

    expect(page).not.toBeNull();
    expect(page?.contains(footer)).toBe(true);
  });
});
