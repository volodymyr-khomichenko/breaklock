/* global chrome */
import { FOCUS_EXTENSION_MINUTES, formatRemaining, normalizeHost } from "./cycle.js";
import { progressPercent, unlockLabel } from "./break-sets.js";
import { addHostRow, commitHostEnter, removeHostRow, rowHasRemove, rowsForSaved } from "./hosts.js";
import { mountPresets } from "./presets-popup.js";

const phaseEl = document.querySelector("#phase");
const timeEl = document.querySelector("#time");
const toggleEl = document.querySelector("#toggle");
const hintEl = document.querySelector("#hint");
const setupEl = document.querySelector("#setup");
const workEl = document.querySelector("#work");
const breakEl = document.querySelector("#break");
const hostsEl = document.querySelector("#hosts");
const hostErrorEl = document.querySelector("#host-error");
const addHostEl = document.querySelector("#add-host");
const minutesEl = document.querySelector("#minutes");
const choiceEl = document.querySelector("#choice");
const openAppEl = document.querySelector("#open-app");
const timerEl = document.querySelector("#timer");
const progressEl = document.querySelector("#progress");
const barEl = document.querySelector("#progress-bar");
const endEl = document.querySelector("#end");
const endLabelEl = document.querySelector("#end-label");
const endTimeEl = document.querySelector("#end-time");
const extendEl = document.querySelector("#extend-focus");
const sloganEl = document.querySelector("#slogan");
const hostCountEl = document.querySelector("#host-count");
const nextEl = document.querySelector("#next");
const nextLabelEl = document.querySelector("#next-label");
const steppers = ["work-dec", "work-inc", "break-dec", "break-inc"].map((id) =>
  document.querySelector(`#${id}`),
);

let state = null;
let dirty = false;
let asking = false;
let extending = false;
let extensionAttempt = 0;

let renderingHosts = false;
let invalidHostDrafts = null;

function hostList() {
  return [...hostsEl.querySelectorAll("input")].map((input) => input.value);
}

function validateHosts() {
  const values = hostList();
  let invalid = false;
  for (const input of hostsEl.querySelectorAll("input")) {
    const bad = input.value.trim() !== "" && !normalizeHost(input.value);
    input.setAttribute("aria-invalid", String(bad));
    if (bad) invalid = true;
  }
  invalidHostDrafts = invalid ? values : null;
  hostErrorEl.hidden = !invalid;
  return !invalid;
}

function renderHosts(values) {
  const locked = state?.phase === "break";
  renderingHosts = true;
  hostsEl.replaceChildren();
  values.forEach((value, index) => {
    const row = document.createElement("div");
    row.className = "host";
    const input = document.createElement("input");
    input.type = "text";
    input.placeholder = "spotify.com";
    input.spellcheck = false;
    input.autocomplete = "off";
    input.value = value;
    input.disabled = locked;
    input.setAttribute("aria-label", `Allowed site ${index + 1}`);
    input.setAttribute("aria-describedby", "host-error");
    if (invalidHostDrafts && value.trim() && !normalizeHost(value)) input.setAttribute("aria-invalid", "true");
    input.addEventListener("blur", () => {
      if (renderingHosts) return;
      pushSettings();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      if (!validateHosts()) return;
      const result = commitHostEnter(hostList(), index);
      renderHosts(result.drafts);
      hostsEl.querySelectorAll("input")[result.focus]?.focus();
      pushSettings();
    });
    row.append(input);
    if (rowHasRemove(value)) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";
      remove.setAttribute("aria-label", "Remove site");
      remove.disabled = locked;
      remove.addEventListener("click", () => {
        const result = removeHostRow(hostList(), index);
        renderHosts(result.drafts);
        pushSettings();
      });
      row.append(remove);
    }
    hostsEl.append(row);
  });
  const hasEmpty = values.some((value) => value.trim() === "");
  addHostEl.disabled = locked || (!hasEmpty && values.length >= 5);
  renderingHosts = false;
}

function hint() {
  if (!state) return "";
  if (state.phase === "break") {
    return state.breakSet?.subtitle
      || (state.allowHosts?.length
        ? `Closed, except ${state.allowHosts.join(", ")}.`
        : "Tabs stay closed until the time is up.");
  }
  if (state.phase === "work") {
    return dirty ? "The new time starts with the next block." : "Protect your time from distractions.";
  }
  return `${state.workMinutes} minutes of focus. ${state.breakMinutes} minutes of recovery.`;
}

function paint() {
  if (!state) return;
  const locked = state.phase === "break";
  const running = state.phase !== "off";
  phaseEl.textContent = state.phase === "work" ? "Focus session" : locked ? "Break" : "Ready to focus";
  const ms =
    state.phase === "off" || state.endsAt == null
      ? state.workMinutes * 60000
      : state.endsAt - Date.now();
  timeEl.textContent = formatRemaining(ms);
  timerEl.classList.toggle("live", running);
  const duration = locked ? state.breakMinutes : state.workMinutes + (state.focusExtended ? FOCUS_EXTENSION_MINUTES : 0);
  progressEl.hidden = !running;
  if (running && state.endsAt != null) barEl.style.width = `${progressPercent(duration, state.endsAt, Date.now())}%`;
  endEl.hidden = !running || state.endsAt == null;
  endLabelEl.textContent = locked ? "Screen unlocks at" : "Next break at";
  if (state.endsAt != null) endTimeEl.textContent = unlockLabel(state.endsAt, Date.now());
  extendEl.hidden = state.phase !== "work" || state.focusExtended || asking;
  extendEl.disabled = extending || ms <= 0;
  sloganEl.textContent =
    state.phase === "work"
      ? "One task. Full attention."
      : locked
        ? state.breakSet?.slogan || ""
        : "Make time for deep work.";
  minutesEl.hidden = running;
  nextEl.hidden = state.phase !== "work";
  nextLabelEl.textContent = `${state.breakMinutes}-minute break`;
  hostCountEl.textContent = `Allowed websites (${state.allowHosts?.length || 0})`;
  toggleEl.textContent = state.phase === "off" ? "Start session" : locked ? "Locked" : "Stop session";
  toggleEl.disabled = locked;
  toggleEl.classList.toggle("primary", state.phase === "off");
  toggleEl.classList.toggle("secondary", state.phase !== "off");
  const setupPending = state.phase === "off" && Boolean(state.setupRequiredVersion);
  document.querySelector("#presets").hidden = running || setupPending;
  document.querySelector("#reminder-settings").hidden = setupPending;
  document.querySelector("#open-statistics").hidden = setupPending;
  setupEl.hidden = !setupPending;
  toggleEl.hidden = setupPending || (asking && state.phase === "work");
  choiceEl.hidden = !(asking && state.phase === "work");
  for (const button of steppers) button.disabled = locked;
  workEl.disabled = locked;
  breakEl.disabled = locked;
  if (document.activeElement !== workEl) workEl.value = String(state.workMinutes);
  if (document.activeElement !== breakEl) breakEl.value = String(state.breakMinutes);
  if (!hostsEl.contains(document.activeElement)) {
    renderHosts(invalidHostDrafts ?? rowsForSaved(state.allowHosts));
  } else {
    addHostEl.disabled = locked || hostList().length >= 5;
    for (const input of hostsEl.querySelectorAll("input, button")) input.disabled = locked;
  }
  hintEl.textContent = hint();
}

async function call(message) {
  const attempt = extensionAttempt;
  const next = await chrome.runtime.sendMessage(message);
  if (attempt !== extensionAttempt || !next || next.error) return;
  showState(next);
}

function showState(next) {
  if (state && next.phase === "break" && !next.breakSet && state.breakSet) next.breakSet = state.breakSet;
  if (state && next.phase !== state.phase) {
    dirty = false;
    asking = false;
  }
  state = next;
  paint();
}

extendEl.addEventListener("click", async () => {
  if (extending || !state || state.phase !== "work" || state.focusExtended || asking) return;
  extending = true;
  extensionAttempt += 1;
  paint();
  try {
    await call({ type: "extend-focus", endsAt: state.endsAt });
  } catch {
    // A subsequent poll will refresh the timer if the worker disconnected.
  } finally {
    extending = false;
    paint();
  }
});

mountPresets(showState);

const reminderEl = document.querySelector("#reminder-mode");
async function reminderPreference(type, mode) {
  try {
    const result = await chrome.runtime.sendMessage({ type, mode });
    if (result?.mode) reminderEl.value = result.mode;
  } catch {
    /* Keep the timer usable if the worker cannot store the preference. */
  }
  reminderEl.disabled = false;
}
reminderEl.addEventListener("change", () => {
  reminderEl.disabled = true;
  void reminderPreference("reminder-set", reminderEl.value);
});
void reminderPreference("reminder-get");

toggleEl.addEventListener("click", () => {
  if (!state || state.phase === "break") return;
  if (state.phase === "work") {
    asking = true;
    paint();
    return;
  }
  if (!state.setupRequiredVersion) call({ type: "enable" });
});

document.querySelector("#acknowledge-setup").addEventListener("click", () => {
  if (state?.phase === "off" && state.setupRequiredVersion) {
    call({ type: "acknowledge-setup", version: state.setupRequiredVersion });
  }
});

openAppEl.addEventListener("click", () => {
  void chrome.runtime.sendMessage({ type: "open-app" });
});

document.querySelector("#open-statistics").addEventListener("click", () => {
  void chrome.tabs.create({ url: chrome.runtime.getURL("statistics.html") });
});

document.querySelector("#take-break").addEventListener("click", () => {
  asking = false;
  call({ type: "disable", takeBreak: true });
});

document.querySelector("#just-off").addEventListener("click", () => {
  asking = false;
  call({ type: "disable", takeBreak: false });
});

function pushSettings() {
  if (!state || state.phase === "break") return;
  const workRaw = workEl.value.trim();
  const breakRaw = breakEl.value.trim();
  if (workRaw === "" || breakRaw === "") return;
  if (state.phase === "work") dirty = true;
  call({
    type: "settings",
    workMinutes: Number(workRaw),
    breakMinutes: Number(breakRaw),
    ...(validateHosts() ? { allowHosts: hostList() } : {}),
  });
}

function bindDraft(input) {
  input.addEventListener("input", () => {
    const raw = input.value.trim();
    if (raw === "") return;
    const max = Number(input.max);
    if (Number(raw) > max) input.value = String(max);
    if (Number(input.value) < Number(input.min)) return;
    pushSettings();
  });
  input.addEventListener("blur", () => {
    if (input.value.trim() === "" && state) {
      input.value = String(input === workEl ? state.workMinutes : state.breakMinutes);
      return;
    }
    pushSettings();
  });
}

bindDraft(workEl);
bindDraft(breakEl);

addHostEl.addEventListener("click", () => {
  const result = addHostRow(hostList());
  if (result.added) renderHosts(result.drafts);
  hostsEl.querySelectorAll("input")[result.focus]?.focus();
});

function step(input, delta) {
  const next = Number(input.value || 0) + delta;
  input.value = String(next);
  if (Number(input.value) < Number(input.min)) input.value = input.min;
  pushSettings();
}

document.querySelector("#work-dec").addEventListener("click", () => step(workEl, -1));
document.querySelector("#work-inc").addEventListener("click", () => step(workEl, 1));
document.querySelector("#break-dec").addEventListener("click", () => step(breakEl, -1));
document.querySelector("#break-inc").addEventListener("click", () => step(breakEl, 1));

call({ type: "get" });
setInterval(() => {
  if (state && state.phase !== "off") paint();
}, 250);
setInterval(() => {
  if (!extending) call({ type: "get" });
}, 1000);
