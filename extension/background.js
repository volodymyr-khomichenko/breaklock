/* global chrome */
import { catchUp, clampMinutes, disable, enable, extendFocus, normalize, setHosts, setMinutes } from "./cycle.js";
import { applyRotation, breakSetFor, breakSetNeedsPersist, snapshotSet } from "./break-sets.js";
import { planLiveInjection, resumePlan, sessionPlan } from "./guard.js";
import { APP_ORIGINS, APP_URL, isAppUrl } from "./link.js";
import { externalSenderAllowed, parseCommand } from "./messages.js";
import { AUTHOR_CONTACT_URL, REVIEW_URL, reviewMessage, rotateReview } from "./reviews.js";
import { CUSTOM_PRESET_ID, durationValues, presetSelection, presetValues, readPresets } from "./presets.js";
import { isReminderVoice, reminderVoice } from "./reminder-clips.js";
import { authorizeReminder, claimReminder, extendedReminderReceipt, isReminderAlarm, playReminder, reminderMode, scheduleReminders } from "./reminders.js";
import { observeStatistics } from "./statistics.js";

const KEYS = ["enabled", "workMinutes", "breakMinutes", "phase", "endsAt", "focusExtended", "stopAfterBreak", "allowHosts", "allowHost"];

const installedVersion = chrome.runtime.getManifest().version;
const setupKey = "setupAcknowledgedVersion";
const welcomePage = "welcome.html";
const welcomeOpenedKey = "welcomeOpened";
const welcomeStartedKey = "welcomeStarted";

let chain = Promise.resolve();
let openingAppWindowId;
let statistics;
let observedThisBrowser;

async function readStatistics() {
  if (statistics === undefined) {
    const stored = await chrome.storage.local.get(["statistics"]);
    statistics = stored.statistics ?? null;
  }
  if (observedThisBrowser === undefined) {
    const storage = chrome.storage.session;
    observedThisBrowser = Boolean((await storage?.get(["statisticsStarted"]))?.statisticsStarted);
  }
}

async function statisticsUpdate(previous, next, now, options) {
  await readStatistics();
  const value = observeStatistics(statistics, previous, next, now, { ...options, continuous: observedThisBrowser });
  return value === statistics ? undefined : value;
}

async function rememberStatistics(value) {
  if (value) statistics = value;
  if (!observedThisBrowser) {
    await chrome.storage.session?.set({ statisticsStarted: true });
    observedThisBrowser = true;
  }
}

function enqueue(task) {
  const run = chain.then(task, task);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function read() {
  const raw = await chrome.storage.local.get([...KEYS, "breakRotation", "breakSet", "reviewRotation", "reviewMessage", "feedbackHidden", setupKey]);
  const state = normalize(raw);
  const breakRotation = raw.breakRotation && typeof raw.breakRotation === "object" ? raw.breakRotation : null;
  return {
    ...state,
    breakRotation,
    breakSet: breakSetFor(state, breakRotation, raw.breakSet),
    storedBreakSet: raw.breakSet ?? null,
    reviewRotation: raw.reviewRotation ?? null,
    storedReviewMessage: raw.reviewMessage ?? null,
    feedbackHidden: raw.feedbackHidden === true,
    setupRequiredVersion: raw[setupKey] === installedVersion ? null : installedVersion,
  };
}

function publish(state) {
  return {
    enabled: state.enabled,
    workMinutes: state.workMinutes,
    breakMinutes: state.breakMinutes,
    phase: state.phase,
    endsAt: state.endsAt,
    focusExtended: state.focusExtended,
    stopAfterBreak: state.stopAfterBreak,
    allowHosts: state.allowHosts,
    breakRotation: state.breakRotation ?? null,
    breakSet: state.phase === "break" ? state.breakSet ?? null : null,
    reviewRotation: state.reviewRotation ?? null,
    reviewMessage: reviewMessage(state.reviewRotation),
    feedbackHidden: state.feedbackHidden === true,
    setupRequiredVersion: state.setupRequiredVersion ?? null,
  };
}

function same(a, b) {
  return (
    a.enabled === b.enabled &&
    a.workMinutes === b.workMinutes &&
    a.breakMinutes === b.breakMinutes &&
    a.phase === b.phase &&
    a.endsAt === b.endsAt &&
    a.focusExtended === b.focusExtended &&
    a.stopAfterBreak === b.stopAfterBreak &&
    a.allowHosts.join() === b.allowHosts.join()
  );
}

function minutesLeft(state, now = Date.now()) {
  if (!state.enabled || state.phase === "off" || state.endsAt == null) return null;
  return Math.max(0, Math.ceil((state.endsAt - now) / 60000));
}

function nextBadgeAt(state, now = Date.now()) {
  if (!state.enabled || state.phase === "off" || state.endsAt == null) return null;
  const remain = state.endsAt - now;
  if (remain <= 0) return null;
  const intoMinute = remain % 60000;
  return now + (intoMinute === 0 ? 60000 : intoMinute);
}

async function paintBadge(state) {
  const mins = minutesLeft(state);
  await chrome.action.setBadgeText({ text: mins == null ? "" : `${mins}m` });
  await chrome.action.setBadgeBackgroundColor({
    color: state.phase === "break" ? "#111827" : "#2449D8",
  });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ color: "#ffffff" });
  }
  const when = nextBadgeAt(state);
  if (when) {
    const alarm = await chrome.alarms.get("badge");
    if (!alarm || Math.abs(alarm.scheduledTime - when) > 1500) {
      await chrome.alarms.create("badge", { when });
    }
  } else if (await chrome.alarms.get("badge")) {
    await chrome.alarms.clear("badge");
  }
  const title =
    mins == null
      ? "Breaklock"
      : state.phase === "break"
        ? `Breaklock — ${mins} min left, sites blocked`
        : `Breaklock — ${mins} min left`;
  await chrome.action.setTitle({ title });
}

async function paint(state) {
  if (!(await chrome.alarms.get("watch"))) {
    await chrome.alarms.create("watch", { periodInMinutes: 1 });
  }
  if (state.enabled && state.endsAt != null) {
    const alarm = await chrome.alarms.get("phase");
    if (!alarm || Math.abs(alarm.scheduledTime - state.endsAt) > 1500) {
      await chrome.alarms.create("phase", { when: state.endsAt });
    }
  } else if (await chrome.alarms.get("phase")) {
    await chrome.alarms.clear("phase");
  }

  await paintBadge(state);
}

async function bestEffort(task) {
  try {
    await task();
  } catch {
    /* A badge, alarm, or notification failure must not stop the lock. */
  }
}

function notify(title, message) {
  return chrome.notifications.create("breaklock-phase", {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message,
    priority: 2,
  });
}

async function commit(prev, next, { now = Date.now(), complete = false, reminderReceipt, welcomeStart = false, presetChoice } = {}) {
  const breakRotation = applyRotation(prev.breakRotation, next);
  const { setupRequiredVersion, feedbackHidden, ...timer } = next;
  const reviewRotation = rotateReview(prev.reviewRotation, next);
  const stored = { ...timer, breakRotation, breakSet: snapshotSet(breakRotation.setId), reviewRotation, reviewMessage: reviewMessage(reviewRotation) };
  if (reminderReceipt) stored.reminderReceipt = reminderReceipt;
  if (presetChoice) stored.presetChoice = presetChoice;
  if (welcomeStart) {
    stored[setupKey] = installedVersion;
    stored[welcomeStartedKey] = true;
  }
  let recorded;
  await bestEffort(async () => { recorded = await statisticsUpdate(prev, next, now, { complete }); });
  try {
    await chrome.storage.local.set(recorded ? { ...stored, statistics: recorded } : stored);
  } catch (error) {
    if (!recorded) throw error;
    recorded = undefined;
    await chrome.storage.local.set(stored);
  }
  await bestEffort(() => rememberStatistics(recorded));
  const motion = sessionPlan(prev.phase, stored.phase);
  if (motion === "inject") {
    await reinforce(stored.allowHosts);
  } else if (motion === "release") {
    await releaseTabs();
  }
  await bestEffort(() => paint(stored));
  if (prev.phase !== stored.phase || prev.endsAt !== stored.endsAt) {
    await bestEffort(() => scheduleReminders(stored));
  }
  await bestEffort(async () => {
    if (motion === "inject") {
      await notify("Breaklock", `Sites are closed for ${stored.breakMinutes} min.`);
    } else if (motion === "release" && stored.phase === "work") {
      await notify("Back to work", `The next ${stored.workMinutes} min.`);
    } else if (motion === "release") {
      await chrome.notifications.clear("breaklock-phase");
    }
  });
  return publish({ ...stored, setupRequiredVersion, feedbackHidden, storedBreakSet: stored.breakSet });
}

async function sync() {
  const prev = await read();
  const now = Date.now();
  const next = catchUp(prev, now);
  const rotation = applyRotation(prev.breakRotation, next);
  const storedRotation = prev.breakRotation || {};
  const rotationSame =
    storedRotation.setId === rotation.setId &&
    storedRotation.breakId === rotation.breakId &&
    JSON.stringify(storedRotation.bag || []) === JSON.stringify(rotation.bag);
  const missingReview = next.phase === "break" &&
    (prev.reviewRotation?.breakId !== next.endsAt || prev.storedReviewMessage !== reviewMessage(prev.reviewRotation));
  if (!same(prev, next) || !rotationSame || missingReview || breakSetNeedsPersist(next, rotation, prev.storedBreakSet)) {
    return commit(prev, next, { now, complete: true });
  }
  await bestEffort(async () => {
    const recorded = await statisticsUpdate(prev, next, now);
    if (recorded) await chrome.storage.local.set({ statistics: recorded });
    await rememberStatistics(recorded);
  });
  await bestEffort(() => paint(next));
  return publish(next);
}

async function resume() {
  const synced = await sync();
  await bestEffort(() => scheduleReminders(synced));
  if (resumePlan(synced, Date.now()) !== "reinforce") return synced;
  await reinforce(synced.allowHosts);
  return synced;
}

function isOwn(url) {
  return typeof url === "string" && url.startsWith(chrome.runtime.getURL(""));
}

async function injectTab(tabId) {
  const script = {
    files: ["overlay-policy.js", "content.js"],
    injectImmediately: true,
  };
  try {
    await chrome.scripting.executeScript({ ...script, target: { tabId, allFrames: true } });
  } catch {
    // Some documents cannot be scripted. The top-level cover still applies.
    await chrome.scripting.executeScript({ ...script, target: { tabId } });
  }
}

async function injectIfEligible(tabId, allowHosts) {
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    return;
  }
  if (isOwn(tab.url) || isOwn(tab.pendingUrl)) return;
  if (planLiveInjection("break", tab, allowHosts) !== "inject") return;
  try {
    await injectTab(tabId);
  } catch {
    /* restricted pages and discarded tabs */
  }
}

async function releaseTabs() {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }
  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id == null) return;
      try {
        await chrome.tabs.sendMessage(tab.id, { type: "release" });
      } catch {
        /* this tab was never injected */
      }
    }),
  );
}

async function reinforce(allowHosts = []) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    return;
  }
  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id == null) return;
      await injectIfEligible(tab.id, allowHosts);
    }),
  );
}

function trustedWebOrigin(sender) {
  return externalSenderAllowed(sender, APP_ORIGINS, chrome.runtime.id);
}

async function openAppWindow() {
  const windows = await chrome.windows.getAll({ populate: true });
  for (const win of windows) {
    if (win.id == null) continue;
    const tab = win.tabs?.find((item) => isAppUrl(item.pendingUrl || item.url));
    const stillOpening = win.id === openingAppWindowId &&
      (!win.tabs?.length || win.tabs.some((item) =>
        item.status === "loading" && !item.pendingUrl && (!item.url || item.url === "about:blank")));
    if (!tab && !stillOpening) continue;
    if (tab?.id != null) await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(win.id, { focused: true });
    return;
  }
  const created = await chrome.windows.create({ url: APP_URL, type: "popup", width: 420, height: 760, focused: true });
  openingAppWindowId = created?.id;
}

function onCommand(message, sender, sendResponse, external = false) {
  enqueue(async () => {
    if (external && !trustedWebOrigin(sender)) {
      sendResponse({ error: "rejected" });
      return;
    }
    if (message?.type === "set-feedback-visibility") {
      if (!external || sender.frameId > 0 || typeof message.hidden !== "boolean") return sendResponse({ error: "rejected" });
      await chrome.storage.local.set({ feedbackHidden: message.hidden });
      return sendResponse({ feedbackHidden: message.hidden });
    }
    if (message?.type === "welcome-start") {
      if (external || sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
          sender.url !== chrome.runtime.getURL(welcomePage)) return sendResponse({ error: "rejected" });
      const current = await sync();
      const alreadyStarted = await chrome.storage.local.get([welcomeStartedKey]);
      if (current.phase !== "off" || alreadyStarted[welcomeStartedKey]) {
        return sendResponse({ error: "The first focus session has already started." });
      }
      if (current.setupRequiredVersion && message.version !== current.setupRequiredVersion) {
        return sendResponse({ error: "Confirm you’ve saved your work and reloaded your tabs before starting." });
      }
      let configured = current;
      if (message.durations !== undefined) {
        const { workMinutes, breakMinutes } = message.durations ?? {};
        if (workMinutes !== clampMinutes("work", workMinutes) || breakMinutes !== clampMinutes("break", breakMinutes)) {
          return sendResponse({ error: "Enter valid focus and break durations." });
        }
        configured = setMinutes(setMinutes(current, "work", workMinutes), "break", breakMinutes);
      }
      const now = Date.now();
      const next = enable({ ...configured, setupRequiredVersion: null }, now);
      return sendResponse(await commit(current, next, { now, welcomeStart: true }));
    }
    const popup = !external && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL("popup.html");
    const settingsPage = !external && sender.id === chrome.runtime.id && sender.frameId === 0 &&
      sender.url?.split("#")[0] === chrome.runtime.getURL("settings.html");
    const statisticsPage = !external && sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL("statistics.html");
    if (statisticsPage && (message?.type === "statistics-get" || message?.type === "statistics-clear")) {
      const current = await sync();
      await readStatistics();
      if (message.type === "statistics-clear") {
        const now = Date.now();
        const cleared = observeStatistics(null, current, current, now, { force: true, continuous: false });
        await chrome.storage.local.set({ statistics: cleared });
        await rememberStatistics(cleared);
      }
      return sendResponse({ days: statistics?.days ?? {} });
    }
    if ((popup || settingsPage) && ["reminder-get", "reminder-set", "reminder-voice-set"].includes(message?.type)) {
      if (message.type === "reminder-set") {
        if (!["voice", "sound", "off"].includes(message.mode)) return sendResponse({ error: "Invalid reminder mode." });
        await chrome.storage.local.set({ reminderMode: message.mode });
        const state = await sync();
        await bestEffort(() => scheduleReminders(state));
      }
      if (message.type === "reminder-voice-set") {
        if (!isReminderVoice(message.voice)) return sendResponse({ error: "Invalid reminder voice." });
        await chrome.storage.local.set({ reminderVoice: message.voice });
      }
      const { reminderMode: mode, reminderVoice: voice } = await chrome.storage.local.get(["reminderMode", "reminderVoice"]);
      return sendResponse({ mode: reminderMode(mode), voice: reminderVoice(voice) });
    }
    if ((popup || settingsPage) && message?.type === "manual-duration") {
      const current = await sync();
      const durations = durationValues(message);
      if (!durations) return sendResponse({ error: "Enter valid focus and break durations." });
      if (current.phase !== "off") return sendResponse({ error: "Stop the session before changing durations." });
      return sendResponse(await commit(current, { ...current, ...durations }, {
        presetChoice: { id: CUSTOM_PRESET_ID, custom: durations },
      }));
    }
    if ((popup || settingsPage) &&
        ["presets-get", "preset-apply", "preset-save", "preset-delete"].includes(message?.type)) {
      const { presets: stored, presetChoice } = await chrome.storage.local.get(["presets", "presetChoice"]);
      const presets = readPresets(stored);
      if (message.type === "presets-get") return sendResponse({ presets, choice: presetChoice });
      const current = await sync();
      if (current.phase !== "off") return sendResponse({ error: "Stop the session before changing presets." });
      if (message.type === "preset-apply") {
        const selection = presetSelection(current, presets, presetChoice, message.id);
        if (!selection) return sendResponse({ error: "That preset is unavailable." });
        const { durations, choice } = selection;
        const state = await commit(current, { ...current, ...durations }, { presetChoice: choice });
        return sendResponse({ state, choice });
      }
      const existing = presets.findIndex(({ id }) => id === message.id);
      if (message.type === "preset-save") {
        const values = presetValues(message);
        if (!values || (message.id && existing < 0)) return sendResponse({ error: "Enter a valid name and durations." });
        const id = existing < 0 ? crypto.randomUUID() : presets[existing].id;
        presets.splice(existing < 0 ? presets.length : existing, existing < 0 ? 0 : 1, { id, ...values });
        await chrome.storage.local.set({ presets });
        return sendResponse({ presets, id });
      }
      if (existing < 0) return sendResponse({ error: "That preset is unavailable." });
      if (message.type === "preset-delete") {
        presets.splice(existing, 1);
        await chrome.storage.local.set({ presets });
        return sendResponse({ presets });
      }
    }
    const command = parseCommand(message);
    if (!command) {
      sendResponse({ error: "rejected" });
      return;
    }
    if (command.type === "open-app") {
      if (external || sender.id !== chrome.runtime.id) {
        sendResponse({ error: "rejected" });
        return;
      }
      await openAppWindow();
      sendResponse({ opened: true });
      return;
    }
    const current = await sync();
    if (command.type === "get") {
      sendResponse(current);
      return;
    }
    if (command.type === "acknowledge-setup") {
      if (command.version !== installedVersion || !current.setupRequiredVersion) {
        sendResponse(current);
        return;
      }
      await chrome.storage.local.set({ [setupKey]: installedVersion });
      sendResponse({ ...current, setupRequiredVersion: null });
      return;
    }
    if (command.type === "enable") {
      if (current.phase === "off" && current.setupRequiredVersion) {
        sendResponse({ ...current, rejected: true });
        return;
      }
      const next = enable(current, Date.now());
      sendResponse(same(current, next) ? current : await commit(current, next));
      return;
    }
    if (command.type === "extend-focus") {
      const now = Date.now();
      const next = popup || external ? extendFocus(current, now, command.endsAt) : current;
      if (next === current) return sendResponse({ ...current, rejected: true });
      const reminderReceipt = await extendedReminderReceipt(current.endsAt, next.endsAt);
      return sendResponse(await commit(current, next, { now, reminderReceipt }));
    }
    if (command.type === "disable") {
      const next = disable(current, Date.now(), command.takeBreak === true);
      sendResponse({
        ...(same(current, next) ? current : await commit(current, next)),
        rejected: current.phase === "break",
      });
      return;
    }
    if (command.type === "settings") {
      if (current.phase === "break") {
        sendResponse(current);
        return;
      }
      let next = current;
      if (current.phase === "off") {
        if (typeof command.workMinutes === "number") next = setMinutes(next, "work", command.workMinutes);
        if (typeof command.breakMinutes === "number") next = setMinutes(next, "break", command.breakMinutes);
      }
      if (Array.isArray(command.allowHosts)) next = setHosts(next, command.allowHosts);
      sendResponse(same(current, next) ? current : await commit(current, next));
      return;
    }
    sendResponse({ error: "rejected" });
  }).catch((error) => {
    sendResponse({ error: String(error) });
  });
  return true;
}

async function getFrameContext(sender) {
  if (sender.id !== chrome.runtime.id || !(sender.frameId > 0) || sender.tab?.id == null) return null;
  if (sender.documentLifecycle && sender.documentLifecycle !== "active") return null;
  const tab = await chrome.tabs.get(sender.tab.id);
  if (!tab.url || planLiveInjection("break", tab, []) !== "inject") return null;
  return tab.pendingUrl && tab.pendingUrl !== tab.url
    ? { url: tab.url, pendingUrl: tab.pendingUrl }
    : { url: tab.url };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target === "focus-audio") return false;
  if (message?.type === "authorize-focus-audio") {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("audio.html")) {
      sendResponse(false);
      return false;
    }
    enqueue(() => authorizeReminder(message.cue)).then(sendResponse, () => sendResponse(false));
    return true;
  }
  if ((message?.type === "open-review" || message?.type === "open-author-contact") &&
      sender.id === chrome.runtime.id && sender.frameId === 0) {
    enqueue(async () => {
      const state = await sync();
      if (state.phase === "break") {
        const url = message.type === "open-review" ? REVIEW_URL : AUTHOR_CONTACT_URL;
        await chrome.tabs.create({ url });
      }
    }).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
    return true;
  }
  if (message?.type === "breaklock-frame-context") {
    getFrameContext(sender).then(sendResponse, () => sendResponse(null));
    return true;
  }
  return onCommand(message, sender, sendResponse, false);
});
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) =>
  onCommand(message, sender, sendResponse, true),
);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (isReminderAlarm(alarm.name)) {
    void enqueue(async () => {
      const state = await sync();
      const playback = await claimReminder(state, alarm);
      if (playback) void bestEffort(() => playReminder(playback));
    }).catch(() => undefined);
    return;
  }
  if (alarm.name !== "phase" && alarm.name !== "watch" && alarm.name !== "badge") return;
  enqueue(async () => {
    const state = await sync();
    if ((alarm.name === "phase" || alarm.name === "watch") && state.phase === "break") {
      await reinforce(state.allowHosts);
    }
  });
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === "loading" || info.status === "complete") {
    const url = info.url || tab.url;
    const pendingUrl = tab.pendingUrl && tab.pendingUrl !== url ? tab.pendingUrl : undefined;
    void bestEffort(() => chrome.tabs.sendMessage(tabId, {
      type: "breaklock-frame-context-invalidated", url, pendingUrl,
    }));
  }
  const url = info.url || tab.pendingUrl || tab.url || "";
  if (isOwn(url)) return;
  if (info.status !== "loading" && info.status !== "complete") return;
  enqueue(async () => {
    const state = await sync();
    if (state.phase !== "break") return;
    await injectIfEligible(tabId, state.allowHosts);
  });
});

chrome.runtime.onInstalled.addListener(({ reason }) => enqueue(async () => {
  await resume();
  if (reason !== "install") return;
  await bestEffort(async () => {
    const saved = await chrome.storage.local.get([welcomeOpenedKey]);
    if (saved[welcomeOpenedKey]) return;
    await chrome.storage.local.set({ [welcomeOpenedKey]: true });
    await chrome.tabs.create({ url: chrome.runtime.getURL(welcomePage) });
  });
}));
chrome.runtime.onStartup.addListener(() => enqueue(() => resume()));
enqueue(() => resume());
