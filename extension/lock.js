/* global chrome */
import { formatRemaining } from "./cycle.js";

const phaseEl = document.querySelector("#phase");
const timeEl = document.querySelector("#time");
const noteEl = document.querySelector("#note");
const quoteEl = document.querySelector("#quote");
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

async function tick() {
  const state = await chrome.runtime.sendMessage({ type: "get" });
  if (!state || state.error) return;
  if (state.phase === "break") {
    phaseEl.textContent = "Break";
    timeEl.textContent = formatRemaining(state.endsAt - Date.now());
    const names = Array.isArray(state.allowHosts) ? state.allowHosts : [];
    noteEl.textContent = "Protect your focus. Break with discipline.";
    quoteEl.textContent = typeof state.restCue === "string" ? state.restCue : "";
    showExcept(names);
    return;
  }
  if (state.phase === "work") {
    phaseEl.textContent = "Back to work";
    timeEl.textContent = formatRemaining(state.endsAt - Date.now());
    noteEl.textContent = "You can close this tab and get back to work.";
    quoteEl.textContent = "";
    showExcept([]);
    return;
  }
  phaseEl.textContent = "Off";
  timeEl.textContent = formatRemaining(state.workMinutes * 60000);
  noteEl.textContent = "The extension is off. You can close this tab.";
  quoteEl.textContent = "";
  showExcept([]);
}

tick();
setInterval(tick, 500);
