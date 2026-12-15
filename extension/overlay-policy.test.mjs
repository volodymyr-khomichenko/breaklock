import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("./overlay-policy.js", import.meta.url), "utf8");
const sandbox = { URL };
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox);
const {
  isAuthorWebsite,
  overlayAction,
  documentAction,
  attachConstructableSheet,
  detachConstructableSheet,
  repairConstructableSheet,
  appendSvgParts,
} = sandbox.__BREAKLOCK_POLICY__;

test("the cover stays until the break deadline and not before it", () => {
  assert.equal(overlayAction("break", 5_000, 4_999, false), "lock");
  assert.equal(overlayAction("break", 5_000, 5_000, false), "unlock");
  assert.equal(overlayAction("break", 5_000, 5_001, false), "unlock");
  assert.equal(overlayAction("break", null, 5_000, false), "lock");
  assert.equal(overlayAction("break", Number.NaN, 5_000, false), "lock");
});

test("a finished phase unlocks, and an allowed site is not touched", () => {
  assert.equal(overlayAction("work", 5_000, 9_000, false), "unlock");
  assert.equal(overlayAction("off", null, 0, false), "unlock");
  assert.equal(overlayAction("break", 9_000, 1_000, true), "ignore");
  assert.equal(overlayAction("break", 1_000, 9_000, true), "ignore");
});

test("a queued blocked URL does not cover the document the tab has moved to", () => {
  const allow = ["youtube.com"];
  assert.equal(
    documentAction("break", 5_000, 1_000, "https://news.example/story", allow),
    "lock",
  );
  assert.equal(
    documentAction("break", 5_000, 1_000, "https://www.youtube.com/watch?v=1", allow),
    "ignore",
  );
  assert.equal(
    documentAction("break", 5_000, 1_000, "https://chromewebstore.google.com/detail/x", allow),
    "ignore",
  );
  assert.equal(documentAction("break", 5_000, 5_000, "https://news.example/", allow), "unlock");
  assert.equal(documentAction("work", 5_000, 9_000, "https://news.example/", allow), "unlock");
});

test("the built-in author exception matches only its two HTTP(S) hostnames", () => {
  for (const url of [
    "https://khomichenko.com/", "http://www.khomichenko.com/contact-me/?subject=feedback#form",
    "https://www.KHOMICHENKO.com/articles/design",
  ]) assert.equal(isAuthorWebsite(url), true, url);
  for (const url of [
    "https://sub.khomichenko.com/", "https://khomichenko.com.example.test/",
    "https://khomichenko.com@example.test/", "https://example.test/khomichenko.com/",
    "ftp://khomichenko.com/", "blob:https://khomichenko.com/id", "not a URL",
  ]) assert.equal(isAuthorWebsite(url), false, url);
});

test("constructable stylesheets are adopted and removed without a style element", () => {
  class Sheet {
    replaceSync(css) {
      this.css = css;
    }
  }
  const target = { adoptedStyleSheets: [] };
  sandbox.CSSStyleSheet = Sheet;
  try {
    const sheet = attachConstructableSheet(target, "body{color:red}");
    assert.equal(sheet.css, "body{color:red}");
    assert.equal(target.adoptedStyleSheets.length, 1);
    detachConstructableSheet(target, sheet);
    assert.equal(target.adoptedStyleSheets.length, 0);
  } finally {
    delete sandbox.CSSStyleSheet;
  }
  const content = readFileSync(new URL("./content.js", import.meta.url), "utf8");
  assert.match(content, /attachConstructableSheet/);
  assert.match(content, /repairConstructableSheet/);
  assert.doesNotMatch(content, /createElement\("style"\)/);
  assert.doesNotMatch(content, /host\.style\.setProperty/);
  assert.doesNotMatch(content, /document\.adoptedStyleSheets/);
  assert.doesNotMatch(content, /DOMParser|innerHTML|insertAdjacentHTML|createContextualFragment/);
});

test("a page that replaces adopted stylesheets does not drop the overlay sheet", () => {
  class Sheet {
    constructor() {
      this.css = "";
    }
    replaceSync(css) {
      this.css = css;
    }
  }
  sandbox.CSSStyleSheet = Sheet;
  try {
    const pageSheet = { id: "page" };
    const pageDocument = { adoptedStyleSheets: [pageSheet] };
    const shadow = { adoptedStyleSheets: [] };
    const sheet = attachConstructableSheet(shadow, ":host{position:fixed}");
    pageDocument.adoptedStyleSheets = [];
    assert.equal(pageDocument.adoptedStyleSheets.includes(sheet), false);
    assert.equal(shadow.adoptedStyleSheets.includes(sheet), true);
    const foreign = { id: "foreign" };
    shadow.adoptedStyleSheets = [foreign];
    assert.equal(repairConstructableSheet(shadow, sheet), true);
    assert.equal(
      shadow.adoptedStyleSheets.map((item) => item.id || "overlay").join(","),
      "foreign,overlay",
    );
    assert.equal(repairConstructableSheet(shadow, sheet), false);
  } finally {
    delete sandbox.CSSStyleSheet;
  }
});

test("icon markup is built without a Trusted Types sink and drops unknown tags", () => {
  const made = [];
  const parent = {
    appendChild(node) {
      made.push(node);
    },
  };
  const document = {
    createElementNS(ns, tag) {
      const attrs = {};
      return {
        ns,
        tag,
        setAttribute(name, value) {
          attrs[name] = value;
        },
        attrs,
      };
    },
  };
  const added = appendSvgParts(
    document,
    parent,
    '<path d="M2 2"/><script/><circle cx="1" cy="2" r="3" onclick="alert(1)"/>',
  );
  assert.equal(added, 2);
  assert.equal(made[0].tag, "path");
  assert.equal(made[0].attrs.d, "M2 2");
  assert.equal(made[1].tag, "circle");
  assert.equal(made[1].attrs.onclick, undefined);
  assert.equal(made.some((node) => node.tag === "script"), false);
});

test("the content script uses the policy and does not wipe overflow", () => {
  const content = readFileSync(new URL("./content.js", import.meta.url), "utf8");
  assert.match(content, /__BREAKLOCK_POLICY__/);
  assert.doesNotMatch(content, /documentElement\.style|restorePageOverflow|lockPageOverflow/);
  assert.match(content, /action === "ignore"/);
  const worker = readFileSync(new URL("./background.js", import.meta.url), "utf8");
  assert.match(worker, /files: \["overlay-policy\.js", "content\.js"\]/);
  assert.match(worker, /planLiveInjection\("break", tab, allowHosts\)/);
  assert.match(worker, /chrome\.tabs\.get\(tabId\)/);
  const commit = worker.slice(worker.indexOf("async function commit"), worker.indexOf("async function sync"));
  const storageAt = commit.indexOf("chrome.storage.local.set");
  const reinforceAt = commit.indexOf("reinforce(");
  const paintAt = commit.indexOf("bestEffort(() => paint");
  assert.ok(storageAt >= 0 && storageAt < reinforceAt && reinforceAt < paintAt);
});
