/* global chrome */
import { catchUp, disable, enable, normalize, setHosts, setMinutes } from "./cycle.js";
import { applyRotation, breakSetFor, breakSetNeedsPersist, snapshotSet } from "./break-sets.js";
import { resumePlan, resumeTab, sessionPlan, shouldRedirect, tabPlan } from "./guard.js";
import { APP_ORIGINS } from "./link.js";

const KEYS = ["enabled", "workMinutes", "breakMinutes", "phase", "endsAt", "stopAfterBreak", "allowHosts", "allowHost"];
const LOCK_URL = () => chrome.runtime.getURL("lock.html");

let chain = Promise.resolve();

function enqueue(task) {
  const run = chain.then(task, task);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function read() {
  const raw = await chrome.storage.local.get([...KEYS, "breakRotation", "breakSet"]);
  const state = normalize(raw);
  const breakRotation = raw.breakRotation && typeof raw.breakRotation === "object" ? raw.breakRotation : null;
  return {
    ...state,
    breakRotation,
    breakSet: breakSetFor(state, breakRotation, raw.breakSet),
    storedBreakSet: raw.breakSet ?? null,
  };
}

function publish(state) {
  return {
    enabled: state.enabled,
    workMinutes: state.workMinutes,
    breakMinutes: state.breakMinutes,
    phase: state.phase,
    endsAt: state.endsAt,
    stopAfterBreak: state.stopAfterBreak,
    allowHosts: state.allowHosts,
    breakRotation: state.breakRotation ?? null,
    breakSet: state.phase === "break" ? state.breakSet ?? null : null,
  };
}

function same(a, b) {
  return (
    a.enabled === b.enabled &&
    a.workMinutes === b.workMinutes &&
    a.breakMinutes === b.breakMinutes &&
    a.phase === b.phase &&
    a.endsAt === b.endsAt &&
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
  await chrome.action.setBadgeText({ text: mins == null ? "" : String(mins) });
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

function notify(title, message) {
  chrome.notifications.create("breaklock-phase", {
    type: "basic",
    iconUrl: "icons/icon128.png",
    title,
    message,
    priority: 2,
  });
}

async function commit(prev, next) {
  const breakRotation = applyRotation(prev.breakRotation, next);
  const stored = { ...next, breakRotation, breakSet: snapshotSet(breakRotation.setId) };
  await chrome.storage.local.set(stored);
  await paint(stored);
  const motion = sessionPlan(prev.phase, stored.phase);
  if (motion === "inject") {
    notify("Breaklock", `Sites are closed for ${stored.breakMinutes} min.`);
    await reinforce();
  } else if (motion === "release") {
    await releaseTabs();
    if (stored.phase === "work") {
      notify("Back to work", `The next ${stored.workMinutes} min.`);
    } else {
      chrome.notifications.clear("breaklock-phase");
    }
  }
  return publish({ ...stored, storedBreakSet: stored.breakSet });
}

async function sync() {
  const prev = await read();
  const next = catchUp(prev, Date.now());
  const rotation = applyRotation(prev.breakRotation, next);
  const storedRotation = prev.breakRotation || {};
  const rotationSame =
    storedRotation.setId === rotation.setId &&
    storedRotation.breakId === rotation.breakId &&
    JSON.stringify(storedRotation.bag || []) === JSON.stringify(rotation.bag);
  if (!same(prev, next) || !rotationSame || breakSetNeedsPersist(next, rotation, prev.storedBreakSet)) {
    return commit(prev, next);
  }
  await paint(next);
  return publish(next);
}

async function resume() {
  const synced = await sync();
  if (resumePlan(synced, Date.now()) !== "reinforce") return synced;
  await reinforce(synced.allowHosts, true);
  return synced;
}

function isOwn(url) {
  return typeof url === "string" && url.startsWith(chrome.runtime.getURL(""));
}

async function injectTab(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["content.js"],
    injectImmediately: true,
  });
}

async function releaseTabs() {
  const tabs = await chrome.tabs.query({});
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

async function reinforce(allowHosts = [], skipAllowed = false) {
  const tabs = await chrome.tabs.query({});
  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id == null) return;
      const url = tab.url || tab.pendingUrl || "";
      if (isOwn(url)) return;
      const action = skipAllowed
        ? resumeTab(url, allowHosts)
        : tabPlan("break", { url, status: "complete" });
      if (action === "redirect") {
        try {
          await chrome.tabs.update(tab.id, { url: LOCK_URL() });
        } catch {
          /* internal pages can refuse */
        }
        return;
      }
      if (action === "inject") {
        try {
          await injectTab(tab.id);
        } catch {
          /* chrome web store and restricted pages */
        }
      }
    }),
  );
}

function trustedWebOrigin(sender) {
  if (!sender || typeof sender.url !== "string") return false;
  try {
    const origin = new URL(sender.url).origin;
    return APP_ORIGINS.some((pattern) => origin === pattern.replace(/\/\*$/, ""));
  } catch {
    return false;
  }
}

function onCommand(message, sender, sendResponse, external = false) {
  enqueue(async () => {
    if (external && !trustedWebOrigin(sender)) {
      sendResponse({ error: "rejected" });
      return;
    }
    const current = await sync();
    if (!message || message.type === "get") {
      sendResponse(current);
      return;
    }
    if (message.type === "enable") {
      const next = enable(current, Date.now());
      sendResponse(same(current, next) ? current : await commit(current, next));
      return;
    }
    if (message.type === "disable") {
      const next = disable(current, Date.now(), message.takeBreak === true);
      sendResponse({
        ...(same(current, next) ? current : await commit(current, next)),
        rejected: current.phase === "break",
      });
      return;
    }
    if (message.type === "settings") {
      if (current.phase === "break") {
        sendResponse(current);
        return;
      }
      let next = setMinutes(current, "work", message.workMinutes);
      next = setMinutes(next, "break", message.breakMinutes);
      next = setHosts(next, message.allowHosts);
      sendResponse(same(current, next) ? current : await commit(current, next));
      return;
    }
    sendResponse(current);
  }).catch((error) => {
    sendResponse({ error: String(error) });
  });
  return true;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => onCommand(message, sender, sendResponse, false));
chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) =>
  onCommand(message, sender, sendResponse, true),
);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "phase" || alarm.name === "watch" || alarm.name === "badge") enqueue(() => sync());
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  const url = info.url || tab.pendingUrl || tab.url || "";
  if (isOwn(url)) return;
  if (info.status !== "loading" && info.status !== "complete" && !shouldRedirect(url)) return;
  enqueue(async () => {
    const state = await sync();
    const action = tabPlan(state.phase, { url, status: info.status || "complete" });
    if (action === "redirect") {
      try {
        await chrome.tabs.update(tabId, { url: LOCK_URL() });
      } catch {
        /* ignore */
      }
      return;
    }
    if (action === "inject") {
      try {
        await injectTab(tabId);
      } catch {
        /* restricted page */
      }
    }
  });
});

chrome.runtime.onInstalled.addListener(() => enqueue(() => resume()));
chrome.runtime.onStartup.addListener(() => enqueue(() => resume()));
enqueue(() => resume());
