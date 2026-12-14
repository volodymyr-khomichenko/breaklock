/* global chrome */
import { formatBreak, progressPercent, snapshotSet, unlockLabel } from "./break-sets.js";
import { AUTHOR_CONTACT_URL, REVIEW_URL } from "./reviews.js";

const statusEl = document.querySelector("#status");
const eyebrowEl = document.querySelector("#eyebrow");
const timeEl = document.querySelector("#time");
const trackEl = document.querySelector("#track");
const barEl = document.querySelector("#progress");
const unlockLine = document.querySelector("#unlock-line");
const unlockEl = document.querySelector("#unlock");
const sloganEl = document.querySelector("#slogan");
const subtitleEl = document.querySelector("#subtitle");
const ideasEl = document.querySelector("#ideas");
const cardsEl = document.querySelector("#cards");
const feedbackEl = document.querySelector("#feedback");
const reviewCopyEl = document.querySelector("#review-copy");
document.querySelector("#review-link").href = REVIEW_URL;
document.querySelector("#author-link").href = AUTHOR_CONTACT_URL;
const toggle = document.querySelector("#feedback-toggle");
const feedbackContent = document.querySelector("#breaklock-feedback-content");
function showFeedback(hidden) {
  feedbackContent.hidden = hidden;
  toggle.textContent = hidden ? "Show feedback area" : "Hide feedback area";
  toggle.setAttribute("aria-expanded", String(!hidden));
}
toggle.addEventListener("click", async () => {
  const hidden = !feedbackContent.hidden;
  showFeedback(hidden);
  await chrome.storage.local.set({ feedbackHidden: hidden }).catch(() => tick());
});

let shownId = null;

function showSet(set) {
  if (!set || shownId === set.id) return;
  shownId = set.id;
  sloganEl.textContent = set.slogan;
  subtitleEl.textContent = set.subtitle;
  cardsEl.replaceChildren();
  for (const activity of set.activities) {
    const card = document.createElement("div");
    card.className = "activity";
    const head = document.createElement("div");
    head.className = "activity-head";
    const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = activity.svg;
    const title = document.createElement("span");
    title.textContent = activity.title;
    head.append(icon, title);
    const copy = document.createElement("p");
    copy.textContent = activity.description;
    card.append(head, copy);
    cardsEl.append(card);
  }
}

async function tick() {
  const state = await chrome.runtime.sendMessage({ type: "get" });
  if (!state || state.error) return;
  const now = Date.now();
  feedbackEl.hidden = state.phase !== "break";
  reviewCopyEl.textContent = state.reviewMessage ?? "";
  reviewCopyEl.hidden = !state.reviewMessage;
  showFeedback(state.feedbackHidden === true);
  if (state.phase === "break") {
    statusEl.textContent = "BREAK IN PROGRESS";
    eyebrowEl.textContent = "TIME TO RECHARGE";
    timeEl.textContent = formatBreak(state.endsAt - now);
    const pct = progressPercent(state.breakMinutes, state.endsAt, now);
    barEl.style.width = `${pct}%`;
    trackEl.setAttribute("aria-valuenow", String(Math.round(pct)));
    trackEl.hidden = false;
    unlockLine.hidden = false;
    unlockEl.textContent = unlockLabel(state.endsAt, now);
    ideasEl.hidden = false;
    showSet(state.breakSet || snapshotSet(state.breakRotation?.setId));
    return;
  }
  shownId = null;
  ideasEl.hidden = true;
  trackEl.hidden = true;
  unlockLine.hidden = true;
  subtitleEl.textContent = "";
  if (state.phase === "work") {
    statusEl.textContent = "BACK TO WORK";
    eyebrowEl.textContent = "BREAK IS OVER";
    timeEl.textContent = formatBreak(state.endsAt - now);
    sloganEl.textContent = "You can close this tab and get back to work.";
    return;
  }
  statusEl.textContent = "OFF";
  eyebrowEl.textContent = "BREAKLOCK";
  timeEl.textContent = formatBreak(state.workMinutes * 60000);
  sloganEl.textContent = "The extension is off. You can close this tab.";
}

tick();
setInterval(tick, 500);
