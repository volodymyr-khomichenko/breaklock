/* global chrome */
/* allowedHere() must match hostAllowed() in cycle.js. */
(function () {
  const policy = globalThis.__BREAKLOCK_POLICY__;
  const api = globalThis.__BREAKLOCK__ || {};
  if (!policy) return;
  if (api.installed) {
    api.sync();
    return;
  }

  const HOST_ID = "breaklock-lock-host";
  const SCREEN = `
        <div class="screen">
          <header>
            <strong class="brand"><svg xmlns="http://www.w3.org/2000/svg" class="mark" viewBox="0 0 100 100"><rect x="4" y="4" width="92" height="92" rx="18" fill="#2449D8"/><path d="M34 42V32A16 16 0 0 1 66 32V42" stroke="white" stroke-width="7" fill="none"/><rect x="24" y="40" width="52" height="39" rx="5" fill="white"/><path d="M44 50H34V60M56 50H66V60M34 63V69H44M66 63V69H56" stroke="#2449D8" stroke-width="4" fill="none"/><circle cx="50" cy="60" r="5" fill="#2449D8"/></svg>Breaklock</strong>
            <span class="status">BREAK IN PROGRESS</span>
          </header>
          <main>
            <section class="timer">
              <div class="eyebrow">TIME TO RECHARGE</div>
              <div class="countdown" id="time" role="timer">00:00</div>
              <div class="track" id="track" role="progressbar" aria-label="Break elapsed" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div id="progress"></div></div>
              <div class="unlock">Screen unlocks at <strong id="unlock"></strong></div>
            </section>
            <section class="message">
              <h1 id="slogan"></h1>
              <p id="subtitle"></p>
            </section>
            <section class="ideas">
              <h2>Make the most of your break</h2>
              <div class="cards" id="cards"></div>
            </section>
          </main>
          <footer>DEEP WORK. REAL BREAKS.</footer>
        </div>`;
  const CSS = `
          :host { all: initial; display: block; }
          :root,.screen{--paper:#fff;--mist:#F4F6FA;--ink:#111827;--muted:#526071;--line:#DCE1EA;--accent:#2449D8;font-family:Roboto,Arial,sans-serif;color:var(--ink);background:var(--paper)}*{box-sizing:border-box}body{margin:0}.screen{min-height:100svh;display:flex;flex-direction:column;padding:clamp(20px,3vw,48px)}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line);padding-bottom:22px;gap:12px}.brand{font-size:22px;letter-spacing:-.6px}.brand span{color:var(--accent)}.status,footer{font-size:11px;letter-spacing:1.6px;color:var(--muted);font-weight:500}main{width:min(100%,1000px);margin:auto;text-align:center;padding:clamp(30px,5vh,70px) 0}.eyebrow{color:var(--accent);font-size:12px;letter-spacing:3px;font-weight:700}.countdown{font-size:clamp(84px,13vw,184px);line-height:1.12;font-weight:700;letter-spacing:-.065em;font-variant-numeric:tabular-nums;white-space:nowrap;margin:10px 0 12px}.track{width:min(100%,360px);height:5px;border-radius:3px;background:var(--line);margin:auto;overflow:hidden}.track>div{height:100%;background:var(--accent);width:14.67%}.unlock{font-size:16px;color:var(--muted);margin-top:18px}.unlock strong{color:var(--ink)}.message{margin:clamp(30px,5vh,64px) 0 34px}.message h1{font-size:clamp(24px,3vw,38px);letter-spacing:-.035em;line-height:1.2;margin:0 0 12px}.message p{font-size:clamp(15px,1.6vw,19px);color:var(--muted);line-height:1.5;margin:0}.ideas{border-top:1px solid var(--line);padding-top:24px}.ideas h2{font-size:12px;letter-spacing:2px;text-transform:uppercase;color:var(--muted);font-weight:500;margin:0 0 20px}.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.activity{background:var(--mist);border-radius:12px;padding:20px;text-align:left;min-height:104px}.activity-head{display:flex;gap:10px;align-items:center;font-size:16px;font-weight:700}.activity svg{width:24px;height:24px;flex:none;stroke:var(--accent);fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.activity p{color:var(--muted);font-size:14px;line-height:1.45;margin:12px 0 0}footer{text-align:center;margin-top:12px}.preview{display:flex;gap:12px;justify-content:center;align-items:center;padding:16px;border-top:1px solid var(--line);font-size:13px;color:var(--muted);flex-wrap:wrap}.preview button{font:inherit;background:var(--accent);color:white;border:0;border-radius:4px;padding:8px 14px;cursor:pointer}@media(max-width:600px){.cards{grid-template-columns:1fr;gap:8px}.activity{padding:14px;min-height:auto}.activity p{margin:5px 0 0 34px}.status{font-size:9px;letter-spacing:.7px}.message{margin:28px 0}.screen{padding:20px}.countdown{font-size:clamp(76px,22vw,120px)}}@media(prefers-reduced-motion:reduce){*{scroll-behavior:auto}}
.brand{display:flex;align-items:center;gap:10px}.brand .mark{width:28px;height:28px;display:block}.activity{pointer-events:none}
          .screen { height: 100vh; overflow: auto; }
        `;

  const HOST_CSS =
    "#breaklock-lock-host{position:fixed !important;inset:0 !important;width:100vw !important;height:100vh !important;z-index:2147483647 !important;display:block !important;pointer-events:auto !important;margin:0 !important;border:0 !important;padding:0 !important;background:transparent !important}";

  let phase = "off";
  let endsAt = null;
  let allowHosts = [];
  let breakMinutes = 15;
  let breakSet = null;
  let shownSetId = null;
  let host = null;
  let timeEl = null;
  let barEl = null;
  let trackEl = null;
  let unlockEl = null;
  let sloganEl = null;
  let subtitleEl = null;
  let cardsEl = null;
  let observer = null;
  let timers = [];
  let armed = false;
  let overflowHeld = null;
  let hostSheet = null;

  function format(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  function allowedHere() {
    const name = location.hostname.toLowerCase().replace(/^www\./, "");
    return allowHosts.some((allow) => name === allow || name.endsWith(`.${allow}`));
  }

  function actionNow(now = Date.now()) {
    return policy.documentAction(phase, endsAt, now, location.href, allowHosts);
  }

  function blockKeys(event) {
    if (actionNow() !== "lock") return;
    event.preventDefault();
    event.stopPropagation();
  }

  function progress() {
    const duration = Math.max(1, breakMinutes * 60000);
    if (endsAt == null) return 0;
    const remaining = Math.min(duration, Math.max(0, endsAt - Date.now()));
    return Math.min(100, Math.max(0, ((duration - remaining) / duration) * 100));
  }

  function unlockText() {
    if (endsAt == null) return "";
    const end = new Date(endsAt);
    const now = new Date();
    const time = `${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`;
    const sameDay =
      end.getFullYear() === now.getFullYear() &&
      end.getMonth() === now.getMonth() &&
      end.getDate() === now.getDate();
    if (sameDay) return time;
    return `${new Intl.DateTimeFormat("en", { month: "short", day: "numeric" }).format(end)} ${time}`;
  }

  function mountSvg(icon, markup) {
    if (typeof markup !== "string" || !markup || /<script/i.test(markup)) return;
    const parsed = new DOMParser().parseFromString(
      `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`,
      "image/svg+xml",
    );
    const root = parsed.documentElement;
    if (!root || root.getElementsByTagName("parsererror").length) return;
    for (const child of [...root.childNodes]) icon.appendChild(document.importNode(child, true));
  }

  function fillCopy() {
    if (!sloganEl || !breakSet || shownSetId === breakSet.id) return;
    shownSetId = breakSet.id;
    sloganEl.textContent = breakSet.slogan || "";
    subtitleEl.textContent = breakSet.subtitle || "";
    cardsEl.replaceChildren();
    for (const activity of breakSet.activities || []) {
      const card = document.createElement("div");
      card.className = "activity";
      const head = document.createElement("div");
      head.className = "activity-head";
      const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      icon.setAttribute("viewBox", "0 0 24 24");
      icon.setAttribute("aria-hidden", "true");
      mountSvg(icon, typeof activity.svg === "string" ? activity.svg : "");
      const title = document.createElement("span");
      title.textContent = activity.title || "";
      head.append(icon, title);
      const copy = document.createElement("p");
      copy.textContent = activity.description || "";
      card.append(head, copy);
      cardsEl.append(card);
    }
  }

  function place() {
    const parent = document.fullscreenElement || document.documentElement;
    if (!parent || !host) return;
    if (host.parentNode !== parent || parent.lastElementChild !== host) parent.appendChild(host);
  }

  function screenNode() {
    const parsed = new DOMParser().parseFromString(SCREEN, "text/html");
    return parsed.body.firstElementChild;
  }

  function ensure() {
    if (phase !== "break" || allowedHere() || actionNow() !== "lock") return;
    if (!host || !host.isConnected) {
      host = document.createElement("div");
      host.id = HOST_ID;
      host.setAttribute("role", "dialog");
      host.setAttribute("aria-modal", "true");
      host.setAttribute("aria-label", "Breaklock");
      const shadow = host.attachShadow({ mode: "closed" });
      policy.attachConstructableSheet(shadow, CSS);
      const screen = screenNode();
      if (!screen) return;
      shadow.append(screen);
      timeEl = shadow.getElementById("time");
      barEl = shadow.getElementById("progress");
      trackEl = shadow.getElementById("track");
      unlockEl = shadow.getElementById("unlock");
      sloganEl = shadow.getElementById("slogan");
      subtitleEl = shadow.getElementById("subtitle");
      cardsEl = shadow.getElementById("cards");
      fillCopy();
      host.addEventListener("contextmenu", (event) => event.preventDefault());
    }
    place();
    if (!hostSheet) hostSheet = policy.attachConstructableSheet(document, HOST_CSS);
    if (document.documentElement) {
      overflowHeld = policy.lockPageOverflow(document.documentElement.style, overflowHeld);
    }
    if (timeEl && endsAt != null) {
      timeEl.textContent = format(endsAt - Date.now());
      const pct = progress();
      if (barEl) barEl.style.width = `${pct}%`;
      if (trackEl) trackEl.setAttribute("aria-valuenow", String(Math.round(pct)));
      if (unlockEl) unlockEl.textContent = unlockText();
    }
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => undefined);
    }
  }

  function remove() {
    host?.remove();
    host = null;
    timeEl = null;
    barEl = null;
    trackEl = null;
    unlockEl = null;
    sloganEl = null;
    subtitleEl = null;
    cardsEl = null;
    shownSetId = null;
    if (hostSheet) {
      policy.detachConstructableSheet(document, hostSheet);
      hostSheet = null;
    }
    if (document.documentElement) {
      overflowHeld = policy.restorePageOverflow(document.documentElement.style, overflowHeld);
    }
  }

  function onFullscreen() {
    if (phase === "break" && !allowedHere()) ensure();
  }

  function onShow() {
    sync();
  }

  function poke() {
    try {
      const pending = chrome.runtime.sendMessage({ type: "get" });
      if (pending && typeof pending.catch === "function") pending.catch(() => undefined);
    } catch {
      /* the worker can be suspended */
    }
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
      if (actionNow() === "lock") place();
    });
    if (document.documentElement) watch();
    else document.addEventListener("DOMContentLoaded", watch, { once: true });
    timers.push(setInterval(render, 250));
    timers.push(setInterval(poke, 15000));
  }

  function disarm() {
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

  function release() {
    remove();
    disarm();
  }

  function render() {
    const action = actionNow();
    if (action === "ignore") {
      release();
      return;
    }
    if (action === "unlock") {
      const missedDeadline = phase === "break";
      release();
      if (missedDeadline) poke();
      return;
    }
    arm();
    fillCopy();
    ensure();
  }

  function applyStorage(data) {
    phase = data.phase === "work" || data.phase === "break" ? data.phase : "off";
    endsAt = typeof data.endsAt === "number" ? data.endsAt : null;
    breakMinutes = typeof data.breakMinutes === "number" ? data.breakMinutes : 15;
    allowHosts = Array.isArray(data.allowHosts)
      ? data.allowHosts.filter((item) => typeof item === "string")
      : typeof data.allowHost === "string" && data.allowHost
        ? [data.allowHost]
        : [];
    breakSet = data.breakSet && typeof data.breakSet === "object" ? data.breakSet : null;
    render();
  }

  function sync() {
    try {
      chrome.storage.local.get(
        ["phase", "endsAt", "breakMinutes", "allowHosts", "allowHost", "breakSet"],
        (data) => {
          if (chrome.runtime.lastError || !data) {
            if (phase === "break" && typeof endsAt === "number" && Date.now() >= endsAt) release();
            return;
          }
          applyStorage(data);
        },
      );
    } catch {
      if (phase === "break" && typeof endsAt === "number" && Date.now() >= endsAt) release();
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message && message.type === "release") release();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      area === "local" &&
      (changes.phase || changes.endsAt || changes.breakMinutes || changes.allowHosts || changes.allowHost || changes.breakSet)
    ) {
      sync();
    }
  });

  api.installed = true;
  api.sync = sync;
  globalThis.__BREAKLOCK__ = api;
  sync();
})();
