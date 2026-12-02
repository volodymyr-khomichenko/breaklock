import { catchUp, hostAllowed } from "./cycle.js";

/** True only when the lock may be drawn. Allowed hosts stay untouched. */
export function shouldEnsure(phase, pageHost, allowHosts) {
  return phase === "break" && !hostAllowed(pageHost, allowHosts);
}

/**
 * Browser-owned pages stay under the user's control. The extension never
 * redirects or covers them, including the Chrome Web Store.
 * @param {string} url
 */
export function isProtectedBrowserPage(url) {
  if (!url || typeof url !== "string") return false;
  if (/^(chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|brave|opera|vivaldi|arc|about|view-source):/i.test(url)) {
    return true;
  }
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "chromewebstore.google.com") return true;
    if (parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore")) return true;
  } catch {
    return true;
  }
  return false;
}

/** Forced redirects are not used. Browser pages are left where the user put them. */
export function shouldRedirect(_url) {
  return false;
}

/**
 * What to do with a tab change.
 * @returns {"redirect" | "inject" | "none"}
 */
export function tabPlan(phase, info) {
  const url = info?.url || "";
  if (phase !== "break") return "none";
  if (isProtectedBrowserPage(url)) return "none";
  if (info?.status !== "loading" && info?.status !== "complete") return "none";
  if (!url.startsWith("http://") && !url.startsWith("https://")) return "none";
  return "inject";
}

/**
 * What a phase change means for open tabs.
 * @returns {"inject" | "release" | "none"}
 */
export function sessionPlan(prevPhase, nextPhase) {
  if (prevPhase !== "break" && nextPhase === "break") return "inject";
  if (prevPhase === "break" && nextPhase !== "break") return "release";
  return "none";
}

/**
 * Service-worker start while a break may already be stored.
 * "reinforce" re-locks open tabs. "transition" means the break already ended.
 * @returns {"reinforce" | "transition" | "none"}
 */
export function resumePlan(state, now) {
  if (!state || state.phase !== "break") return "none";
  const next = catchUp(state, now);
  return next.phase === "break" ? "reinforce" : "transition";
}

/**
 * Restart lock for one open tab. Allowed hosts and browser pages are left alone.
 * @returns {"redirect" | "inject" | "none"}
 */
export function resumeTab(url, allowHosts) {
  if (isProtectedBrowserPage(url)) return "none";
  if (typeof url !== "string" || (!url.startsWith("http://") && !url.startsWith("https://"))) {
    return "none";
  }
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    return "none";
  }
  if (hostAllowed(host, allowHosts)) return "none";
  return "inject";
}

/**
 * Decide from the tab as it is now, not from the URL that was queued.
 * A navigation that has started toward an allowed or browser page waits.
 * @returns {"inject" | "none"}
 */
export function planLiveInjection(phase, tab, allowHosts) {
  if (phase !== "break" || !tab) return "none";
  const current = typeof tab.url === "string" ? tab.url : "";
  const pending = typeof tab.pendingUrl === "string" ? tab.pendingUrl : "";
  if (pending && pending !== current) {
    if (resumeTab(pending, allowHosts) !== "inject") return "none";
    if (current && resumeTab(current, allowHosts) !== "inject") return "none";
    return "inject";
  }
  return resumeTab(current || pending, allowHosts) === "inject" ? "inject" : "none";
}
