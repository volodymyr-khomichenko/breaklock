/* global chrome */
import { clampMinutes, FOCUS_EXTENSION_MINUTES, formatRemaining } from "./cycle.js";
import { progressPercent, unlockLabel } from "./break-sets.js";
import { CUSTOM_PRESET_ID, presetLabel, presetOptions } from "./presets.js";
import { bindPopupFooter, popupFooterMarkup } from "./popup-footer.js";

const footer = document.querySelector("#popup-links");
const { version } = chrome.runtime.getManifest();
footer.innerHTML = popupFooterMarkup(version);
bindPopupFooter(footer, version, {
  async read(key) { return (await chrome.storage.local.get(key))[key] === true; },
  async write(key) { return chrome.storage.local.set({ [key]: true }); },
});

const phaseEl = document.querySelector("#phase");
const timeEl = document.querySelector("#time");
const toggleEl = document.querySelector("#toggle");
const hintEl = document.querySelector("#hint");
const setupEl = document.querySelector("#setup");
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
const nextEl = document.querySelector("#next");
const nextLabelEl = document.querySelector("#next-label");
const minutesSection = document.querySelector("#minutes");
const durationInputs = { work: document.querySelector("#work"), break: document.querySelector("#break") };
const presetSection = document.querySelector("#presets");
const presetPicker = document.querySelector("#preset-choice");
const presetStatus = document.querySelector("#preset-status");

let state = null;
let asking = false;
let extending = false;
let extensionAttempt = 0;
let presets;
let presetChoice;
let applyingPreset = false;
let renderedOptions;

function showPresets() {
  if (!state || !presets) return;
  const { id, options } = presetOptions(state, presets, presetChoice);
  const key = JSON.stringify(options);
  if (key !== renderedOptions) {
    renderedOptions = key;
    presetPicker.replaceChildren(...options.map((option) => new Option(presetLabel(option), option.id)));
  }
  presetPicker.value = id;
  presetPicker.disabled = applyingPreset || savingDuration > 0;
}

async function loadPresets() {
  try {
    const data = await chrome.runtime.sendMessage({ type: "presets-get" });
    if (data?.presets) {
      presets = data.presets;
      presetChoice = data.choice;
      showPresets();
    }
  } catch {
    // The timer remains usable while settings are unavailable.
  }
}

presetPicker.addEventListener("change", async () => {
  if (!state || !presets || state.phase !== "off" || applyingPreset) return;
  const id = presetPicker.value;
  if (id === CUSTOM_PRESET_ID && !presetOptions(state, presets, presetChoice).custom) {
    showPresets();
    void chrome.tabs.create({ url: chrome.runtime.getURL("settings.html#manual-duration") });
    return;
  }
  applyingPreset = true;
  paint();
  presetStatus.hidden = true;
  try {
    const result = await chrome.runtime.sendMessage({ type: "preset-apply", id });
    if (!result?.state) throw new Error(result?.error ?? "Could not apply the preset.");
    presetChoice = result.choice;
    showState(result.state);
  } catch (error) {
    presetStatus.hidden = false;
    presetStatus.textContent = error.message;
  } finally {
    applyingPreset = false;
    paint();
  }
});

let savingDuration = 0;
let durationQueue = Promise.resolve();

function changeDuration(kind, raw, delta) {
  if (state?.phase !== "off" || applyingPreset) return;
  savingDuration += 1;
  paint();
  durationQueue = durationQueue.then(async () => {
    if (state?.phase !== "off") return;
    const { workMinutes, breakMinutes } = state;
    const key = kind === "work" ? "workMinutes" : "breakMinutes";
    const value = clampMinutes(kind, delta ? state[key] + delta : raw);
    if (state[key] === value) return;
    const durations = { workMinutes, breakMinutes, [key]: value };
    const next = await chrome.runtime.sendMessage({ type: "manual-duration", ...durations });
    if (!next || next.error) throw new Error(next?.error ?? "Could not save durations.");
    presetChoice = { id: CUSTOM_PRESET_ID, custom: durations };
    showState(next);
  }).catch((error) => {
    presetStatus.hidden = false;
    presetStatus.textContent = error.message;
  }).finally(() => {
    savingDuration -= 1;
    paint();
  });
}

for (const [kind, input] of Object.entries(durationInputs)) {
  input.addEventListener("change", () => {
    if (input.value !== "") changeDuration(kind, input.value);
  });
  input.addEventListener("blur", () => paint());
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") input.blur();
  });
  document.querySelector(`#${kind}-dec`).addEventListener("click", () => changeDuration(kind, null, -1));
  document.querySelector(`#${kind}-inc`).addEventListener("click", () => changeDuration(kind, null, 1));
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
    return "Protect your time from distractions.";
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
  nextEl.hidden = state.phase !== "work";
  nextLabelEl.textContent = `${state.breakMinutes}-minute break`;
  toggleEl.textContent = state.phase === "off" ? "Start session" : locked ? "Locked" : "Stop session";
  toggleEl.disabled = locked || applyingPreset || savingDuration > 0;
  toggleEl.classList.toggle("primary", state.phase === "off");
  toggleEl.classList.toggle("secondary", state.phase !== "off");
  const setupPending = state.phase === "off" && Boolean(state.setupRequiredVersion);
  minutesSection.hidden = running;
  presetSection.hidden = running || setupPending;
  for (const [kind, input] of Object.entries(durationInputs)) {
    if (document.activeElement !== input) input.value = String(kind === "work" ? state.workMinutes : state.breakMinutes);
  }
  setupEl.hidden = !setupPending;
  toggleEl.hidden = setupPending || (asking && state.phase === "work");
  choiceEl.hidden = !(asking && state.phase === "work");
  showPresets();
  hintEl.textContent = hint();
}

async function call(message) {
  const attempt = extensionAttempt;
  const next = await chrome.runtime.sendMessage(message);
  if (message.type === "get" && savingDuration) return;
  if (attempt !== extensionAttempt || !next || next.error) return;
  showState(next);
}

function showState(next) {
  if (state && next.phase === "break" && !next.breakSet && state.breakSet) next.breakSet = state.breakSet;
  if (state && next.phase !== state.phase) {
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

document.querySelector("#take-break").addEventListener("click", () => {
  asking = false;
  call({ type: "disable", takeBreak: true });
});

document.querySelector("#just-off").addEventListener("click", () => {
  asking = false;
  call({ type: "disable", takeBreak: false });
});

void loadPresets();
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area !== "local") return;
  if ("presets" in changes || "presetChoice" in changes) void loadPresets();
  if ("workMinutes" in changes || "breakMinutes" in changes || "phase" in changes) {
    if (!applyingPreset) void call({ type: "get" });
  }
});

call({ type: "get" });
setInterval(() => {
  if (state && state.phase !== "off") paint();
}, 250);
setInterval(() => {
  if (!extending) call({ type: "get" });
}, 1000);
