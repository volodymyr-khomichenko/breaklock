import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const scripts = ["overlay-policy.js", "content.js"].map((name) =>
  readFileSync(new URL(name, import.meta.url), "utf8"),
);
const active = { endsAt: Date.now() + 600_000, allowHosts: [] };
const blocked = { url: "https://blocked.example/" };
const frameLocation = { protocol: "https:", href: "https://frame.example/" };

function frameFixture(initial = {}, ancestorOrigins = []) {
  let data = initial;
  let onMessage;
  let onChanged;
  const requests = [];
  const handlers = new Map();
  const document = { addEventListener() {}, removeEventListener() {} };
  const window = {
    top: {},
    addEventListener(name, listener) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(listener);
    },
    removeEventListener(name, listener) { handlers.get(name)?.delete(listener); },
  };
  const chrome = {
    runtime: {
      onMessage: { addListener(listener) { onMessage = listener; } },
      sendMessage(message) {
        assert.equal(message.type, "breaklock-frame-context");
        return new Promise((resolve) => { requests.push(resolve); });
      },
    },
    storage: {
      local: { get(_keys, callback) { callback(data); } },
      onChanged: { addListener(listener) { onChanged = listener; } },
    },
  };
  const context = { URL, chrome, window, document, location: { ...frameLocation, ancestorOrigins } };
  runInNewContext(scripts.join("\n"), context);
  return {
    requests,
    update(next) {
      data = { ...data, ...next };
      onChanged(next, "local");
    },
    invalidate(context = {}) { onMessage({ type: "breaklock-frame-context-invalidated", ...context }); },
    keyBlocked() {
      let prevented = false;
      let stopped = false;
      const event = {
        type: "keydown",
        key: "Enter",
        preventDefault() { prevented = true; },
        stopImmediatePropagation() { stopped = true; },
      };
      for (const handler of handlers.get("keydown")) handler(event);
      assert.equal(prevented, stopped);
      return prevented;
    },
    async reply(index, result) {
      requests[index](result);
      await new Promise(setImmediate);
    },
  };
}

test("work preloads authorization without blocking keys and reuses it through break and unlock", async () => {
  const frame = frameFixture();
  assert.equal(frame.keyBlocked(), false);
  assert.equal(frame.requests.length, 0);
  frame.update({ ...active, phase: "work" });
  assert.equal(frame.requests.length, 1);
  assert.equal(frame.keyBlocked(), false);
  await frame.reply(0, blocked);
  frame.update({ phase: "break" });
  assert.equal(frame.keyBlocked(), true);
  frame.invalidate(blocked);
  assert.equal(frame.requests.length, 1);
  assert.equal(frame.keyBlocked(), true);
  frame.update({ endsAt: Date.now() - 1 });
  assert.equal(frame.keyBlocked(), false);
  frame.update({ ...active, phase: "work" });
  assert.equal(frame.requests.length, 1);
  frame.update({ phase: "off" });
  frame.update({ ...active, phase: "work" });
  assert.equal(frame.requests.length, 2);
});

test("a new frame in an early break remains usable while context is unknown", async () => {
  const existing = frameFixture({ ...active, phase: "work" });
  await existing.reply(0, blocked);
  existing.update({ phase: "break" });
  const newFrame = frameFixture({ ...active, phase: "break" });
  assert.equal(existing.keyBlocked(), true);
  assert.equal(newFrame.requests.length, 1);
  assert.equal(newFrame.keyBlocked(), false);
  await newFrame.reply(0, blocked);
  assert.equal(newFrame.keyBlocked(), true);
  newFrame.update({ phase: "off" });
  assert.equal(newFrame.keyBlocked(), false);
});

test("an early break honors later authorization and ignores replies invalidated by navigation", async () => {
  const frame = frameFixture({ ...active, phase: "work" });
  frame.update({ phase: "break" });
  assert.equal(frame.requests.length, 1);
  assert.equal(frame.keyBlocked(), false);
  frame.invalidate();
  assert.equal(frame.requests.length, 2);
  await frame.reply(0, blocked);
  assert.equal(frame.keyBlocked(), false);
  await frame.reply(1, { url: "https://allowed.example/" });
  frame.update({ allowHosts: ["allowed.example"] });
  assert.equal(frame.keyBlocked(), false);
  frame.update({ allowHosts: [] });
  assert.equal(frame.keyBlocked(), true);
  frame.invalidate();
  assert.equal(frame.keyBlocked(), false);
  frame.update({ allowHosts: ["allowed.example"] });
  await frame.reply(2, { ...blocked, pendingUrl: "https://allowed.example/" });
  assert.equal(frame.keyBlocked(), false);
  frame.invalidate(blocked); // An allowlisted pending navigation was canceled.
  await frame.reply(3, blocked);
  assert.equal(frame.keyBlocked(), true);
  frame.invalidate();
  await frame.reply(4, null);
  assert.equal(frame.keyBlocked(), false);
});

test("a browser-identified blocked top-level origin closes the worker wait for newly loaded frames", async () => {
  const frame = frameFixture({ ...active, phase: "break" }, ["https://parent.example", "https://blocked.example"]);
  assert.equal(frame.requests.length, 1);
  assert.equal(frame.keyBlocked(), true);
  await frame.reply(0, blocked);
  assert.equal(frame.keyBlocked(), true);
  frame.update({ endsAt: Date.now() - 1 });
  assert.equal(frame.keyBlocked(), false);
});

test("pending authorization respects top-level allow-list entries and navigation exemptions", async () => {
  const frame = frameFixture({ ...active, phase: "work", allowHosts: ["allowed.example"] }, ["https://blocked.example"]);
  assert.equal(frame.keyBlocked(), false);
  frame.invalidate({ url: blocked.url, pendingUrl: "https://allowed.example/path" });
  frame.update({ phase: "break" });
  assert.equal(frame.keyBlocked(), false);
  await frame.reply(0, blocked); // Stale result from before the allowed navigation.
  assert.equal(frame.keyBlocked(), false);
  await frame.reply(1, { ...blocked, pendingUrl: "https://allowed.example/path" });
  assert.equal(frame.keyBlocked(), false);
  frame.invalidate({ url: blocked.url });
  assert.equal(frame.keyBlocked(), true);
  await frame.reply(2, null);
  assert.equal(frame.keyBlocked(), false);

  const allowlisted = frameFixture({ ...active, phase: "break", allowHosts: ["allowed.example"] },
    ["https://blocked.example", "https://sub.allowed.example"]);
  assert.equal(allowlisted.keyBlocked(), false);
  await allowlisted.reply(0, { url: "https://sub.allowed.example/path" });
  assert.equal(allowlisted.keyBlocked(), false);
});

test("frames with opaque or path-sensitive top-level origins wait for a worker decision", () => {
  for (const origin of ["null", "https://chrome.google.com", "https://chromewebstore.google.com", "about:blank"]) {
    const frame = frameFixture({ ...active, phase: "break" }, [origin]);
    assert.equal(frame.keyBlocked(), false, origin);
  }
});
