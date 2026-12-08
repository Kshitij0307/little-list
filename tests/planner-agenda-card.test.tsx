// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AgendaCard } from "../src/features/planner/components/agenda-card";

afterEach(cleanup);

const entry = {
  id: "workout",
  title: "Morning workout",
  href: "/tasks/workout",
  time: "8:00 AM",
  detail: "45 min",
  kind: "Routine",
  status: "open" as const,
  active: true,
  actions: [],
  chooseAction: vi.fn(),
  busy: false,
};

it("keeps completing a block independent from opening its linked task", () => {
  const run = vi.fn();
  render(
    <ul>
      <AgendaCard {...entry} primary={{ label: "Mark done", run }} />
    </ul>,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Mark done · Morning workout" }),
  );
  expect(run).toHaveBeenCalledOnce();
  expect(screen.getByRole("link").getAttribute("href")).toBe("/tasks/workout");
});

it("keeps month previews readable without exposing editing controls", () => {
  render(
    <ul>
      <AgendaCard {...entry} status="done" detail="45 min · Done" />
    </ul>,
  );
  expect(screen.getByText("45 min · Done")).toBeTruthy();
  expect(screen.queryAllByRole("button")).toHaveLength(0);
});

it("disables both completion and the options menu while a change is saving", () => {
  const run = vi.fn();
  render(
    <ul>
      <AgendaCard
        {...entry}
        busy
        primary={{ label: "Mark done", run }}
        actions={["Move"]}
      />
    </ul>,
  );
  for (const button of screen.getAllByRole<HTMLButtonElement>("button")) {
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
  }
  expect(run).not.toHaveBeenCalled();
  expect(screen.queryByRole("menu")).toBeNull();
});
