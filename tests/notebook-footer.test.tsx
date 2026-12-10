// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { NotebookFooter } from "@/components/notebook-footer";

afterEach(cleanup);

it("shows status and supporting text in the shared notebook footer", () => {
  render(
    <NotebookFooter
      status="Saved on this browser"
      note="Every small step counts."
    />,
  );

  const status = screen.getByRole("status");
  const note = screen.getByText("Every small step counts.");

  expect(status.textContent).toBe("Saved on this browser");
  expect(note.parentElement?.tagName).toBe("FOOTER");
  expect(note.parentElement?.contains(status)).toBe(true);
});
