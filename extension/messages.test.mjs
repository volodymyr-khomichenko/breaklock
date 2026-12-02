import assert from "node:assert/strict";
import test from "node:test";
import { externalSenderAllowed, messageOrigin, parseCommand } from "./messages.js";

const ORIGINS = ["https://breaklock-two.vercel.app/*", "https://breaklock-volodymyrkhomichenko.vercel.app/*"];

test("external commands only come from a Breaklock origin", () => {
  const page = {
    origin: "https://breaklock-two.vercel.app",
    url: "https://breaklock-two.vercel.app/?app=1",
  };
  assert.equal(externalSenderAllowed(page, ORIGINS, "abc"), true);
  assert.equal(
    externalSenderAllowed({ origin: "https://evil.example", url: "https://evil.example/" }, ORIGINS, "abc"),
    false,
  );
  assert.equal(
    externalSenderAllowed(
      { origin: "https://breaklock-two.vercel.app", url: "https://evil.example/" },
      ORIGINS,
      "abc",
    ),
    false,
  );
  assert.equal(messageOrigin({ url: "not a url" }), "");
  assert.equal(externalSenderAllowed({ id: "other-extension", origin: page.origin, url: page.url }, ORIGINS, "abc"), false);
  assert.equal(externalSenderAllowed({ id: "abc", origin: page.origin, url: page.url }, ORIGINS, "abc"), true);
});

test("settings and disable inputs are checked before they can change the timer", () => {
  assert.deepEqual(parseCommand({ type: "get" }), { type: "get" });
  assert.equal(parseCommand({ type: "acknowledge-setup" }), null);
  assert.deepEqual(parseCommand({ type: "acknowledge-setup", version: "1.3.19" }), {
    type: "acknowledge-setup", version: "1.3.19",
  });
  assert.equal(parseCommand(null), null);
  assert.equal(parseCommand({ type: "install" }), null);
  assert.equal(parseCommand({ type: "disable", takeBreak: "yes" }), null);
  assert.deepEqual(parseCommand({ type: "disable", takeBreak: true }), { type: "disable", takeBreak: true });
  assert.equal(parseCommand({ type: "settings", workMinutes: "30", breakMinutes: 15, allowHosts: [] }), null);
  assert.equal(parseCommand({ type: "settings", workMinutes: 30, breakMinutes: Number.NaN, allowHosts: [] }), null);
  assert.equal(parseCommand({ type: "settings", workMinutes: 30, breakMinutes: 15, allowHosts: "youtube.com" }), null);
  assert.equal(
    parseCommand({ type: "settings", workMinutes: 30, breakMinutes: 15, allowHosts: ["ok.com", 1] }),
    null,
  );
  assert.deepEqual(parseCommand({ type: "settings", workMinutes: 30, breakMinutes: 15, allowHosts: ["youtube.com"] }), {
    type: "settings",
    workMinutes: 30,
    breakMinutes: 15,
    allowHosts: ["youtube.com"],
  });
  assert.equal(parseCommand(Object.create({ type: "enable" })), null);
});
