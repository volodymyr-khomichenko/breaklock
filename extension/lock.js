/* global chrome */
import { formatRemaining } from "./cycle.js";
import { parseRest } from "./cues.js";

const phaseEl = document.querySelector("#phase");
const timeEl = document.querySelector("#time");
const noteEl = document.querySelector("#note");
const cardEl = document.querySelector("#card");
const headlineEl = document.querySelector("#headline");
const detailEl = document.querySelector("#detail");
const exceptEl = document.querySelector("#except");

function showExcept(names) {
  if (names.length) {
    exceptEl.hidden = false;
    exceptEl.textContent = `Except ${names.join(", ")}.`;
    return;
  }
  exceptEl.hidden = true;
  exceptEl.textContent = "";
}

function showMessage(raw) {
  const message = parseRest(raw);
  document.body.className = message ? `theme-${message.theme}` : "theme-shore";
  if (!message) {
    cardEl.hidden = true;
    headlineEl.textContent = "";
    detailEl.textContent = "";
    return;
  }
  cardEl.hidden = false;
  headlineEl.textContent = message.headline;
  detailEl.textContent = message.description;
}

async function tick() {
  const state = await chrome.runtime.sendMessage({ type: "get" });
  if (!state || state.error) return;
  if (state.phase === "break") {
    phaseEl.textContent = "Break";
    timeEl.textContent = formatRemaining(state.endsAt - Date.now());
    noteEl.textContent = "Protect your focus. Break with discipline.";
    showMessage(state.restCue);
    showExcept(Array.isArray(state.allowHosts) ? state.allowHosts : []);
    return;
  }
  showMessage("");
  showExcept([]);
  if (state.phase === "work") {
    phaseEl.textContent = "Back to work";
    timeEl.textContent = formatRemaining(state.endsAt - Date.now());
    noteEl.textContent = "You can close this tab and get back to work.";
    return;
  }
  phaseEl.textContent = "Off";
  timeEl.textContent = formatRemaining(state.workMinutes * 60000);
  noteEl.textContent = "The extension is off. You can close this tab.";
}

tick();
setInterval(tick, 500);
