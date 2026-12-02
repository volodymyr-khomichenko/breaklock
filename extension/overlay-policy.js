/**
 * Classic script. Injected before content.js. Also loaded by the regression tests.
 * "unlock" before the deadline is not allowed: a missing end time keeps the cover.
 */
(function (root) {
  function overlayAction(phase, endsAt, now, allowed) {
    if (phase !== "break") return "unlock";
    if (allowed) return "ignore";
    if (typeof endsAt === "number" && Number.isFinite(endsAt) && now >= endsAt) return "unlock";
    return "lock";
  }

  function lockPageOverflow(style, held) {
    if (!style || held) return held || null;
    const saved = {
      value: style.getPropertyValue("overflow"),
      priority: style.getPropertyPriority("overflow"),
    };
    style.setProperty("overflow", "hidden", "important");
    return saved;
  }

  function restorePageOverflow(style, held) {
    if (!style || !held) return null;
    if (held.value) style.setProperty("overflow", held.value, held.priority || "");
    else style.removeProperty("overflow");
    return null;
  }

  root.__BREAKLOCK_POLICY__ = { overlayAction, lockPageOverflow, restorePageOverflow };
})(globalThis);
