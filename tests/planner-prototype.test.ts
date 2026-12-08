// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-23T12:00:00"));
  localStorage.clear();
  vi.resetModules();
  document.body.innerHTML = new DOMParser().parseFromString(
    readFileSync(join(process.cwd(), "prototypes/planner/index.html"), "utf8"),
    "text/html",
  ).body.innerHTML;
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});

it("keeps the demo day and plan adjustments in sync", async () => {
  // @ts-expect-error The standalone prototype is plain JavaScript.
  await import("../prototypes/planner/app.js");

  expect(document.querySelector("#content")?.textContent).toContain(
    "Anytime today",
  );
  expect(document.querySelector("#content")?.textContent).toContain(
    "Right now",
  );
  expect(document.querySelector("#pageTitle")?.textContent).toBe("Today");
  expect(document.querySelector(".day-summary")?.textContent).toContain(
    "skipped",
  );

  document.querySelector<HTMLButtonElement>('[data-action="adjust"]')?.click();
  const preview = document.querySelector("#adjustPreview")?.textContent ?? "";
  expect(preview).toContain("Shower and breakfast");
  expect(preview).toContain("Read a book");
  document.querySelector<HTMLButtonElement>("#applyAdjustment")?.click();
  expect(document.querySelector("#content")?.textContent).toContain("5:00 PM");
  expect(document.querySelector("#content")?.textContent).toContain("10:00 AM");

  document.querySelector<HTMLButtonElement>('[data-view="week"]')?.click();
  expect(document.querySelectorAll(".week-day")).toHaveLength(7);
  document.querySelector<HTMLButtonElement>('[data-view="month"]')?.click();
  expect(document.querySelectorAll(".month-cell")).toHaveLength(42);

  document.querySelector<HTMLButtonElement>('[data-view="day"]')?.click();
  document
    .querySelector<HTMLButtonElement>('[data-id^="gym@"] [data-action="edit"]')
    ?.click();
  const form = document.querySelector<HTMLFormElement>("#editorForm")!;
  const originalDate = form.elements.namedItem("date") as HTMLInputElement;
  const nextDay = new Date(`${originalDate.value}T12:00:00`);
  nextDay.setDate(nextDay.getDate() + 1);
  originalDate.value = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, "0")}-${String(nextDay.getDate()).padStart(2, "0")}`;
  form.requestSubmit();
  expect(document.querySelector('[data-id^="gym@"]')).toBeNull();
  document.querySelector<HTMLButtonElement>('[data-nav="next"]')?.click();
  expect(document.querySelector('[data-id^="gym@"]')).not.toBeNull();
  document
    .querySelector<HTMLButtonElement>('[data-id^="gym@"] [data-action="done"]')
    ?.click();
  expect(document.querySelector('[data-id^="gym@"]')?.className).not.toContain(
    "done",
  );

  document.querySelector<HTMLButtonElement>('[data-nav="today"]')?.click();
  document.querySelector<HTMLButtonElement>('[data-action="evening"]')?.click();
  expect(document.querySelector("#eveningContent")?.textContent).toContain(
    "Return parcel",
  );
  document
    .querySelector<HTMLButtonElement>('[data-evening="carry"][data-id="mum"]')
    ?.click();
  document.querySelector<HTMLButtonElement>('[data-evening="next"]')?.click();
  expect(document.querySelector("#eveningContent")?.textContent).toContain(
    "Usual routine",
  );
  expect(document.querySelector("#eveningContent")?.textContent).toContain(
    "Carried from today",
  );
  const readingTime = document.querySelector<HTMLInputElement>(
    '.tomorrow-time[data-id^="reading@"]',
  )!;
  readingTime.value = "08:15";
  readingTime.dispatchEvent(new Event("change", { bubbles: true }));
  const quickForm =
    document.querySelector<HTMLFormElement>("#quickTomorrowForm")!;
  (quickForm.elements.namedItem("title") as HTMLInputElement).value =
    "Send urgent form";
  (quickForm.elements.namedItem("urgent") as HTMLInputElement).checked = true;
  quickForm.requestSubmit();
  const nextQuickForm =
    document.querySelector<HTMLFormElement>("#quickTomorrowForm")!;
  (nextQuickForm.elements.namedItem("title") as HTMLInputElement).value =
    "Practice guitar";
  (nextQuickForm.elements.namedItem("effortHours") as HTMLInputElement).value =
    "2";
  (nextQuickForm.elements.namedItem("time") as HTMLInputElement).value =
    "16:00";
  nextQuickForm.requestSubmit();
  document.querySelector<HTMLButtonElement>('[data-evening="save"]')?.click();
  expect(document.querySelector("#content")?.textContent).toContain("Call Mum");
  expect(document.querySelector("#content")?.textContent).toContain(
    "Send urgent form",
  );
  expect(document.querySelector("#content")?.textContent).toContain(
    "Read a book",
  );
  expect(document.querySelector("#content")?.textContent).toContain("8:15 AM");
  expect(document.querySelector("#content")?.textContent).toContain(
    "Practice guitar · session",
  );

  document.querySelector<HTMLButtonElement>('[data-action="add"]')?.click();
  const progressForm = document.querySelector<HTMLFormElement>("#editorForm")!;
  expect(
    (progressForm.elements.namedItem("kind") as HTMLSelectElement).textContent,
  ).toContain("One-off task");
  (progressForm.elements.namedItem("title") as HTMLInputElement).value =
    "Write project report";
  (progressForm.elements.namedItem("effortHours") as HTMLInputElement).value =
    "4";
  (progressForm.elements.namedItem("time") as HTMLInputElement).value = "14:00";
  progressForm.requestSubmit();
  expect(document.querySelector("#content")?.textContent).toContain(
    "0m of ~4h recorded",
  );
  const session = [
    ...document.querySelectorAll<HTMLElement>(".timeline-card"),
  ].find((card) =>
    card.textContent?.includes("Write project report · session"),
  )!;
  session.querySelector<HTMLButtonElement>('[data-action="done"]')?.click();
  expect(document.querySelector("#content")?.textContent).toContain(
    "30m of ~4h recorded",
  );
  const completedSession = [
    ...document.querySelectorAll<HTMLElement>(".timeline-card"),
  ].find((card) =>
    card.textContent?.includes("Write project report · session"),
  )!;
  completedSession
    .querySelector<HTMLButtonElement>('[data-action="edit"]')
    ?.click();
  (progressForm.elements.namedItem("actualMinutes") as HTMLInputElement).value =
    "25";
  progressForm.requestSubmit();
  expect(document.querySelector("#content")?.textContent).toContain(
    "25m of ~4h recorded",
  );
  expect(document.querySelector("#content")?.textContent).toContain(
    "~3h 35m left",
  );

  document
    .querySelector<HTMLButtonElement>(
      '[data-action="session"][data-id="course"]',
    )
    ?.click();
  progressForm.requestSubmit();
  const courseSession = [
    ...document.querySelectorAll<HTMLElement>(".timeline-card"),
  ].find((card) =>
    card.textContent?.includes("Finish design course · session"),
  )!;
  courseSession
    .querySelector<HTMLButtonElement>('[data-action="done"]')
    ?.click();
  expect(document.querySelector("#content")?.textContent).toContain("1h / ~4h");
});
