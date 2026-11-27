import { catchUp, hostAllowed } from "./cycle.js";

/** True only when the lock may be drawn. Allowed hosts stay untouched. */
export function shouldEnsure(phase, pageHost, allowHosts) {
  return phase === "break" && !hostAllowed(pageHost, allowHosts);
}

export function shouldRedirect(url) {
  if (!url || typeof url !== "string") return false;
  return (
    url === "about:blank" ||
    url.startsWith("https://chromewebstore.google.com") ||
    url.startsWith("https://chrome.google.com/webstore") ||
    url.startsWith("chrome://newtab") ||
    url.startsWith("chrome://new-tab-page") ||
    url.startsWith("chrome-search://")
  );
}

/**
 * What to do with a tab change.
 * @returns {"redirect" | "inject" | "none"}
 */
export function tabPlan(phase, info) {
  const url = info?.url || "";
  if (phase !== "break") return "none";
  if (shouldRedirect(url)) return "redirect";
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
 * Restart lock for one open tab. Allowed hosts are left alone.
 * @returns {"redirect" | "inject" | "none"}
 */
export function resumeTab(url, allowHosts) {
  if (shouldRedirect(url)) return "redirect";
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
