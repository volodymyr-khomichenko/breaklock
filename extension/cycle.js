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
  if (!state.enabled || state.phase === "off" || state.endsAt == null || now < state.endsAt) return state;
  const work = state.workMinutes * 60000;
  const rest = state.breakMinutes * 60000;
  if (!(work > 0) || !(rest > 0)) return state;

  let phase = state.phase;
  let endsAt = state.endsAt;
  const stopAfter = state.stopAfterBreak === true;

  const finish = () => {
    if (phase === "work") {
      phase = "break";
      endsAt += rest;
      return false;
    }
    if (stopAfter) {
      phase = "off";
      endsAt = null;
      return true;
    }
    phase = "work";
    endsAt += work;
    return false;
  };

  const off = { ...state, enabled: false, phase: "off", endsAt: null, stopAfterBreak: false };
  if (finish()) return off;
  if (stopAfter) {
    if (now >= endsAt && finish()) return off;
    return { ...state, phase, endsAt, stopAfterBreak: phase === "break" };
  }
  if (now < endsAt) return { ...state, phase, endsAt, stopAfterBreak: false };

  const cycle = work + rest;
  endsAt += Math.floor((now - endsAt) / cycle) * cycle;
  if (now >= endsAt) finish();
  if (endsAt != null && now >= endsAt) finish();
  return { ...state, phase, endsAt, stopAfterBreak: false };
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

/** Total minutes and seconds, shared by the popup, app, and break screen. */
export function formatRemaining(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
