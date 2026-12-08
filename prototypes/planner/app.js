/* global crypto, document, FormData, localStorage, setTimeout */
const storageKey = "little-list-planner-prototype-v3";
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const longDate = new Intl.DateTimeFormat("en", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const shortDate = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
});
const today = new Date();
const pad = (value) => String(value).padStart(2, "0");
const dateKey = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const parseDate = (value) => new Date(`${value}T12:00:00`);
const addDays = (value, count) => {
  const date = parseDate(value);
  date.setDate(date.getDate() + count);
  return dateKey(date);
};
const mondayOf = (value) =>
  addDays(value, -((parseDate(value).getDay() + 6) % 7));
const monthStart = (value) => `${value.slice(0, 7)}-01`;
const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
const minutesOf = (time) => {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
};
const timeOf = (minutes) =>
  `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
const formatTime = (time) =>
  new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(
    new Date(`2000-01-01T${time}:00`),
  );
const uid = () => crypto.randomUUID();

function seed() {
  const base = mondayOf(dateKey(today));
  const demoDate = dateKey(today);
  const hasGym = [1, 3, 5].includes(today.getDay());
  return {
    view: "day",
    selected: demoDate,
    theme: "light",
    overrides: hasGym ? { [`gym@${demoDate}`]: { status: "done" } } : {},
    routines: [
      {
        id: "gym",
        title: "Gym",
        time: "08:00",
        duration: 60,
        shortDuration: 20,
        weekdays: [1, 3, 5],
        icon: "♧",
      },
      {
        id: "reading",
        title: "Read a book",
        time: "09:30",
        duration: 30,
        shortDuration: 10,
        weekdays: [2, 4, 6],
        icon: "▤",
      },
      {
        id: "office",
        title: "Office",
        time: "10:00",
        duration: 420,
        shortDuration: null,
        weekdays: [1, 2, 3, 4, 5],
        fixed: true,
        icon: "▣",
      },
    ],
    entries: [
      {
        id: "shower",
        title: "Shower and breakfast",
        date: demoDate,
        time: "09:20",
        duration: 25,
        kind: "task",
        flexible: true,
      },
      {
        id: "read-wed",
        title: "Read a book · short version",
        date: demoDate,
        time: "09:45",
        duration: 10,
        kind: "task",
        flexible: true,
      },
      {
        id: "portfolio",
        title: "Choose portfolio screenshots",
        date: demoDate,
        time: "17:30",
        duration: 60,
        kind: "task",
        flexible: true,
        sourceTask: true,
      },
      {
        id: "mum",
        title: "Call Mum",
        date: demoDate,
        time: null,
        duration: 15,
        kind: "task",
        flexible: true,
      },
      {
        id: "friends",
        title: "Dinner with friends",
        date: demoDate,
        time: "19:00",
        duration: 120,
        kind: "commitment",
        flexible: false,
      },
      {
        id: "portfolio-fri",
        title: "Work on portfolio",
        date: addDays(base, 4),
        time: "17:30",
        duration: 60,
        kind: "task",
        flexible: true,
        sourceTask: true,
      },
      {
        id: "return-parcel",
        title: "Return parcel",
        date: demoDate,
        time: null,
        duration: 20,
        kind: "task",
        flexible: true,
        status: "skipped",
        sourceTask: true,
      },
      {
        id: "course",
        title: "Finish design course",
        date: demoDate,
        time: null,
        duration: 30,
        kind: "task",
        flexible: true,
        effortTotal: 240,
        notes: "Continue with the typography module.",
      },
      {
        id: "course-session",
        parentTaskId: "course",
        title: "Finish design course · session",
        date: demoDate,
        time: "18:30",
        duration: 30,
        kind: "session",
        flexible: true,
        status: "done",
      },
    ],
    taskShelf: [
      "Prepare portfolio",
      "Book dentist appointment",
      "Return parcel",
      "Read saved article",
    ],
  };
}

let state;
try {
  state = JSON.parse(localStorage.getItem(storageKey)) || seed();
} catch {
  state = seed();
}
const persist = () => localStorage.setItem(storageKey, JSON.stringify(state));
const $ = (selector) => document.querySelector(selector);

function occurrences(date) {
  const day = parseDate(date).getDay();
  const generated = state.routines
    .filter((routine) => routine.weekdays.includes(day))
    .map((routine) => ({
      id: `${routine.id}@${date}`,
      routineId: routine.id,
      date,
      title: routine.title,
      time: routine.time,
      duration: routine.duration,
      kind: routine.fixed ? "commitment" : "routine",
      flexible: !routine.fixed,
      ...(state.overrides[`${routine.id}@${date}`] || {}),
    }))
    .filter((entry) => entry.date === date);
  const movedHere = Object.values(state.overrides).filter(
    (entry) =>
      entry.routineId && entry.date === date && !entry.id.endsWith(`@${date}`),
  );
  return [
    ...generated,
    ...movedHere,
    ...state.entries.filter((entry) => entry.date === date),
  ]
    .filter((entry) => !entry.deleted)
    .sort((a, b) => (a.time || "99:99").localeCompare(b.time || "99:99"));
}

function saveEntry(entry) {
  if (entry.routineId)
    state.overrides[entry.id] = { ...state.overrides[entry.id], ...entry };
  else
    state.entries = state.entries.map((item) =>
      item.id === entry.id ? entry : item,
    );
  persist();
  render();
}

function findEntry(id) {
  const date = id.split("@")[1];
  return (
    state.entries.find((item) => item.id === id) ||
    occurrences(state.overrides[id]?.date || date || state.selected).find(
      (item) => item.id === id,
    )
  );
}

function setStatus(id, status) {
  const entry = findEntry(id);
  if (!entry) return;
  saveEntry({
    ...entry,
    status: entry.status === status ? null : status,
    actualMinutes:
      entry.kind === "session" && status === "done"
        ? (entry.actualMinutes ?? entry.duration)
        : entry.actualMinutes,
  });
  toast(status === "done" ? "Marked done" : "Marked skipped");
}

function render() {
  document.documentElement.dataset.theme = state.theme;
  document
    .querySelectorAll("[data-view]")
    .forEach((button) =>
      button.setAttribute(
        "aria-selected",
        String(button.dataset.view === state.view),
      ),
    );
  const selectedDate = parseDate(state.selected);
  const title =
    state.view === "day"
      ? state.selected === dateKey(today)
        ? "Today"
        : longDate.format(selectedDate)
      : state.view === "week"
        ? "This week"
        : state.view === "month"
          ? new Intl.DateTimeFormat("en", {
              month: "long",
              year: "numeric",
            }).format(selectedDate)
          : state.view === "routines"
            ? "Your routines"
            : "Weekly review";
  $("#pageTitle").textContent = title;
  $("#pageSubtitle").textContent =
    state.view === "day"
      ? state.selected === dateKey(today)
        ? `${longDate.format(selectedDate)} · A little room for what matters.`
        : "Your plan for this day."
      : state.view === "week"
        ? `${shortDate.format(parseDate(mondayOf(state.selected)))} – ${shortDate.format(parseDate(addDays(mondayOf(state.selected), 6)))}`
        : state.view === "month"
          ? "Your plans and what actually happened."
          : state.view === "routines"
            ? "The rhythm behind your days."
            : "What worked, what moved, what comes next.";
  $("#dateControls").innerHTML = ["day", "week", "month"].includes(state.view)
    ? '<button data-nav="previous" aria-label="Previous">‹</button><button class="today-button" data-nav="today">Today</button><button data-nav="next" aria-label="Next">›</button>'
    : "";
  $("#content").innerHTML =
    state.view === "day"
      ? renderDay()
      : state.view === "week"
        ? renderWeek()
        : state.view === "month"
          ? renderMonth()
          : state.view === "routines"
            ? renderRoutines()
            : renderReview();
}

function effortProgress(task) {
  const recorded = state.entries
    .filter(
      (entry) => entry.parentTaskId === task.id && entry.status === "done",
    )
    .reduce(
      (total, entry) => total + (entry.actualMinutes ?? entry.duration),
      0,
    );
  return { recorded, remaining: Math.max(0, task.effortTotal - recorded) };
}

function durationLabel(minutes) {
  if (!minutes) return "0m";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours ? `${hours}h` : ""}${hours && rest ? " " : ""}${rest ? `${rest}m` : ""}`;
}

function effortHtml(task) {
  const { recorded, remaining } = effortProgress(task);
  return `<div class="effort-progress"><div class="effort-progress-label"><span>${durationLabel(recorded)} of ~${durationLabel(task.effortTotal)} recorded</span><strong>${remaining ? `~${durationLabel(remaining)} left` : "Estimate reached"}</strong></div><div class="progress-track"><div class="progress-fill" style="width:${Math.min(100, Math.round((recorded / task.effortTotal) * 100))}%"></div></div>${task.notes ? `<p>${escapeHtml(task.notes)}</p>` : ""}<button class="mini-button plan-session" data-action="session" data-id="${escapeHtml(task.id)}">＋ Plan a session</button></div>`;
}

function entryCard(entry, anytime = false) {
  const statusClass = entry.status || "";
  const type =
    entry.kind === "commitment"
      ? "Fixed"
      : entry.kind === "session"
        ? "Session"
        : entry.routineId
          ? "Routine"
          : entry.effortTotal
            ? ""
            : entry.sourceTask
              ? "From tasks"
              : "";
  return `<div class="${anytime ? "anytime-card" : "timeline-card"} ${entry.effortTotal ? "progress-task-card" : ""} ${statusClass}" data-id="${escapeHtml(entry.id)}">
    <button class="check-button" data-action="done" data-id="${escapeHtml(entry.id)}" aria-label="${entry.status === "done" ? "Undo completion of" : "Mark done"} ${escapeHtml(entry.title)}">${entry.status === "done" ? "✓" : ""}</button>
    <div class="card-main"><div class="card-title">${escapeHtml(entry.title)}</div><div class="card-meta">${anytime ? "Anytime" : `${formatTime(entry.time)} · ${entry.duration} min`}${entry.effortTotal ? " · Progress task" : ""}${entry.status === "skipped" ? " · Skipped" : entry.status === "moved" ? " · Moved to tomorrow" : ""}${entry.kind === "session" && entry.status === "done" ? ` · ${entry.actualMinutes ?? entry.duration}m recorded` : ""}</div>${entry.effortTotal ? effortHtml(entry) : ""}</div>
    ${type ? `<span class="chip ${entry.routineId ? "olive" : ""}">${type}</span>` : ""}
    <div class="card-actions"><button class="mini-button" data-action="edit" data-id="${escapeHtml(entry.id)}">Edit</button><button class="mini-button" data-action="skip" data-id="${escapeHtml(entry.id)}">${entry.status === "skipped" ? "Undo" : "Skip"}</button></div></div>`;
}

function renderDaySummary(entries) {
  const done = entries.filter((entry) => entry.status === "done");
  const skipped = entries.filter((entry) => entry.status === "skipped");
  const moved = entries.filter((entry) => entry.status === "moved");
  const open = entries.filter((entry) => !entry.status);
  return `<section class="panel day-summary"><div class="section-head"><div><span class="eyebrow">The day so far</span><h3>${open.length ? `${open.length} still open` : "Everything accounted for"}</h3></div>${state.selected === dateKey(today) ? '<button class="button secondary" data-action="evening">Review today</button>' : ""}</div><div class="summary-counts"><span><strong>${done.length}</strong> done</span><span><strong>${open.length}</strong> open</span><span><strong>${skipped.length}</strong> skipped</span>${moved.length ? `<span><strong>${moved.length}</strong> moved</span>` : ""}</div><p class="note">${
    open.length
      ? `Still on your page: ${open
          .slice(0, 3)
          .map((entry) => escapeHtml(entry.title))
          .join(", ")}${open.length > 3 ? "…" : ""}.`
      : "Your planned items have all been resolved."
  }${skipped.length ? ` Skipped: ${skipped.map((entry) => escapeHtml(entry.title)).join(", ")}.` : ""}</p></section>`;
}

function renderDay() {
  const entries = occurrences(state.selected);
  const timed = entries.filter((entry) => entry.time);
  const anytime = entries.filter((entry) => !entry.time);
  const next = timed.find((entry) => !entry.status);
  const done = entries.filter((entry) => entry.status === "done").length;
  return `<div class="day-grid"><div><div class="section-head"><div><h2>Your day</h2><p>${done} of ${entries.length} complete</p></div><button class="button secondary" data-action="add">＋ ${state.selected === dateKey(today) ? "Add to today" : "Add to this day"}</button></div>
    <div class="timeline">${timed.length ? timed.map((entry) => `<div class="timeline-row"><div class="time-label">${formatTime(entry.time)}</div>${entryCard(entry)}</div>`).join("") : '<div class="empty">A fresh page. Add your first plan for this day.</div>'}</div>
    <div class="section-head" style="margin-top:28px"><div><h2>Anytime today</h2><p>Things that need a place in your day, not a precise hour.</p></div><button class="button ghost" data-action="add-anytime">＋ Add</button></div>
    <div class="anytime-list">${anytime.length ? anytime.map((entry) => entryCard(entry, true)).join("") : '<div class="empty">Nothing here yet.</div>'}</div>${renderDaySummary(entries)}</div>
    <aside class="sidebar-stack"><section class="panel now-card"><span class="eyebrow">${state.selected === dateKey(today) ? "Right now" : "First planned"}</span><div class="now-title">${next ? escapeHtml(next.title) : "Your time is yours"}</div><p>${next ? `${formatTime(next.time)} · ${next.duration} minutes${next.kind === "commitment" ? " · fixed" : ""}` : "All planned blocks are complete or skipped."}</p><div class="button-row">${next ? `<button class="button primary" data-action="done" data-id="${escapeHtml(next.id)}">Mark done</button> <button class="button secondary" data-action="edit" data-id="${escapeHtml(next.id)}">Move or shorten</button>` : ""}</div></section>
    ${
      state.entries.some(
        (entry) => entry.effortTotal && entry.status !== "done",
      )
        ? `<section class="panel"><div class="section-head"><h3>Tasks in progress</h3></div>${state.entries
            .filter((entry) => entry.effortTotal && entry.status !== "done")
            .map(
              (entry) =>
                `<div class="progress-shelf-item"><strong>${escapeHtml(entry.title)}</strong><span>${durationLabel(effortProgress(entry).recorded)} / ~${durationLabel(entry.effortTotal)}</span><button class="mini-button" data-action="session" data-id="${escapeHtml(entry.id)}">＋ Plan a session</button></div>`,
            )
            .join("")}</section>`
        : ""
    }
    <section class="panel soft"><div class="section-head"><h3>Plans changed?</h3></div><p class="note">Shift the flexible parts of this day. You can preview every new time first.</p><button class="button secondary" data-action="adjust">Adjust today</button></section>${state.selected === dateKey(today) ? '<section class="panel evening-card"><span class="eyebrow">When you are ready</span><h3>Close today. Shape tomorrow.</h3><p class="note">Check what happened, carry what matters, and add urgent work around your usual routine.</p><button class="button primary" data-action="evening">Review & plan tomorrow</button></section>' : ""}</aside></div>`;
}

function renderWeek() {
  const start = mondayOf(state.selected);
  return `<div class="section-head"><div><h2>Your week</h2><p>Select a day to open it. Move individual sessions from the day view.</p></div><button class="button secondary" data-action="add">＋ Add a block</button></div>
    <div class="week-grid">${Array.from({ length: 7 }, (_, index) => {
      const date = addDays(start, index);
      const entries = occurrences(date);
      return `<div class="week-day ${date === state.selected ? "selected" : ""}" data-day="${date}"><div class="week-day-head">${weekdays[parseDate(date).getDay()]}<small>${shortDate.format(parseDate(date))}</small></div>${entries
        .filter((entry) => entry.time)
        .map(
          (entry) =>
            `<button class="week-item ${entry.status || ""}" data-action="open-day" data-date="${date}"><strong>${escapeHtml(entry.title)}</strong><small>${formatTime(entry.time)}</small></button>`,
        )
        .join(
          "",
        )}<button class="week-add" data-action="add-day" data-date="${date}" aria-label="Add to ${date}">＋</button></div>`;
    }).join("")}</div>`;
}

function renderMonth() {
  const first = monthStart(state.selected);
  const offset = (parseDate(first).getDay() + 6) % 7;
  const start = addDays(first, -offset);
  return `<div class="section-head"><div><h2>The month at a glance</h2><p>Select a date to open its daily plan.</p></div><button class="button secondary" data-action="add">＋ Add to plan</button></div><div class="month-grid">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => `<div class="month-label">${day}</div>`).join("")}${Array.from(
    { length: 42 },
    (_, index) => {
      const date = addDays(start, index);
      const entries = occurrences(date);
      const done = entries.filter((entry) => entry.status === "done").length;
      return `<button class="month-cell ${date.slice(0, 7) !== first.slice(0, 7) ? "outside" : ""} ${date === state.selected ? "selected" : ""}" data-action="open-day" data-date="${date}"><span class="day-number">${parseDate(date).getDate()}</span><div>${entries
        .slice(0, 5)
        .map(
          (entry) =>
            `<span class="month-dot" title="${escapeHtml(entry.title)}"></span>`,
        )
        .join(
          "",
        )}</div>${entries.length ? `<span class="month-count">${done}/${entries.length} done</span>` : ""}</button>`;
    },
  ).join("")}</div>`;
}

function renderRoutines() {
  return `<div class="section-head"><div><h2>Repeat what matters</h2><p>Changes to a routine shape future days. Edit a single day from its timeline.</p></div><button class="button primary" data-action="new-routine">＋ New routine</button></div><div class="routine-list">${state.routines.map((routine) => `<div class="routine-card"><div class="routine-icon">${routine.icon || "✦"}</div><div class="card-main"><strong>${escapeHtml(routine.title)}</strong><p>${routine.weekdays.map((day) => weekdays[day]).join(", ")} · ${formatTime(routine.time)} · ${routine.duration} min${routine.shortDuration ? ` · short version ${routine.shortDuration} min` : ""}</p></div><span class="chip ${routine.fixed ? "" : "olive"}">${routine.fixed ? "Fixed" : "Flexible"}</span><button class="mini-button" data-action="remove-routine" data-id="${escapeHtml(routine.id)}">Remove</button></div>`).join("")}</div>`;
}

function renderReview() {
  const start = mondayOf(state.selected);
  const weekEntries = Array.from({ length: 7 }, (_, index) =>
    occurrences(addDays(start, index)),
  ).flat();
  const unfinished = weekEntries.filter(
    (entry) => !entry.status && entry.date < dateKey(today),
  );
  return `<div class="review-grid"><section class="panel"><span class="eyebrow">This week</span><h2 style="margin:8px 0 18px">The work you did</h2><p><strong>${weekEntries.filter((entry) => entry.status === "done").length}</strong> completed blocks · <strong>${weekEntries.filter((entry) => entry.status === "skipped").length}</strong> skipped</p><p class="note">Your history stays honest when you move or skip a session.</p></section><section class="panel"><span class="eyebrow">Clear the page</span><h2 style="margin:8px 0">Unfinished plans</h2><p class="note">Choose what to keep. A recurring routine will appear on its next planned day.</p><div class="review-list">${
    unfinished.length
      ? unfinished
          .slice(0, 12)
          .map(
            (entry) =>
              `<div class="review-item"><div class="card-main"><strong>${escapeHtml(entry.title)}</strong><div class="card-meta">${shortDate.format(parseDate(entry.date))}</div></div><button class="mini-button" data-action="done" data-id="${escapeHtml(entry.id)}">Done</button><button class="mini-button" data-action="skip" data-id="${escapeHtml(entry.id)}">Skip</button></div>`,
          )
          .join("")
      : '<div class="empty">All clear for this week.</div>'
  }</div></section></div>`;
}

let eveningDraft = null;
function openEvening() {
  eveningDraft = { step: "review", carry: new Set(), additions: [], times: {} };
  renderEvening();
  $("#eveningDialog").showModal();
}

function renderEvening() {
  const tomorrow = addDays(dateKey(today), 1);
  const reviewing = eveningDraft.step === "review";
  $("#eveningTitle").textContent = reviewing ? "Review today" : "Plan tomorrow";
  $("#reviewStep").classList.toggle("current", reviewing);
  $("#planStep").classList.toggle("current", !reviewing);
  const content = $("#eveningContent");
  if (reviewing) {
    const entries = occurrences(dateKey(today));
    const done = entries.filter((entry) => entry.status === "done");
    const skipped = entries.filter((entry) => entry.status === "skipped");
    const open = entries.filter((entry) => !entry.status);
    const remaining = [...open, ...skipped].filter(
      (entry) => !entry.effortTotal,
    );
    content.innerHTML = `<p class="dialog-copy">A clear picture of ${longDate.format(today)}. Carry a one-off task into tomorrow or leave it on today's record.</p><div class="summary-counts evening-counts"><span><strong>${done.length}</strong> done</span><span><strong>${open.length}</strong> open</span><span><strong>${skipped.length}</strong> skipped</span></div><div class="evening-section"><h3>Completed</h3><p class="note">${done.length ? done.map((entry) => escapeHtml(entry.title)).join(" · ") : "Nothing marked done yet."}</p></div><div class="evening-section"><h3>Still to decide</h3>${remaining.length ? remaining.map((entry) => `<div class="evening-item"><div class="card-main"><strong>${escapeHtml(entry.title)}</strong><div class="card-meta">${entry.status === "skipped" ? "Skipped" : "Open"}${entry.routineId ? " · returns on its routine" : ""}</div></div><div class="evening-item-actions"><button class="mini-button" data-evening="done" data-id="${escapeHtml(entry.id)}">Done</button><button class="mini-button" data-evening="skip" data-id="${escapeHtml(entry.id)}">Skip</button>${!entry.routineId && entry.kind !== "commitment" ? `<button class="button ${eveningDraft.carry.has(entry.id) ? "primary" : "secondary"}" data-evening="carry" data-id="${escapeHtml(entry.id)}">${eveningDraft.carry.has(entry.id) ? "Carrying" : "Carry"}</button>` : ""}</div></div>`).join("") : '<p class="note">Everything on your page has been resolved.</p>'}</div><div class="dialog-actions"><button class="button secondary close-dialog" type="button">Close</button><button class="button primary" data-evening="next" type="button">Plan tomorrow</button></div>`;
    return;
  }
  const scheduled = occurrences(tomorrow);
  const carried = [...eveningDraft.carry]
    .map(findEntry)
    .filter(Boolean)
    .map((entry) => ({
      ...entry,
      date: tomorrow,
      status: null,
      carried: true,
    }));
  const items = [...scheduled, ...carried, ...eveningDraft.additions];
  content.innerHTML = `<p class="dialog-copy">${longDate.format(parseDate(tomorrow))}. Your repeating items are already here. Set tomorrow's times and add anything urgent.</p><div class="tomorrow-list">${items.map((entry) => `<div class="tomorrow-item"><div class="card-main"><strong>${escapeHtml(entry.title)}</strong><div class="card-meta">${entry.carried ? "Carried from today" : entry.routineId ? "Usual routine" : entry.urgent ? "Urgent" : entry.sourceTask ? "From tasks" : "One-off task"}${entry.kind === "commitment" ? " · fixed" : ""}</div></div><label>Time<input class="tomorrow-time" type="time" data-id="${escapeHtml(entry.id)}" value="${escapeHtml(eveningDraft.times[entry.id] ?? entry.time ?? "")}" /></label></div>`).join("")}</div><form id="quickTomorrowForm" class="quick-form"><h3>Add something for tomorrow</h3><label>Pick from Little List<select name="existingTask"><option value="">Choose a task</option>${state.taskShelf.map((task) => `<option>${escapeHtml(task)}</option>`).join("")}</select></label><label>Or write a new task<input name="title" maxlength="100" placeholder="e.g. Send the urgent form" /></label><div class="form-grid"><label>Time, if needed<input name="time" type="time" /></label><label>Minutes<input name="duration" type="number" min="5" max="720" step="5" value="30" required /></label></div><label class="checkline"><input name="urgent" type="checkbox" /> Urgent</label><button class="button secondary" type="submit">＋ Add to tomorrow</button></form><div class="dialog-actions"><button class="button secondary" data-evening="back" type="button">Back to review</button><button class="button primary" data-evening="save" type="button">Save tomorrow's plan</button></div>`;
  content
    .querySelector("#quickTomorrowForm .checkline")
    .insertAdjacentHTML(
      "beforebegin",
      '<label>Estimated effort in hours <span class="optional">optional</span><input name="effortHours" type="number" min="0.25" max="1000" step="0.25" placeholder="e.g. 4" /></label>',
    );
}

function syncEditorFields() {
  const form = $("#editorForm");
  const kind = form.elements.parentTaskId.value
    ? "session"
    : form.elements.kind.value;
  form.querySelector(".editor-existing").hidden = kind === "session";
  form.querySelector(".kind-field").hidden =
    kind === "session" || form.dataset.routineOccurrence === "true";
  form.querySelector(".effort-field").hidden = kind !== "task";
  form.querySelector(".notes-field").hidden = kind === "session";
  form.querySelector(".actual-field").hidden =
    kind !== "session" || !form.elements.id.value;
  form.querySelector(".flexible-field").hidden = kind === "commitment";
  if (kind === "commitment") form.elements.flexible.checked = false;
}

function openEditor(entry = null, date = state.selected, parent = null) {
  const form = $("#editorForm");
  form.reset();
  form.dataset.routineOccurrence = String(Boolean(entry?.routineId));
  form.elements.id.value = entry?.id || "";
  form.elements.parentTaskId.value = entry?.parentTaskId || parent?.id || "";
  form.elements.title.value =
    entry?.title || (parent ? `${parent.title} · session` : "");
  form.elements.existingTask.value = "";
  form.elements.date.value = entry?.date || date;
  form.elements.time.value = entry?.time || (parent ? "09:00" : "");
  form.elements.duration.value = entry?.duration || 30;
  form.elements.kind.value =
    entry?.kind === "session" ? "task" : entry?.kind || "task";
  form.elements.effortHours.value = entry?.effortTotal
    ? entry.effortTotal / 60
    : "";
  form.elements.actualMinutes.value = entry?.actualMinutes || "";
  form.elements.notes.value = entry?.notes || "";
  form.elements.flexible.checked = entry?.flexible ?? true;
  syncEditorFields();
  $("#editorTitle").textContent = parent
    ? "Plan a session"
    : entry
      ? "Edit this block"
      : "Add to your plan";
  form.querySelector('button[type="submit"]').textContent = parent
    ? "Schedule session"
    : entry?.kind === "session"
      ? "Save session"
      : "Save to plan";
  $("#editorDialog").showModal();
}

function toast(message) {
  document.querySelector(".toast")?.remove();
  const element = document.createElement("div");
  element.className = "toast";
  element.role = "status";
  element.textContent = message;
  document.body.append(element);
  setTimeout(() => element.remove(), 3000);
}

let adjustment = 15;
function adjustmentEntries() {
  const entries = occurrences(state.selected).filter(
    (entry) => entry.time && entry.flexible && !entry.status,
  );
  const occupied = occurrences(state.selected)
    .filter((entry) => entry.time && !entry.flexible)
    .map((entry) => ({
      start: minutesOf(entry.time),
      end: minutesOf(entry.time) + entry.duration,
    }));
  return entries.map((entry) => {
    let start = minutesOf(entry.time) + adjustment;
    let conflict = occupied.find(
      (block) => start < block.end && start + entry.duration > block.start,
    );
    while (conflict) {
      start = conflict.end;
      conflict = occupied.find(
        (block) => start < block.end && start + entry.duration > block.start,
      );
    }
    occupied.push({ start, end: start + entry.duration });
    return { entry, newTime: timeOf(start) };
  });
}
function renderAdjustment() {
  const proposed = adjustmentEntries();
  $("#adjustPreview").innerHTML = proposed.length
    ? proposed
        .map(
          ({ entry, newTime }) =>
            `<div class="preview-row"><span>${escapeHtml(entry.title)}</span><strong>${formatTime(entry.time)} → ${formatTime(newTime)}</strong></div>`,
        )
        .join("")
    : '<div class="empty">No flexible blocks left to move.</div>';
  $("#applyAdjustment").disabled = !proposed.length;
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  if (button.classList.contains("close-dialog")) {
    button.closest("dialog").close();
    return;
  }
  if (button.dataset.evening) {
    const action = button.dataset.evening;
    if (action === "next" || action === "back") {
      eveningDraft.step = action === "next" ? "plan" : "review";
      renderEvening();
      return;
    }
    if (action === "carry") {
      if (eveningDraft.carry.has(button.dataset.id))
        eveningDraft.carry.delete(button.dataset.id);
      else eveningDraft.carry.add(button.dataset.id);
      renderEvening();
      return;
    }
    if (action === "done" || action === "skip") {
      setStatus(button.dataset.id, action);
      eveningDraft.carry.delete(button.dataset.id);
      renderEvening();
      return;
    }
    if (action === "save") {
      const tomorrow = addDays(dateKey(today), 1);
      for (const [id, time] of Object.entries(eveningDraft.times)) {
        const entry = occurrences(tomorrow).find((item) => item.id === id);
        if (entry) saveEntry({ ...entry, time: time || null });
      }
      for (const id of eveningDraft.carry) {
        const entry = findEntry(id);
        if (!entry) continue;
        if (!entry.status) saveEntry({ ...entry, status: "moved" });
        state.entries.push({
          ...entry,
          id: uid(),
          date: tomorrow,
          time: eveningDraft.times[id] || null,
          status: null,
          carriedFrom: id,
        });
      }
      for (const entry of eveningDraft.additions) {
        const time = eveningDraft.times[entry.id] ?? entry.time;
        state.entries.push({ ...entry, time: entry.effortTotal ? null : time });
        if (entry.effortTotal && time)
          state.entries.push({
            id: uid(),
            parentTaskId: entry.id,
            title: `${entry.title} · session`,
            date: tomorrow,
            time,
            duration: entry.duration,
            kind: "session",
            flexible: true,
          });
      }
      persist();
      state.selected = tomorrow;
      state.view = "day";
      render();
      $("#eveningDialog").close();
      toast("Tomorrow's plan is ready");
      return;
    }
  }
  if (button.dataset.view) {
    state.view = button.dataset.view;
    persist();
    render();
    return;
  }
  if (button.dataset.nav) {
    const offset = state.view === "day" ? 1 : state.view === "week" ? 7 : 0;
    state.selected =
      button.dataset.nav === "today"
        ? dateKey(today)
        : state.view === "month"
          ? (() => {
              const date = parseDate(state.selected);
              date.setMonth(
                date.getMonth() + (button.dataset.nav === "next" ? 1 : -1),
              );
              return dateKey(date);
            })()
          : addDays(
              state.selected,
              button.dataset.nav === "next" ? offset : -offset,
            );
    persist();
    render();
    return;
  }
  const action = button.dataset.action;
  if (action === "done" || action === "skip") {
    setStatus(button.dataset.id, action);
    return;
  }
  if (action === "edit") {
    openEditor(findEntry(button.dataset.id));
    return;
  }
  if (action === "session") {
    const parent = findEntry(button.dataset.id);
    if (parent) openEditor(null, state.selected, parent);
    return;
  }
  if (action === "add" || action === "add-anytime" || action === "add-day") {
    openEditor(null, button.dataset.date || state.selected);
    return;
  }
  if (action === "open-day") {
    state.selected = button.dataset.date;
    state.view = "day";
    persist();
    render();
    return;
  }
  if (action === "new-routine") {
    $("#routineForm").reset();
    $("#routineDialog").showModal();
    return;
  }
  if (action === "evening") {
    openEvening();
    return;
  }
  if (action === "remove-routine") {
    state.routines = state.routines.filter(
      (item) => item.id !== button.dataset.id,
    );
    persist();
    render();
    toast("Routine removed");
    return;
  }
  if (action === "adjust") {
    adjustment = 15;
    document
      .querySelectorAll(".choice")
      .forEach((item) =>
        item.classList.toggle("active", item.dataset.shift === "15"),
      );
    renderAdjustment();
    $("#adjustDialog").showModal();
    return;
  }
  if (button.dataset.shift) {
    adjustment = Number(button.dataset.shift);
    document
      .querySelectorAll(".choice")
      .forEach((item) => item.classList.toggle("active", item === button));
    renderAdjustment();
    return;
  }
});

$("#eveningDialog").addEventListener("change", (event) => {
  if (event.target.classList.contains("tomorrow-time"))
    eveningDraft.times[event.target.dataset.id] = event.target.value;
  if (event.target.name === "existingTask" && event.target.value)
    event.target.form.elements.title.value = event.target.value;
});

$("#eveningDialog").addEventListener("submit", (event) => {
  if (event.target.id !== "quickTomorrowForm") return;
  event.preventDefault();
  const data = new FormData(event.target);
  const title = String(
    data.get("title") || data.get("existingTask") || "",
  ).trim();
  if (!title) {
    toast("Add a task name first");
    return;
  }
  eveningDraft.additions.push({
    id: uid(),
    title,
    date: addDays(dateKey(today), 1),
    time: String(data.get("time")) || null,
    duration: Number(data.get("duration")),
    kind: "task",
    effortTotal: data.get("effortHours")
      ? Math.round(Number(data.get("effortHours")) * 60)
      : null,
    flexible: true,
    sourceTask: Boolean(data.get("existingTask")),
    urgent: data.has("urgent"),
  });
  renderEvening();
  toast("Added to tomorrow's draft");
});

$("#editorForm").elements.existingTask.addEventListener("change", (event) => {
  if (event.target.value)
    $("#editorForm").elements.title.value = event.target.value;
});

$("#editorForm").elements.kind.addEventListener("change", (event) => {
  if (event.target.value === "routine" && !$("#editorForm").elements.id.value) {
    const title = $("#editorForm").elements.title.value;
    $("#editorDialog").close();
    $("#routineForm").reset();
    $("#routineForm").elements.title.value = title;
    $("#routineDialog").showModal();
    return;
  }
  syncEditorFields();
});

$("#editorForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const id = data.get("id");
  const existing = id ? findEntry(id) : null;
  const kind = data.get("parentTaskId") ? "session" : String(data.get("kind"));
  const effortTotal =
    kind === "task" && data.get("effortHours")
      ? Math.round(Number(data.get("effortHours")) * 60)
      : null;
  const plannedTime = String(data.get("time")) || null;
  const entry = {
    ...existing,
    id: id || uid(),
    title: String(data.get("title")).trim(),
    date: String(data.get("date")),
    time: effortTotal ? null : plannedTime,
    duration: Number(data.get("duration")) || 30,
    kind,
    flexible: kind === "commitment" ? false : data.has("flexible"),
    sourceTask: existing?.sourceTask || Boolean(data.get("existingTask")),
    parentTaskId: String(data.get("parentTaskId")) || undefined,
    effortTotal,
    notes: String(data.get("notes") || "").trim(),
    actualMinutes:
      kind === "session" && data.get("actualMinutes")
        ? Number(data.get("actualMinutes"))
        : existing?.actualMinutes,
  };
  if (!entry.title) return;
  if (existing) saveEntry(entry);
  else {
    state.entries.push(entry);
    persist();
    render();
  }
  if (effortTotal && plannedTime) {
    state.entries.push({
      id: uid(),
      parentTaskId: entry.id,
      title: `${entry.title} · session`,
      date: entry.date,
      time: plannedTime,
      duration: entry.duration,
      kind: "session",
      flexible: true,
    });
    persist();
    render();
  }
  form.closest("dialog").close();
  toast(existing ? "Plan updated" : "Added to plan");
});

$("#routineForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const days = data.getAll("weekday").map(Number);
  if (!days.length) {
    toast("Choose at least one day");
    return;
  }
  state.routines.push({
    id: uid(),
    title: String(data.get("title")).trim(),
    time: String(data.get("time")),
    duration: Number(data.get("duration")),
    shortDuration: Number(data.get("shortDuration")) || null,
    weekdays: days,
    icon: "✦",
  });
  persist();
  render();
  form.closest("dialog").close();
  toast("Routine created");
});

$("#applyAdjustment").addEventListener("click", () => {
  for (const { entry, newTime } of adjustmentEntries())
    saveEntry({ ...entry, time: newTime });
  $("#adjustDialog").close();
  toast("Today adjusted");
});

$("#themeButton").addEventListener("click", () => {
  state.theme = state.theme === "light" ? "dark" : "light";
  persist();
  render();
});
$("#resetButton").addEventListener("click", () => {
  state = seed();
  persist();
  render();
  toast("Demo reset");
});
render();
