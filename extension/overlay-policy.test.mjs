import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("./overlay-policy.js", import.meta.url), "utf8");
const sandbox = {};
sandbox.globalThis = sandbox;
vm.runInNewContext(source, sandbox);
const { overlayAction, lockPageOverflow, restorePageOverflow } = sandbox.__BREAKLOCK_POLICY__;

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

test("overflow is restored with its original value and priority", () => {
  const writes = [];
  const style = {
    getPropertyValue(name) {
      assert.equal(name, "overflow");
      return "scroll";
    },
    getPropertyPriority(name) {
      assert.equal(name, "overflow");
      return "important";
    },
    setProperty(name, value, priority) {
      writes.push([name, value, priority]);
    },
    removeProperty() {
      throw new Error("a previous overflow value must be put back, not removed");
    },
  };
  const held = lockPageOverflow(style, null);
  assert.equal(held.value, "scroll");
  assert.equal(held.priority, "important");
  assert.deepEqual(writes, [["overflow", "hidden", "important"]]);
  assert.equal(lockPageOverflow(style, held), held);
  assert.equal(writes.length, 1);
  assert.equal(restorePageOverflow(style, held), null);
  assert.deepEqual(writes[1], ["overflow", "scroll", "important"]);
});

test("an unset overflow is removed instead of written back", () => {
  let removed = "";
  const style = {
    getPropertyValue() {
      return "";
    },
    getPropertyPriority() {
      return "";
    },
    setProperty() {},
    removeProperty(name) {
      removed = name;
    },
  };
  const held = lockPageOverflow(style, null);
  restorePageOverflow(style, held);
  assert.equal(removed, "overflow");
  assert.equal(restorePageOverflow(style, null), null);
});

test("the content script uses the policy and does not wipe overflow", () => {
  const content = readFileSync(new URL("./content.js", import.meta.url), "utf8");
  assert.match(content, /__BREAKLOCK_POLICY__/);
  assert.match(content, /restorePageOverflow/);
  assert.doesNotMatch(content, /removeProperty\("overflow"\)/);
  assert.match(content, /action === "ignore"/);
  const worker = readFileSync(new URL("./background.js", import.meta.url), "utf8");
  assert.match(worker, /files: \["overlay-policy\.js", "content\.js"\]/);
  assert.match(worker, /resumeTab\(url, state\.allowHosts\)/);
  const commit = worker.slice(worker.indexOf("async function commit"), worker.indexOf("async function sync"));
  const storageAt = commit.indexOf("chrome.storage.local.set");
  const reinforceAt = commit.indexOf("reinforce(");
  const paintAt = commit.indexOf("bestEffort(() => paint");
  assert.ok(storageAt >= 0 && storageAt < reinforceAt && reinforceAt < paintAt);
});
