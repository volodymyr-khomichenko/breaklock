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
  let lockEl = null;
  let headlineEl = null;
  let detailEl = null;
  let cardEl = null;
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

  function parseRest(raw) {
    if (typeof raw !== "string" || !raw.startsWith("{")) return null;
    try {
      const data = JSON.parse(raw);
      const themes = ["shore", "sage", "dune", "dusk", "lagoon", "dawn"];
      if (typeof data?.headline !== "string" || typeof data?.description !== "string") return null;
      if (!themes.includes(data.theme)) return null;
      return data;
    } catch {
      return null;
    }
  }

  function fillCopy() {
    const message = parseRest(restCue);
    if (lockEl) lockEl.className = `lock theme-${message?.theme || "shore"}`;
    if (cardEl) cardEl.hidden = !message;
    if (headlineEl) headlineEl.textContent = message ? message.headline : "";
    if (detailEl) detailEl.textContent = message ? message.description : "";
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
            --sky: #c5e4dc; --sand: #f6d7b8; --glow: rgba(255, 214, 168, 0.85);
            --pool: rgba(162, 210, 204, 0.7); --ink: #16324a; --quiet: #3e5668;
            position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
            box-sizing: border-box; overflow: hidden; padding: 24px; text-align: center;
            color: var(--ink);
            background: linear-gradient(180deg, var(--sky) 0%, #f7f3ea 46%, var(--sand) 100%);
            font-family: Roboto, Arial, sans-serif;
          }
          .theme-sage { --sky: #d7eadc; --sand: #e4f0df; --glow: rgba(255, 226, 186, 0.8); --pool: rgba(176, 214, 184, 0.75); }
          .theme-dune { --sky: #f6e6cf; --sand: #f6c9a2; --glow: rgba(255, 196, 150, 0.85); --pool: rgba(244, 214, 176, 0.7); }
          .theme-dusk { --sky: #ddd8f0; --sand: #f6e3ea; --glow: rgba(244, 214, 228, 0.85); --pool: rgba(198, 196, 230, 0.72); }
          .theme-lagoon { --sky: #c9ebe6; --sand: #d7f0e4; --glow: rgba(255, 228, 196, 0.75); --pool: rgba(150, 214, 206, 0.75); }
          .theme-dawn { --sky: #fde7cf; --sand: #f8d0b0; --glow: rgba(255, 186, 150, 0.8); --pool: rgba(250, 220, 190, 0.7); }
          .sun, .wash { position: absolute; border-radius: 50%; pointer-events: none; }
          .sun { width: min(70vw, 520px); height: min(70vw, 520px); right: -8vw; bottom: -18vh; background: var(--glow); }
          .wash { width: min(80vw, 640px); height: min(54vw, 420px); left: -12vw; top: -16vh; background: var(--pool); }
          .stage { position: relative; z-index: 1; display: flex; flex-direction: column; align-items: center; width: min(100%, 640px); }
          .kicker, .time, .note, .headline, .detail, .except { margin: 0; }
          .kicker { font-size: 13px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--quiet); }
          .time { margin-top: 8px; color: var(--ink); font-size: clamp(56px, 14vw, 104px); font-weight: 700; letter-spacing: -0.03em; line-height: 0.95; font-variant-numeric: tabular-nums; }
          .card { width: min(100%, 520px); margin-top: 22px; padding: 16px 18px 18px; border-radius: 18px; background: rgba(255, 255, 255, 0.82); }
          .card[hidden] { display: none; }
          .headline { color: var(--ink); font-size: clamp(20px, 4vw, 28px); font-weight: 700; line-height: 1.25; }
          .detail { margin-top: 8px; color: var(--quiet); font-size: clamp(14px, 2.4vw, 16px); font-weight: 400; line-height: 1.45; }
          .note { max-width: 520px; margin-top: 16px; color: var(--quiet); font-size: 14px; line-height: 1.4; }
          .except { max-width: 520px; margin-top: 8px; color: var(--quiet); font-size: 13px; line-height: 1.4; }
        </style>
        <div class="lock theme-shore" id="lock">
          <div class="sun"></div>
          <div class="wash"></div>
          <div class="stage">
            <p class="kicker">Break</p>
            <p class="time" id="time">00:00</p>
            <div class="card" id="card" hidden>
              <p class="headline" id="headline"></p>
              <p class="detail" id="detail"></p>
            </div>
            <p class="note" id="note">Protect your focus. Break with discipline.</p>
            <p class="except" id="except"></p>
          </div>
        </div>
      `;
      lockEl = shadow.getElementById("lock");
      timeEl = shadow.getElementById("time");
      cardEl = shadow.getElementById("card");
      headlineEl = shadow.getElementById("headline");
      detailEl = shadow.getElementById("detail");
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
    lockEl = null;
    cardEl = null;
    headlineEl = null;
    detailEl = null;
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
