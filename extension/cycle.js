/**
 * @typedef {"off" | "work" | "break"} Phase
 * @typedef {{
 *   enabled: boolean,
 *   workMinutes: number,
 *   breakMinutes: number,
 *   phase: Phase,
 *   endsAt: number | null,
 *   stopAfterBreak: boolean,
 *   allowHosts: string[]
 * }} PhaseState
 */

export const LIMITS = {
  work: [1, 180],
  break: [1, 120],
};

/**
 * @param {"work" | "break"} kind
 * @param {unknown} value
 */
export function clampMinutes(kind, value) {
  const [min, max] = LIMITS[kind];
  const fallback = kind === "work" ? 30 : 15;
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * @param {unknown} value
 */
export function normalizeHost(value) {
  if (typeof value !== "string") return "";
  let host = value.trim().toLowerCase();
  host = host.replace(/^[a-z]+:\/\//, "");
  host = host.split("/")[0]?.split("?")[0]?.split("#")[0] ?? "";
  host = host.replace(/:\d+$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || host.includes("..")) return "";
  return host;
}

export const MAX_HOSTS = 5;

/**
 * @param {unknown} value
 * @param {unknown} [legacy]
 */
export function normalizeHosts(value, legacy) {
  const list = [
    ...(Array.isArray(value) ? value : []),
    ...(typeof legacy === "string" && !Array.isArray(value) ? [legacy] : []),
  ];
  /** @type {string[]} */
  const hosts = [];
  for (const item of list) {
    const host = normalizeHost(item);
    if (host && !hosts.includes(host)) hosts.push(host);
  }
  return hosts.slice(0, MAX_HOSTS);
}

/**
 * @param {string} pageHost
 * @param {string[] | string} allowHosts
 */
export function hostAllowed(pageHost, allowHosts) {
  const list = Array.isArray(allowHosts)
    ? allowHosts
    : typeof allowHosts === "string" && allowHosts
      ? [allowHosts]
      : [];
  if (!pageHost) return false;
  const host = pageHost.toLowerCase().replace(/^www\./, "");
  return list.some((allow) => allow && (host === allow || host.endsWith(`.${allow}`)));
}

/**
 * @param {unknown} raw
 * @returns {PhaseState}
 */
export function normalize(raw) {
  const src = raw && typeof raw === "object" ? /** @type {Record<string, unknown>} */ (raw) : {};
  const workMinutes = clampMinutes("work", src.workMinutes);
  const breakMinutes = clampMinutes("break", src.breakMinutes);
  const allowHosts = normalizeHosts(src.allowHosts, src.allowHost);
  const phase = src.phase === "work" || src.phase === "break" ? src.phase : "off";
  const endsAt = typeof src.endsAt === "number" && Number.isFinite(src.endsAt) ? src.endsAt : null;
  const enabled = src.enabled === true && phase !== "off" && endsAt != null;
  if (!enabled) {
    return {
      enabled: false,
      workMinutes,
      breakMinutes,
      phase: "off",
      endsAt: null,
      stopAfterBreak: false,
      allowHosts,
    };
  }
  return {
    enabled: true,
    workMinutes,
    breakMinutes,
    phase,
    endsAt,
    stopAfterBreak: phase === "break" && src.stopAfterBreak === true,
    allowHosts,
  };
}

/**
 * @param {PhaseState} state
 * @param {number} now
 * @returns {PhaseState}
 */
export function catchUp(state, now) {
  if (!state.enabled || state.phase === "off" || state.endsAt == null) return state;
  const next = { ...state };
  let guard = 0;
  while (next.endsAt != null && now >= next.endsAt && guard < 48) {
    if (next.phase === "work") {
      next.phase = "break";
      next.endsAt += next.breakMinutes * 60000;
    } else if (next.stopAfterBreak) {
      next.enabled = false;
      next.phase = "off";
      next.endsAt = null;
      next.stopAfterBreak = false;
      break;
    } else {
      next.phase = "work";
      next.endsAt += next.workMinutes * 60000;
    }
    guard += 1;
  }
  return next;
}

/**
 * @param {PhaseState} state
 * @param {number} now
 * @returns {PhaseState}
 */
export function enable(state, now) {
  if (state.enabled && state.phase !== "off") return state;
  return {
    ...state,
    enabled: true,
    phase: "work",
    endsAt: now + state.workMinutes * 60000,
    stopAfterBreak: false,
  };
}

/**
 * @param {PhaseState} state
 * @param {number} [now]
 * @param {boolean} [takeBreak]
 * @returns {PhaseState}
 */
export function disable(state, now = Date.now(), takeBreak = false) {
  if (state.phase === "break") return state;
  if (state.phase === "work" && takeBreak) {
    return {
      ...state,
      phase: "break",
      endsAt: now + state.breakMinutes * 60000,
      stopAfterBreak: true,
    };
  }
  return { ...state, enabled: false, phase: "off", endsAt: null, stopAfterBreak: false };
}

/**
 * @param {PhaseState} state
 * @param {"work" | "break"} kind
 * @param {unknown} value
 * @returns {PhaseState}
 */
export function setMinutes(state, kind, value) {
  if (state.phase === "break") return state;
  const key = kind === "work" ? "workMinutes" : "breakMinutes";
  return { ...state, [key]: clampMinutes(kind, value) };
}

/**
 * @param {PhaseState} state
 * @param {unknown} values
 * @returns {PhaseState}
 */
export function setHosts(state, values) {
  if (state.phase === "break") return state;
  return { ...state, allowHosts: normalizeHosts(values) };
}

/** @param {number} ms */
export function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(s).padStart(2, "0");
  if (h > 0) return `${h}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}
