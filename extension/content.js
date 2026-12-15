/* global chrome */
(function () {
  const policy = globalThis.__BREAKLOCK_POLICY__;
  const api = globalThis.__BREAKLOCK__ || {};
  if (!policy) return;
  if (api.installed) {
    api.sync();
    return;
  }

  const HOST_ID = "breaklock-lock-host";
  const topFrame = window === window.top;
  const inheritedFrame = !topFrame && /^about:(blank|srcdoc)$/.test(location.href);
  // Chrome's origin fallback also matches blob:, data:, and filesystem:.
  // Limit Breaklock to HTTP(S) documents and the inherited frames it supports.
  if (!/^https?:$/.test(location.protocol) && !inheritedFrame) return;
  const EARLY_EVENTS = [
    "keydown", "keypress", "keyup", "beforeinput", "compositionstart", "paste", "cut",
    "pointerdown", "pointerup", "click", "gotpointercapture", "lostpointercapture",
  ];
  const BREAK_EVENTS = [
    "drop", "dragstart", "mousedown", "mouseup", "auxclick", "dblclick", "contextmenu",
    "touchstart", "touchmove", "touchend", "wheel",
  ];
  const capture = { capture: true, passive: false };
  // Keep the shared break layout in sync with break.css. The closed shadow uses
  // a constructable stylesheet so site CSP cannot prevent the cover from rendering.
  const CSS = `
          :host { all: initial; display: block !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; max-width: none !important; max-height: none !important; z-index: 2147483647 !important; pointer-events: auto !important; margin: 0 !important; border: 0 !important; padding: 0 !important; background: transparent !important; }
:root, .screen {
  --paper: #fff;
  --mist: #F4F6FA;
  --ink: #111827;
  --muted: #526071;
  --line: #DCE1EA;
  --accent: #2449D8;
  font-family: Roboto, Arial, sans-serif;
  color: var(--ink);
  background: var(--paper);
}
* { box-sizing: border-box; }
body { margin: 0; }
.screen {
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  padding: clamp(12px, 2.8svh, 32px) clamp(12px, 4vw, 32px);
}
.screen > :is(header, main, footer) {
  flex: none;
  width: min(100%, 48rem);
  margin-inline: auto;
}
.screen > header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding-bottom: clamp(8px, 1.6svh, 16px);
  border-bottom: 1px solid var(--line);
}
.brand { display: flex; align-items: center; gap: 8px; font-size: 1.375rem; letter-spacing: -.6px; }
.brand .mark { width: 28px; height: 28px; display: block; }
.status, .screen > footer {
  font-size: .6875rem;
  letter-spacing: 1.6px;
  color: var(--muted);
  font-weight: 500;
}
.status { text-align: right; }
.screen > main {
  margin-block: auto;
  padding-block: clamp(12px, 2.5svh, 24px);
  text-align: center;
}
.eyebrow { color: var(--accent); font-size: .75rem; letter-spacing: 3px; font-weight: 700; }
.countdown {
  font-size: min(clamp(4rem, 20svh, 9.5rem), 22vw);
  line-height: 1.04;
  font-weight: 700;
  letter-spacing: -.065em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  margin: 5px 0 8px;
}
.track { width: min(100%, 360px); height: 5px; border-radius: 3px; background: var(--line); margin: auto; overflow: hidden; }
.track > div { height: 100%; background: var(--accent); width: 14.67%; }
.unlock { font-size: .9375rem; color: var(--muted); margin-top: 9px; }
.unlock strong { color: var(--ink); }
.message { margin: clamp(12px, 2.8svh, 32px) 0 clamp(12px, 2.2svh, 24px); }
.message h1 { font-size: clamp(1.375rem, 3vw, 2rem); letter-spacing: -.035em; line-height: 1.16; margin: 0 0 6px; }
.message p { font-size: clamp(.875rem, 1.65vw, 1.0625rem); color: var(--muted); line-height: 1.4; margin: 0; }
.ideas { border-top: 1px solid var(--line); padding-top: clamp(10px, 1.8svh, 18px); }
.ideas h2 { font-size: .75rem; letter-spacing: 2px; text-transform: uppercase; font-weight: 500; margin: 0 0 10px; }
.cards { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 10px; }
.activity { background: var(--mist); border-radius: 12px; padding: 12px; text-align: left; pointer-events: none; }
.activity-head { display: flex; gap: 7px; align-items: center; font-size: 1rem; font-weight: 700; }
.activity svg { width: 22px; height: 22px; flex: none; stroke: var(--accent); fill: none; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.activity p { color: var(--muted); font-size: .875rem; line-height: 1.35; margin: 5px 0 0; }
.screen > footer { text-align: center; }
.demo-disclosure { margin: 4px 0 0; }
.preview{display:flex;gap:12px;justify-content:center;align-items:center;padding:16px;border-top:1px solid var(--line);font-size:13px;color:var(--muted);flex-wrap:wrap}.preview button{font:inherit;background:var(--accent);color:white;border:0;border-radius:4px;padding:8px 14px;cursor:pointer}
@media (max-width: 600px) {
  .cards { grid-template-columns: 1fr; gap: 6px; }
  .activity { padding: 8px 10px; }
  .activity p { margin: 2px 0 0 29px; }
  .brand { font-size: 1.125rem; }
  .status { font-size: .625rem; letter-spacing: .7px; }
}
@media (prefers-reduced-motion: reduce) { * { scroll-behavior: auto; } }

.feedback{max-width:650px;margin:6px auto 0;font-size:.8125rem;letter-spacing:normal;line-height:1.5;color:var(--muted)}
.feedback-toggle{display:block;margin:0 0 2px auto;border:0;padding:2px 0;background:none;color:var(--muted);font:inherit;font-size:.75rem;cursor:pointer;text-decoration:underline;text-underline-offset:2px}
.feedback-content{font-size:.875rem}
.feedback-content p{margin:2px 0 0}
.feedback a{color:var(--accent);text-underline-offset:2px}
.feedback .review-link{font-weight:500}
.feedback-star{margin-right:4px}
.feedback .feedback-contact{font-size:.8125rem}
          .screen { height: 100%; min-height: 0; overflow: auto; overscroll-behavior: contain; }
          .screen[popover] { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; border: 0; }
          .screen::backdrop { background: transparent; pointer-events: none; }
        `;

  let phase = "off";
  let endsAt = null;
  let allowHosts = [];
  let breakMinutes = 15;
  let breakSet = null;
  let reviewCopy = null;
  let reviewCopyEl = null;
  let reviewLink = null;
  let authorLink = null;
  let feedbackToggle = null;
  let feedbackContent = null;
  let feedbackHidden = false;
  let pressedFeedback = null;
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
  const topOrigin = topFrame ? "" : policy.topFrameOrigin(location.ancestorOrigins);
  let frameContext = null;
  let frameContextDenied = false;
  let pendingTabUrl = "";
  let screen = null;
  let pointerSink = null;
  let frameContextRequest = null;
  let shadowRoot = null;
  let shadowSheet = null;
  function format(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  function actionNow(now = Date.now()) {
    if (topFrame) {
      if (phase === "break" && policy.isAuthorWebsite(location.href)) return "ignore";
      return policy.documentAction(phase, endsAt, now, location.href, allowHosts);
    }
    // The built-in exception follows author documents, not unrelated embeds.
    if (phase === "break" && policy.isAuthorWebsite(topOrigin) &&
        (inheritedFrame || policy.isAuthorWebsite(location.href)) &&
        Array.from(location.ancestorOrigins).every(policy.isAuthorWebsite)) return "ignore";
    const pendingUrl = frameContext?.pendingUrl || pendingTabUrl;
    if (pendingUrl && policy.documentAction(phase, endsAt, now, pendingUrl, allowHosts) === "ignore") return "ignore";
    // This browser-provided origin can settle ordinary host-only policy before
    // the worker responds. A denial or a path-sensitive origin needs the worker.
    const url = frameContext?.url || (!frameContextDenied && topOrigin);
    return policy.documentAction(phase, endsAt, now, url, allowHosts);
  }

  function blockInput(event) {
    if (phase !== "break" || actionNow() !== "lock") return;
    // The cover can scroll without forwarding the gesture to the underlying page.
    const coverScroll = host && event.target === host &&
      (event.type === "wheel" || event.type === "touchmove");
    if (!coverScroll) event.preventDefault();
    event.stopImmediatePropagation();
    if (event.isTrusted && feedbackToggle) handleFeedbackInput(event);
    if (event.type === "pointerdown" && event.isTrusted && event.target === host && pointerSink) {
      // Native light dismiss compares the popover ancestry of pointerdown and
      // pointerup before JS can cancel either event. Route the up event to a
      // different popover using an extension-owned pointer capture target.
      if (pointerSink.isConnected) pointerSink.setPointerCapture(event.pointerId);
    }
  }

  function updateFeedback() {
    if (!feedbackToggle) return;
    if (feedbackHidden && feedbackContent.contains(shadowRoot.activeElement)) feedbackToggle.focus();
    feedbackContent.hidden = feedbackHidden;
    feedbackToggle.textContent = feedbackHidden ? "Show feedback area" : "Hide feedback area";
    feedbackToggle.setAttribute("aria-expanded", String(!feedbackHidden));
  }

  function handleFeedbackInput(event) {
    // Keep Rate first for keyboard users, without taking focus from site-owned fields.
    const controls = feedbackHidden ? [feedbackToggle] : [reviewLink, authorLink, feedbackToggle];
    if (event.type === "keydown") {
      const focused = shadowRoot.activeElement;
      if (event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey) {
        const focus = document.activeElement;
        if (focus !== document.body && focus !== document.documentElement && focus !== host) return;
        const position = controls.indexOf(focused);
        const step = event.shiftKey ? -1 : 1;
        const next = position < 0 && event.shiftKey ? controls.length - 1
          : (position + step + controls.length) % controls.length;
        controls[next].focus();
      } else if (!event.repeat && controls.includes(focused) &&
          (event.key === "Enter" || (focused === feedbackToggle && event.key === " ")) &&
          !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        activateFeedback(focused);
      }
      return;
    }
    if (event.type !== "pointerdown" && event.type !== "click") return;
    const hit = event.target === host || pressedFeedback
      ? shadowRoot.elementFromPoint(event.clientX, event.clientY) : null;
    const control = event.button === 0 ? controls.find((item) => item.contains(hit)) : null;
    if (event.type === "pointerdown") pressedFeedback = control;
    else {
      if (control && control === pressedFeedback) activateFeedback(control);
      pressedFeedback = null;
    }
  }

  function activateFeedback(control) {
    if (control === feedbackToggle) {
      const hidden = !feedbackHidden;
      feedbackHidden = hidden;
      updateFeedback();
      void chrome.storage.local.set({ feedbackHidden: hidden }).catch(() => sync());
      return;
    }
    const type = control === reviewLink ? "open-review" : "open-author-contact";
    void chrome.runtime.sendMessage({ type }).catch(() => undefined);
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
    policy.appendSvgParts(document, icon, markup);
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

  function enclosingModal(node) {
    for (let current = node; current; current = current.getRootNode().host) {
      const modal = current.closest(":modal");
      if (modal) return modal;
    }
    return null;
  }

  function composedContains(ancestor, node) {
    for (let current = node; current; current = current.getRootNode().host) {
      if (ancestor.contains(current)) return true;
    }
    return false;
  }

  function coverPlacement() {
    // Keep a real click inside the active light-dismiss popover. Chromium processes
    // light dismiss even if a pointer event is canceled by the input guard.
    const scopes = [document];
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) {
      scopes.push(active.shadowRoot);
      active = active.shadowRoot.activeElement;
    }
    const modal = enclosingModal(active) || enclosingModal(document.elementFromPoint(0, 0)) ||
      scopes.flatMap((scope) => [...scope.querySelectorAll(":modal")]).at(-1);
    if (screen.hasAttribute("popover")) {
      const popovers = scopes.flatMap((scope) => [...scope.querySelectorAll("[popover]:popover-open")])
        .filter((node) => node.popover !== "manual" && (!modal || enclosingModal(node) === modal));
      const nested = popovers.find((node) => popovers.every((other) => composedContains(other, node)));
      if (nested) return { parent: nested };
      if (popovers.length > 0) {
        // Linked popovers can be siblings in the DOM, whose DOM order does not
        // reveal which one is newest. Keep both candidate targets inside the
        // open stack, with distinct nearest popovers.
        return { parent: popovers.at(-1), alternate: popovers[0] };
      }
    }
    return { parent: modal || document.fullscreenElement || document.documentElement };
  }

  function place(promote = false) {
    if (!host || !screen) return;
    const { parent, alternate } = coverPlacement();
    if (!parent) return;
    if (alternate) {
      if (!pointerSink) {
        pointerSink = document.createElement("span");
        pointerSink.hidden = true;
      }
      if (pointerSink.parentNode !== alternate) alternate.appendChild(pointerSink);
    } else {
      pointerSink?.remove();
      pointerSink = null;
    }
    if (host.parentNode !== parent) parent.appendChild(host);
    if (!screen.hasAttribute("popover")) return;
    if (promote && screen.matches(":popover-open")) screen.hidePopover();
    if (!screen.matches(":popover-open")) screen.showPopover();
  }

  function onTopLayerChange(event) {
    if (actionNow() !== "lock" || event.target === host) return;
    place(true);
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  }

  function brandMark() {
    const mark = svgEl("svg", { class: "mark", viewBox: "0 0 100 100", "aria-hidden": "true" });
    mark.append(
      svgEl("rect", { x: "4", y: "4", width: "92", height: "92", rx: "18", fill: "#2449D8" }),
      svgEl("path", { d: "M34 42V32A16 16 0 0 1 66 32V42", stroke: "white", "stroke-width": "7", fill: "none" }),
      svgEl("rect", { x: "24", y: "40", width: "52", height: "39", rx: "5", fill: "white" }),
      svgEl("path", {
        d: "M44 50H34V60M56 50H66V60M34 63V69H44M66 63V69H56",
        stroke: "#2449D8",
        "stroke-width": "4",
        fill: "none",
      }),
      svgEl("circle", { cx: "50", cy: "60", r: "5", fill: "#2449D8" }),
    );
    return mark;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function screenNode() {
    const screen = element("div", "screen");
    const header = document.createElement("header");
    const brand = element("strong", "brand");
    brand.append(brandMark(), document.createTextNode("Breaklock"));
    header.append(brand, element("span", "status", "BREAK IN PROGRESS"));
    const timer = element("section", "timer");
    const time = element("div", "countdown", "00:00");
    time.id = "time";
    time.setAttribute("role", "timer");
    const track = element("div", "track");
    track.id = "track";
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-label", "Break elapsed");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", "0");
    const progress = document.createElement("div");
    progress.id = "progress";
    track.append(progress);
    const unlock = element("div", "unlock", "Screen unlocks at ");
    const unlockAt = document.createElement("strong");
    unlockAt.id = "unlock";
    unlock.append(unlockAt);
    timer.append(element("div", "eyebrow", "TIME TO RECHARGE"), time, track, unlock);
    const message = element("section", "message");
    const slogan = document.createElement("h1");
    slogan.id = "slogan";
    const subtitle = document.createElement("p");
    subtitle.id = "subtitle";
    message.append(slogan, subtitle);
    const ideas = element("section", "ideas");
    const cards = element("div", "cards");
    cards.id = "cards";
    ideas.append(element("h2", "", "Make the most of your break"), cards);
    const main = document.createElement("main");
    main.append(timer, message, ideas);
    const footer = document.createElement("footer");
    footer.append(element("div", "", "DEEP WORK. REAL BREAKS."));
    const feedback = element("div", "feedback");
    feedbackToggle = element("button", "feedback-toggle");
    feedbackToggle.type = "button";
    feedbackToggle.setAttribute("aria-controls", "breaklock-feedback-content");
    feedbackContent = element("div", "feedback-content");
    feedbackContent.id = "breaklock-feedback-content";
    reviewCopyEl = element("p", "", reviewCopy);
    reviewCopyEl.hidden = !reviewCopy;
    reviewLink = element("a", "review-link");
    const star = element("span", "feedback-star", "★");
    star.setAttribute("aria-hidden", "true");
    reviewLink.append(star, document.createTextNode("Rate Breaklock"));
    reviewLink.href = "https://chromewebstore.google.com/detail/mjjidmlampekflkmmdamechmpkidpngf/reviews";
    authorLink = element("a", "", "Contact the author");
    authorLink.href = policy.AUTHOR_CONTACT_URL;
    for (const link of [reviewLink, authorLink]) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    const contact = element("p", "feedback-contact", "Have suggestions or ideas? ");
    contact.append(authorLink, document.createTextNode("."));
    feedbackContent.append(reviewCopyEl, reviewLink, contact);
    feedback.append(feedbackToggle, feedbackContent);
    updateFeedback();
    footer.append(feedback);
    screen.append(header, main, footer);
    return screen;
  }

  function ensure() {
    if (actionNow() !== "lock") return;
    if (!host) {
      host = document.createElement("div");
      host.id = HOST_ID;
      host.setAttribute("role", "dialog");
      host.setAttribute("aria-modal", "true");
      host.setAttribute("aria-label", "Breaklock");
      const shadow = host.attachShadow({ mode: "closed" });
      shadowRoot = shadow;
      shadowSheet = policy.attachConstructableSheet(shadow, CSS);
      screen = screenNode();
      if (typeof screen.showPopover === "function") screen.popover = "manual";
      shadow.append(screen);
      timeEl = shadow.getElementById("time");
      barEl = shadow.getElementById("progress");
      trackEl = shadow.getElementById("track");
      unlockEl = shadow.getElementById("unlock");
      sloganEl = shadow.getElementById("slogan");
      subtitleEl = shadow.getElementById("subtitle");
      cardsEl = shadow.getElementById("cards");
      fillCopy();
    }
    place();
    if (shadowRoot && shadowSheet) policy.repairConstructableSheet(shadowRoot, shadowSheet);
    if (timeEl && endsAt != null) {
      timeEl.textContent = format(endsAt - Date.now());
      const pct = progress();
      if (barEl) barEl.style.width = `${pct}%`;
      if (trackEl) trackEl.setAttribute("aria-valuenow", String(Math.round(pct)));
      if (unlockEl) unlockEl.textContent = unlockText();
    }
  }

  function remove() {
    host?.remove();
    host = null;
    screen = null;
    pointerSink?.remove();
    pointerSink = null;
    timeEl = null;
    barEl = null;
    trackEl = null;
    unlockEl = null;
    sloganEl = null;
    subtitleEl = null;
    cardsEl = null;
    reviewCopyEl = null;
    reviewLink = null;
    authorLink = null;
    feedbackToggle = null;
    feedbackContent = null;
    pressedFeedback = null;
    shownSetId = null;
    if (shadowRoot && shadowSheet) policy.detachConstructableSheet(shadowRoot, shadowSheet);
    shadowRoot = null;
    shadowSheet = null;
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
    place();
  }

  function installBreakInputGuards() {
    for (const name of BREAK_EVENTS) window.addEventListener(name, blockInput, capture);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onShow);
  }

  function arm() {
    if (armed) return;
    armed = true;
    installBreakInputGuards();
    if (!topFrame) return;
    document.addEventListener("toggle", onTopLayerChange, true);
    document.addEventListener("fullscreenchange", onTopLayerChange);
    observer = new MutationObserver(() => {
      if (actionNow() === "lock" && !host?.isConnected) place();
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
    if (!armed) return;
    for (const name of BREAK_EVENTS) window.removeEventListener(name, blockInput, capture);
    window.removeEventListener("pageshow", onShow);
    document.removeEventListener("visibilitychange", onShow);
    if (topFrame) {
      document.removeEventListener("toggle", onTopLayerChange, true);
      document.removeEventListener("fullscreenchange", onTopLayerChange);
    }
    armed = false;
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
      if (missedDeadline && topFrame) poke();
      return;
    }
    arm();
    if (!topFrame) return;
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
    reviewCopy = typeof data.reviewMessage === "string" ? data.reviewMessage : "";
    feedbackHidden = data.feedbackHidden === true;
    if (reviewCopyEl) {
      reviewCopyEl.textContent = reviewCopy;
      reviewCopyEl.hidden = !reviewCopy;
    }
    updateFeedback();
    if (!topFrame && phase === "off") clearFrameContext();
    render();
  }

  function sync() {
    try {
      chrome.storage.local.get(
        ["phase", "endsAt", "breakMinutes", "allowHosts", "allowHost", "breakSet", "reviewMessage", "feedbackHidden"],
        (data) => {
          if (chrome.runtime.lastError || !data) {
            if (phase === "break" && typeof endsAt === "number" && Date.now() >= endsAt) release();
            return;
          }
          applyStorage(data);
          if (!topFrame && phase !== "off" && !frameContext && !frameContextRequest) {
            void requestFrameContext();
          }
        },
      );
    } catch {
      if (phase === "break" && typeof endsAt === "number" && Date.now() >= endsAt) release();
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "release") {
      phase = "off";
      release();
      sync();
    }
    if (!topFrame && message?.type === "breaklock-frame-context-invalidated" &&
        (!frameContext || frameContext.url !== message.url || frameContext.pendingUrl !== message.pendingUrl)) {
      invalidateFrameContext(message.pendingUrl);
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      area === "local" &&
      (changes.phase || changes.endsAt || changes.breakMinutes || changes.allowHosts || changes.allowHost || changes.breakSet || changes.reviewMessage || changes.feedbackHidden)
    ) {
      sync();
    }
  });

  function clearFrameContext() {
    frameContext = null;
    frameContextDenied = false;
    frameContextRequest = null;
    pendingTabUrl = "";
  }

  function invalidateFrameContext(pendingUrl = "") {
    clearFrameContext();
    pendingTabUrl = pendingUrl;
    sync();
  }

  async function requestFrameContext() {
    // Cache the top-tab URL for this document. The current allow list is
    // evaluated locally on every break, including after settings changes.
    const request = {};
    frameContextRequest = request;
    try {
      const context = await chrome.runtime.sendMessage({ type: "breaklock-frame-context" });
      if (frameContextRequest !== request) return;
      frameContext = context?.url ? context : null;
      frameContextDenied = !frameContext;
      pendingTabUrl = "";
      render();
    } catch {
      // Keep applying the browser-origin policy while the worker is unavailable.
    } finally {
      if (frameContextRequest === request) frameContextRequest = null;
    }
  }

  function onFrameShow(event) {
    if (event.persisted) invalidateFrameContext();
  }

  function installInputGuards() {
    // Register at document_start. Chrome deduplicates registrations by identity.
    for (const name of EARLY_EVENTS) window.addEventListener(name, blockInput, capture);
    if (!topFrame) window.addEventListener("pageshow", onFrameShow);
    if (inheritedFrame && armed) installBreakInputGuards();
  }

  installInputGuards();
  if (inheritedFrame) {
    // document.open() clears window/document listeners but keeps the Document
    // and its mutation observers. Re-arm when the document tree is replaced.
    new MutationObserver(installInputGuards).observe(document, { childList: true });
  }
  api.installed = true;
  api.sync = sync;
  globalThis.__BREAKLOCK__ = api;
  sync();
})();
