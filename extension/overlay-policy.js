/**
 * Classic script. Injected before content.js. Also loaded by the regression tests.
 * "unlock" before the deadline is not allowed: a missing end time keeps the cover.
 * Styles go through constructable stylesheets so a page style-src policy is not weakened.
 */
(function (root) {
  const OVERFLOW_PROPS = ["overflow", "overflow-x", "overflow-y"];

  function overlayAction(phase, endsAt, now, allowed) {
    if (phase !== "break") return "unlock";
    if (allowed) return "ignore";
    if (typeof endsAt === "number" && Number.isFinite(endsAt) && now >= endsAt) return "unlock";
    return "lock";
  }

  function readOverflow(style) {
    return OVERFLOW_PROPS.map((name) => ({
      name,
      value: style.getPropertyValue(name),
      priority: style.getPropertyPriority(name),
    }));
  }

  function lockPageOverflow(style, held) {
    if (!style || held) return held || null;
    const saved = readOverflow(style);
    for (const name of OVERFLOW_PROPS) style.setProperty(name, "hidden", "important");
    return saved;
  }

  function restorePageOverflow(style, held) {
    if (!style || !held) return null;
    const items = Array.isArray(held) ? held : [held];
    for (const name of OVERFLOW_PROPS) style.removeProperty(name);
    for (const item of items) {
      if (item && item.value) style.setProperty(item.name || "overflow", item.value, item.priority || "");
    }
    return null;
  }

  function hostListed(hostname, allowHosts) {
    const name = String(hostname || "").toLowerCase().replace(/^www\./, "");
    const list = Array.isArray(allowHosts) ? allowHosts : [];
    return list.some((allow) => allow && (name === allow || name.endsWith(`.${allow}`)));
  }

  function isProtectedUrl(href) {
    if (!href || typeof href !== "string") return true;
    if (/^(chrome|chrome-extension|chrome-search|chrome-untrusted|devtools|edge|brave|opera|vivaldi|arc|about|view-source):/i.test(href)) {
      return true;
    }
    try {
      const parsed = new URL(href);
      if (parsed.hostname === "chromewebstore.google.com") return true;
      if (parsed.hostname === "chrome.google.com" && parsed.pathname.startsWith("/webstore")) return true;
      return false;
    } catch {
      return true;
    }
  }

  /** Read the live document URL. A stale queued host must not decide this. */
  function documentAction(phase, endsAt, now, href, allowHosts) {
    if (phase !== "break") return "unlock";
    if (isProtectedUrl(href)) return "ignore";
    let hostname = "";
    try {
      hostname = new URL(href).hostname;
    } catch {
      return "ignore";
    }
    if (hostListed(hostname, allowHosts)) return "ignore";
    return overlayAction(phase, endsAt, now, false);
  }

  function attachConstructableSheet(target, cssText) {
    const Ctor = typeof CSSStyleSheet === "function" ? CSSStyleSheet : null;
    if (!Ctor || !target || typeof cssText !== "string") return null;
    const sheet = new Ctor();
    if (typeof sheet.replaceSync !== "function") return null;
    sheet.replaceSync(cssText);
    const current = target.adoptedStyleSheets;
    const list = current && typeof current.length === "number" ? Array.from(current) : [];
    target.adoptedStyleSheets = list.concat(sheet);
    return sheet;
  }

  function repairConstructableSheet(target, sheet) {
    if (!target || !sheet) return false;
    const current = target.adoptedStyleSheets;
    const list = current && typeof current.length === "number" ? Array.from(current) : [];
    if (list.indexOf(sheet) !== -1) return false;
    target.adoptedStyleSheets = list.concat(sheet);
    return true;
  }

  const SVG_NS = "http://www.w3.org/2000/svg";
  const SVG_TAGS = { path: 1, circle: 1, rect: 1, line: 1, polyline: 1, polygon: 1 };
  const SVG_ATTRS = {
    d: 1,
    cx: 1,
    cy: 1,
    r: 1,
    x: 1,
    y: 1,
    width: 1,
    height: 1,
    rx: 1,
    ry: 1,
    fill: 1,
    stroke: 1,
    "stroke-width": 1,
    "stroke-linecap": 1,
    "stroke-linejoin": 1,
    points: 1,
  };

  /** Build icon parts without HTML parsing, so an enforced Trusted Types policy is not required. */
  function appendSvgParts(document, parent, markup) {
    if (!document || !parent || typeof markup !== "string" || !markup) return 0;
    const tagRe = /<([a-zA-Z]+)([^>]*?)\/>/g;
    let match;
    let added = 0;
    while ((match = tagRe.exec(markup))) {
      const tag = match[1].toLowerCase();
      if (!SVG_TAGS[tag]) continue;
      const el = document.createElementNS(SVG_NS, tag);
      const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g;
      let attr;
      while ((attr = attrRe.exec(match[2]))) {
        const name = attr[1].toLowerCase();
        if (!SVG_ATTRS[name]) continue;
        el.setAttribute(name, attr[2]);
      }
      parent.appendChild(el);
      added += 1;
    }
    return added;
  }

  function detachConstructableSheet(target, sheet) {
    if (!target || !sheet) return;
    const current = target.adoptedStyleSheets;
    if (!current || typeof current.length !== "number") return;
    target.adoptedStyleSheets = Array.from(current).filter((item) => item !== sheet);
  }

  root.__BREAKLOCK_POLICY__ = {
    overlayAction,
    lockPageOverflow,
    restorePageOverflow,
    documentAction,
    attachConstructableSheet,
    detachConstructableSheet,
    repairConstructableSheet,
    appendSvgParts,
  };
})(globalThis);
