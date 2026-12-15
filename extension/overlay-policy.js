/**
 * Classic script. Injected before content.js. Also loaded by the regression tests.
 * "unlock" before the deadline is not allowed: a missing end time keeps the cover.
 * Styles go through constructable stylesheets so a page style-src policy is not weakened.
 */
(function (root) {
  const AUTHOR_CONTACT_URL = "https://khomichenko.com/contact-me/";

  function isAuthorWebsite(href) {
    if (typeof href !== "string") return false;
    try {
      const { protocol, hostname } = new URL(href);
      return (protocol === "https:" || protocol === "http:") &&
        (hostname === "khomichenko.com" || hostname === "www.khomichenko.com");
    } catch {
      return false;
    }
  }

  function overlayAction(phase, endsAt, now, allowed) {
    if (phase !== "break") return "unlock";
    if (allowed) return "ignore";
    if (typeof endsAt === "number" && Number.isFinite(endsAt) && now >= endsAt) return "unlock";
    return "lock";
  }

  function normalizeHost(value) {
    if (typeof value !== "string") return "";
    const input = value.trim();
    if (!input) return "";
    const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(input)?.[0];
    if (scheme && !/^https?:\/\//i.test(scheme)) return "";
    const authority = input.slice(scheme?.length ?? 0).split(/[/?#]/, 1)[0];
    if (!authority || /[\s@%\\]/u.test(authority) ||
        (authority.endsWith(":") && !authority.endsWith("::"))) return "";
    const bareIpv6 = !scheme && !authority.startsWith("[") && authority.indexOf(":") !== authority.lastIndexOf(":");
    try {
      const host = new URL(`http://${bareIpv6 ? `[${authority}]` : authority}`).hostname;
      if (host.startsWith("[")) return host;
      const name = host.replace(/\.$/, "").replace(/^www\./, "");
      return name.length <= 253 &&
        name.split(".").every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ? name : "";
    } catch {
      return "";
    }
  }

  function hostAllowed(pageHost, allowHosts) {
    const name = normalizeHost(pageHost);
    if (!name) return false;
    const list = Array.isArray(allowHosts) ? allowHosts : [allowHosts];
    return list.some((value) => {
      const allow = normalizeHost(value);
      if (!allow) return false;
      const address = allow.startsWith("[") || /^\d+(?:\.\d+){3}$/.test(allow);
      return name === allow || (!address && name.endsWith(`.${allow}`));
    });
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
    if (hostAllowed(hostname, allowHosts)) return "ignore";
    return overlayAction(phase, endsAt, now, false);
  }

  function topFrameOrigin(ancestorOrigins) {
    // Chromium orders these from the immediate parent to the outermost frame.
    const origin = ancestorOrigins?.[ancestorOrigins.length - 1];
    if (!origin) return "";
    try {
      const url = new URL(origin);
      if ((url.protocol !== "http:" && url.protocol !== "https:") ||
          url.origin !== origin || url.hostname === "chrome.google.com") return "";
      return origin;
    } catch {
      return "";
    }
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
    AUTHOR_CONTACT_URL,
    isAuthorWebsite,
    overlayAction,
    documentAction,
    normalizeHost,
    hostAllowed,
    topFrameOrigin,
    attachConstructableSheet,
    detachConstructableSheet,
    repairConstructableSheet,
    appendSvgParts,
  };
})(globalThis);
