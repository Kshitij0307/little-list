// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemeMenu } from "../src/components/theme-menu";

const useTheme = vi.hoisted(() => vi.fn());

vi.mock("next-themes", () => ({ useTheme }));

afterEach(() => {
  cleanup();
  useTheme.mockReset();
});

it("switches from the resolved light theme straight to dark", () => {
  const setTheme = vi.fn();
  useTheme.mockReturnValue({ resolvedTheme: "light", setTheme });

  render(<ThemeMenu />);

  fireEvent.click(screen.getByRole("button", { name: "Switch to dark theme" }));

  expect(setTheme).toHaveBeenCalledWith("dark");
  expect(screen.queryByRole("menu")).toBeNull();
});

it("uses the resolved system theme and switches from dark straight to light", () => {
  const setTheme = vi.fn();
  useTheme.mockReturnValue({ resolvedTheme: "dark", setTheme });

  render(<ThemeMenu />);

  fireEvent.click(
    screen.getByRole("button", { name: "Switch to light theme" }),
  );

  expect(setTheme).toHaveBeenCalledWith("light");
  expect(screen.queryByRole("menu")).toBeNull();
});
