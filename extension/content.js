/* global chrome */
/* allowedHere() must match hostAllowed() in cycle.js. */
(function () {
  const api = globalThis.__BREAKLOCK__ || {};
  if (api.installed) {
    api.sync();
    return;
  }

  const HOST_ID = "breaklock-lock-host";
  let phase = "off";
  let endsAt = null;
  let allowHosts = [];
  let restCue = "";
  let quoteEl = null;
  let exceptEl = null;
  let host = null;
  let timeEl = null;
  let observer = null;
  let timers = [];
  let armed = false;

  function format(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = String(m).padStart(2, "0");
    const ss = String(s).padStart(2, "0");
    return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }

  function allowedHere() {
    const name = location.hostname.toLowerCase().replace(/^www\./, "");
    return allowHosts.some((allow) => name === allow || name.endsWith(`.${allow}`));
  }

  function blockKeys(event) {
    if (phase !== "break" || allowedHere()) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function fillCopy() {
    if (quoteEl) quoteEl.textContent = restCue;
    if (exceptEl) exceptEl.textContent = allowHosts.length ? `Except ${allowHosts.join(", ")}.` : "";
  }

  function place() {
    const parent = document.fullscreenElement || document.documentElement;
    if (!parent || !host) return;
    if (host.parentNode !== parent || parent.lastElementChild !== host) parent.appendChild(host);
  }

  function ensure() {
    if (phase !== "break" || allowedHere()) return;
    if (!host || !host.isConnected) {
      host = document.createElement("div");
      host.id = HOST_ID;
      host.setAttribute("role", "dialog");
      host.setAttribute("aria-modal", "true");
      host.setAttribute("aria-label", "Breaklock");
      const locked = [
        ["position", "fixed"],
        ["inset", "0"],
        ["width", "100vw"],
        ["height", "100vh"],
        ["z-index", "2147483647"],
        ["display", "block"],
        ["pointer-events", "auto"],
      ];
      for (const [prop, value] of locked) host.style.setProperty(prop, value, "important");
      const shadow = host.attachShadow({ mode: "closed" });
      shadow.innerHTML = `
        <style>
          :host { all: initial; }
          .lock {
            position: fixed;
            inset: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            box-sizing: border-box;
            padding: 24px;
            background: #2449d8;
            color: #ffffff;
            text-align: center;
            font-family: Roboto, Arial, sans-serif;
          }
          .kicker {
            margin: 0;
            font-size: 28px;
            font-weight: 600;
          }
          .time {
            margin: 20px 0 0;
            font-size: clamp(72px, 18vw, 120px);
            font-weight: 700;
            letter-spacing: -0.03em;
            line-height: 1;
            font-variant-numeric: tabular-nums;
          }
          .note {
            max-width: 640px;
            margin: 28px 0 0;
            font-size: 18px;
            line-height: 1.45;
          }
          .quote {
            max-width: 640px;
            margin: 20px 0 0;
            font-size: 16px;
            line-height: 1.45;
          }
          .except {
            max-width: 520px;
            margin: 16px 0 0;
            font-size: 14px;
            line-height: 1.45;
          }
        </style>
        <div class="lock">
          <p class="kicker">Break</p>
          <p class="time" id="time">00:00</p>
          <p class="note" id="note">Protect your focus. Break with discipline.</p>
          <p class="quote" id="quote"></p>
          <p class="except" id="except"></p>
        </div>
      `;
      timeEl = shadow.getElementById("time");
      quoteEl = shadow.getElementById("quote");
      exceptEl = shadow.getElementById("except");
      fillCopy();
      host.addEventListener("contextmenu", (event) => event.preventDefault());
      host.addEventListener("wheel", (event) => event.preventDefault(), { passive: false });
      host.addEventListener("touchmove", (event) => event.preventDefault(), { passive: false });
    }
    place();
    document.documentElement.style.setProperty("overflow", "hidden", "important");
    if (timeEl && endsAt != null) timeEl.textContent = format(endsAt - Date.now());
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => undefined);
    }
  }

  function remove() {
    host?.remove();
    host = null;
    timeEl = null;
    quoteEl = null;
    exceptEl = null;
    document.documentElement.style.removeProperty("overflow");
  }

  function paint() {
    if (phase === "break" && !allowedHere()) ensure();
    else remove();
  }

  function onFullscreen() {
    if (phase === "break" && !allowedHere()) ensure();
  }

  function onShow() {
    sync();
  }

  function watch() {
    if (!document.documentElement || !observer) return;
    observer.observe(document.documentElement, { childList: true });
  }

  function arm() {
    if (armed) return;
    armed = true;
    window.addEventListener("keydown", blockKeys, true);
    window.addEventListener("keyup", blockKeys, true);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("fullscreenchange", onFullscreen);
    document.addEventListener("visibilitychange", onShow);
    observer = new MutationObserver(() => {
      if (phase === "break" && !allowedHere()) place();
    });
    if (document.documentElement) watch();
    else document.addEventListener("DOMContentLoaded", watch, { once: true });
    timers.push(setInterval(paint, 250));
    timers.push(
      setInterval(() => {
        if (phase === "break") chrome.runtime.sendMessage({ type: "get" }).catch(() => undefined);
      }, 5000),
    );
  }

  function release() {
    remove();
    observer?.disconnect();
    observer = null;
    for (const id of timers) clearInterval(id);
    timers = [];
    if (armed) {
      window.removeEventListener("keydown", blockKeys, true);
      window.removeEventListener("keyup", blockKeys, true);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("fullscreenchange", onFullscreen);
      document.removeEventListener("visibilitychange", onShow);
      armed = false;
    }
  }

  function sync() {
    chrome.storage.local.get(["phase", "endsAt", "allowHosts", "allowHost", "restCue"], (data) => {
      phase = data.phase === "work" || data.phase === "break" ? data.phase : "off";
      endsAt = typeof data.endsAt === "number" ? data.endsAt : null;
      allowHosts = Array.isArray(data.allowHosts)
        ? data.allowHosts.filter((item) => typeof item === "string")
        : typeof data.allowHost === "string" && data.allowHost
          ? [data.allowHost]
          : [];
      restCue = typeof data.restCue === "string" ? data.restCue : "";
      if (phase !== "break") {
        release();
        return;
      }
      arm();
      fillCopy();
      paint();
    });
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.type === "release") release();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && (changes.phase || changes.endsAt || changes.allowHosts || changes.allowHost || changes.restCue)) {
      sync();
    }
  });

  api.installed = true;
  api.sync = sync;
  globalThis.__BREAKLOCK__ = api;
  sync();
})();
