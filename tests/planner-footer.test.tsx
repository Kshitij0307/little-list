// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Planner } from "@/features/planner/components/planner";

let view = "progress";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(`view=${view}`),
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

it.each(["today", "week", "month", "routines", "progress", "review"])(
  "keeps a single footer last in the %s notebook",
  async (selected) => {
    view = selected;
    render(<Planner />);
    await waitFor(() => {
      const page = document.querySelector(`[data-view="${selected}"]`);
      const footer = screen.getByText("Every small step counts.");

      expect(page).not.toBeNull();
      expect(page?.contains(footer)).toBe(true);
      expect(page?.lastElementChild).toBe(footer.parentElement);
      expect(footer.parentElement?.tagName).toBe("FOOTER");
      expect(screen.getAllByText("Every small step counts.")).toHaveLength(1);
    });
  },
);
