const COMMANDS = new Set(["get", "enable", "disable", "extend-focus", "settings", "acknowledge-setup", "open-app"]);

function isPlain(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Origin Chrome reports for an external page. Empty when it cannot be trusted. */
export function messageOrigin(sender) {
  const origin = typeof sender?.origin === "string" ? sender.origin : "";
  let fromUrl = "";
  if (typeof sender?.url === "string" && sender.url) {
    try {
      fromUrl = new URL(sender.url).origin;
    } catch {
      return "";
    }
  }
  if (origin && fromUrl && origin !== fromUrl) return "";
  return origin || fromUrl;
}

export function originAllowed(origin, patterns) {
  if (!origin || !Array.isArray(patterns)) return false;
  return patterns.some((pattern) => origin === String(pattern).replace(/\/\*$/, ""));
}

/** Web pages on the Breaklock origins only. Other extensions are rejected. */
export function externalSenderAllowed(sender, patterns, ownId) {
  if (!sender || typeof sender !== "object") return false;
  if (sender.id && sender.id !== ownId) return false;
  return originAllowed(messageOrigin(sender), patterns);
}

/**
 * Accept only the timer commands the popup and the website send.
 * @returns {{ type: string, endsAt?: number, takeBreak?: boolean, version?: string, workMinutes?: number, breakMinutes?: number, allowHosts?: string[] } | null}
 */
export function parseCommand(message) {
  if (!isPlain(message) || !COMMANDS.has(message.type)) return null;
  if (message.type === "acknowledge-setup") {
    return typeof message.version === "string" ? { type: message.type, version: message.version } : null;
  }
  if (message.type === "disable") {
    if ("takeBreak" in message && typeof message.takeBreak !== "boolean") return null;
    return { type: "disable", takeBreak: message.takeBreak === true };
  }
  if (message.type === "extend-focus") {
    return Number.isSafeInteger(message.endsAt) ? { type: message.type, endsAt: message.endsAt } : null;
  }
  if (message.type === "settings") {
    const { workMinutes, breakMinutes, allowHosts } = message;
    if (workMinutes != null && (typeof workMinutes !== "number" || !Number.isFinite(workMinutes))) return null;
    if (breakMinutes != null && (typeof breakMinutes !== "number" || !Number.isFinite(breakMinutes))) return null;
    if (allowHosts != null) {
      if (!Array.isArray(allowHosts) || allowHosts.some((item) => typeof item !== "string")) return null;
    }
    return { type: "settings", workMinutes, breakMinutes, allowHosts };
  }
  return { type: message.type };
}
