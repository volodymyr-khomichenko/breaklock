import assert from "node:assert/strict";
import test from "node:test";
import { hostAllowed, normalizeHost } from "./cycle.js";
import {
  addHostRow,
  commitHostEnter,
  hostsToStore,
  removeHostRow,
  rowHasRemove,
  rowsForSaved,
} from "./hosts.js";

test("Enter saves a host with the same normalisation as blur and opens one empty row", () => {
  const entered = commitHostEnter(["HTTPS://www.YouTube.com/watch?v=1"], 0);
  assert.deepEqual(entered.store, ["youtube.com"]);
  assert.deepEqual(entered.drafts, ["youtube.com", ""]);
  assert.equal(entered.focus, 1);
  assert.deepEqual(hostsToStore(entered.drafts), ["youtube.com"]);
});

test("Enter does not add a second empty row", () => {
  const entered = commitHostEnter(["youtube.com", ""], 0);
  assert.deepEqual(entered.drafts, ["youtube.com", ""]);
  assert.equal(entered.focus, 1);
  assert.deepEqual(entered.store, ["youtube.com"]);

  const again = commitHostEnter(["youtube.com", ""], 1);
  assert.deepEqual(again.drafts, ["youtube.com", ""]);
  assert.equal(again.store.length, 1);
});

test("add website focuses an existing empty row instead of appending one", () => {
  const added = addHostRow(["youtube.com", ""]);
  assert.equal(added.added, false);
  assert.equal(added.focus, 1);
  assert.deepEqual(added.drafts, ["youtube.com", ""]);

  const fresh = addHostRow(["youtube.com"]);
  assert.equal(fresh.added, true);
  assert.deepEqual(fresh.drafts, ["youtube.com", ""]);
  assert.equal(fresh.focus, 1);
});

test("removing the last saved host leaves one empty row and stores nothing", () => {
  const removed = removeHostRow(["youtube.com"], 0);
  assert.deepEqual(removed.drafts, [""]);
  assert.deepEqual(removed.store, []);
  assert.equal(rowHasRemove("youtube.com"), true);
  assert.equal(rowHasRemove(""), false);
  assert.equal(rowHasRemove("   "), false);
});

test("empty rows are never stored, and opening shows saved hosts plus one empty row", () => {
  assert.deepEqual(hostsToStore(["youtube.com", "", "  ", "https://nytimes.com/section"]), [
    "youtube.com",
    "nytimes.com",
  ]);
  assert.deepEqual(rowsForSaved(["youtube.com"]), ["youtube.com", ""]);
  assert.deepEqual(rowsForSaved([]), [""]);
  assert.equal(rowsForSaved(["a.co", "b.co", "c.co", "d.co", "e.co"]).length, 5);
  assert.equal(rowsForSaved(["a.co", "b.co", "c.co", "d.co", "e.co"]).includes(""), false);
});

test("allowlist accepts IPs, local hosts and IDNs using the same canonical matcher", () => {
  const entries = [
    ["http://127.0.0.1:8000/path", "127.0.0.1"],
    ["https://[2001:0DB8:0:0:0:0:0:1]:443/", "[2001:db8::1]"],
    ["2001:db8::", "[2001:db8::]"],
    ["LOCALHOST:9000", "localhost"],
    ["WORKSTATION", "workstation"],
    ["https://WWW.Münich.example./wiki", "xn--mnich-kva.example"],
  ];
  for (const [input, canonical] of entries) {
    assert.equal(normalizeHost(input), canonical, input);
    assert.equal(hostAllowed(canonical, [input]), true, input);
  }
  assert.equal(hostAllowed("SUB.MÜNICH.example.", ["xn--mnich-kva.example"]), true);
  assert.equal(hostAllowed("notmünich.example", ["münich.example"]), false);
  assert.equal(hostAllowed("127.0.0.2", ["127.0.0.1"]), false);
  assert.deepEqual(hostsToStore(["Münich.example", "xn--mnich-kva.example"]), ["xn--mnich-kva.example"]);
  for (const input of ["256.0.0.1", "2001:db8:::", "bad host", "localhost:abc", "-bad.test", "a..b", "https://x@y.org"]) {
    assert.equal(normalizeHost(input), "", input);
  }
});
