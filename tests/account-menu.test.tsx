// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { AccountMenu } from "../src/features/auth/components/account-menu";
import { signOut } from "../src/features/auth/server/actions";

vi.mock("../src/features/auth/server/actions", () => ({
  signOut: vi.fn(),
}));

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() {
      this.removeAttribute("open");
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows the cloud email only in the sign-out confirmation", async () => {
  render(<AccountMenu email="reader@example.com" mode="cloud" />);

  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByText("reader@example.com")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

  const dialog = screen.getByRole("alertdialog", { name: "Sign out?" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(within(dialog).getByText("reader@example.com")).toBeTruthy();
  expect(
    dialog.querySelector('form[data-navigation-form] button[type="submit"]'),
  ).not.toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
});

it("shows a local preview account without calling the real sign-out action", async () => {
  render(<AccountMenu email="demo@littlelist.test" mode="local" />);

  expect(screen.queryByText("demo@littlelist.test")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));

  const dialog = screen.getByRole("alertdialog", { name: "Sign out?" });
  expect(within(dialog).getByText("demo@littlelist.test")).toBeTruthy();
  expect(within(dialog).getByText("Local preview")).toBeTruthy();
  expect(dialog.querySelector("form[data-navigation-form]")).toBeNull();

  fireEvent.click(within(dialog).getByRole("button", { name: "Sign out" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(signOut).not.toHaveBeenCalled();
});
