/* global chrome */
const MAX_DELAY = 8_000;
const MINUTE = 60_000;
const ALARMS = [["focus-reminder-3", 3], ["focus-reminder-1", 1]];

export function reminderMode(value) {
  return value === "voice" || value === "sound" ? value : "off";
}

export function reminderDeadline(state, minutes) {
  return state.phase === "work" && state.workMinutes > minutes ? state.endsAt - minutes * MINUTE : null;
}

async function settings() {
  return chrome.storage.local.get(["reminderMode", "reminderReceipt"]);
}

function claimedMinutes(receipt, endsAt) {
  return receipt?.endsAt === endsAt && Array.isArray(receipt?.minutes) ? receipt.minutes : [];
}

export async function scheduleReminders(state, now = Date.now()) {
  const { reminderMode: mode, reminderReceipt: receipt } = await settings();
  const claimed = claimedMinutes(receipt, state.endsAt);
  await Promise.all(ALARMS.map(async ([name, minutes]) => {
    const due = reminderDeadline(state, minutes);
    if (reminderMode(mode) === "off" || due === null || due <= now || claimed.includes(minutes)) {
      await chrome.alarms.clear(name);
      return;
    }
    if ((await chrome.alarms.get(name))?.scheduledTime !== due) await chrome.alarms.create(name, { when: due });
  }));
}

export function isReminderAlarm(name) {
  return ALARMS.some(([id]) => id === name);
}

// Called inside the worker's timer queue. Persist the claim before dispatching audio.
export async function claimReminder(state, alarm, now = Date.now()) {
  const minutes = ALARMS.find(([name]) => name === alarm.name)?.[1];
  if (!minutes) return null;
  const due = reminderDeadline(state, minutes);
  if (due === null || due !== alarm.scheduledTime || now < due || now > due + MAX_DELAY || now >= state.endsAt) return null;
  const { reminderMode: raw, reminderReceipt: prior } = await settings();
  const mode = reminderMode(raw);
  const claimed = claimedMinutes(prior, state.endsAt);
  if (mode === "off" || claimed.includes(minutes)) return null;
  await chrome.storage.local.set({ reminderReceipt: { endsAt: state.endsAt, minutes: [...claimed, minutes] } });
  return { target: "focus-audio", mode, minutes, endsAt: state.endsAt, expiresAt: due + MAX_DELAY };
}

export async function authorizeReminder(cue) {
  if (!cue || (cue.minutes !== 1 && cue.minutes !== 3) || reminderMode(cue.mode) === "off") return false;
  const state = await chrome.storage.local.get([
    "enabled", "phase", "workMinutes", "endsAt", "reminderMode", "reminderReceipt",
  ]);
  const due = reminderDeadline(state, cue.minutes);
  const now = Date.now();
  return state.enabled === true && state.endsAt === cue.endsAt && state.reminderMode === cue.mode &&
    due !== null && cue.expiresAt === due + MAX_DELAY && now >= due && now <= cue.expiresAt &&
    now < cue.endsAt && claimedMinutes(state.reminderReceipt, state.endsAt).includes(cue.minutes);
}

let creating;

export async function playReminder(message) {
  const url = chrome.runtime.getURL("audio.html");
  if (!creating) {
    creating = (async () => {
      const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [url] });
      if (!contexts.length) await chrome.offscreen.createDocument({
        url: "audio.html", reasons: ["AUDIO_PLAYBACK"], justification: "Play an enabled focus reminder with the popup closed.",
      });
    })().finally(() => { creating = null; });
  }
  await creating;
  if (Date.now() <= message.expiresAt) return chrome.runtime.sendMessage(message);
}
