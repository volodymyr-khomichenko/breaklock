import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("./overlay-policy.js", import.meta.url), "utf8");
const sandbox = { URL };
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox);
const {
  overlayAction,
  lockPageOverflow,
  restorePageOverflow,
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

function fakeStyle(initial) {
  const props = new Map(initial);
  return {
    getPropertyValue(name) {
      return props.get(name)?.value || "";
    },
    getPropertyPriority(name) {
      return props.get(name)?.priority || "";
    },
    setProperty(name, value, priority) {
      props.set(name, { value, priority: priority || "" });
    },
    removeProperty(name) {
      props.delete(name);
    },
    dump() {
      return ["overflow", "overflow-x", "overflow-y"].map((name) => [
        name,
        props.get(name)?.value || "",
        props.get(name)?.priority || "",
      ]);
    },
  };
}

test("overflow shorthand and longhands are restored with their own priorities", () => {
  const style = fakeStyle([
    ["overflow", { value: "auto", priority: "" }],
    ["overflow-x", { value: "scroll", priority: "important" }],
    ["overflow-y", { value: "visible", priority: "" }],
  ]);
  const original = style.dump();
  const held = lockPageOverflow(style, null);
  assert.equal(lockPageOverflow(style, held), held);
  assert.deepEqual(style.dump(), [
    ["overflow", "hidden", "important"],
    ["overflow-x", "hidden", "important"],
    ["overflow-y", "hidden", "important"],
  ]);
  assert.equal(restorePageOverflow(style, held), null);
  assert.deepEqual(style.dump(), original);
  const again = lockPageOverflow(style, null);
  restorePageOverflow(style, again);
  assert.deepEqual(style.dump(), original);
});

test("an unset overflow is cleared instead of written back", () => {
  const removed = [];
  let sets = 0;
  const style = {
    getPropertyValue() {
      return "";
    },
    getPropertyPriority() {
      return "";
    },
    setProperty() {
      sets += 1;
    },
    removeProperty(name) {
      removed.push(name);
    },
  };
  const held = lockPageOverflow(style, null);
  const lockedWrites = sets;
  assert.equal(restorePageOverflow(style, held), null);
  assert.equal(sets, lockedWrites);
  assert.deepEqual(removed, ["overflow", "overflow-x", "overflow-y"]);
  assert.equal(restorePageOverflow(style, null), null);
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
  assert.match(content, /restorePageOverflow/);
  assert.doesNotMatch(content, /removeProperty\("overflow"\)/);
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
