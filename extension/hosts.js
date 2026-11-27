import { MAX_HOSTS, normalizeHost, normalizeHosts } from "./cycle.js";

/** Saved hosts, plus one empty row when there is still room. */
export function rowsForSaved(saved) {
  const hosts = normalizeHosts(saved);
  if (hosts.length === 0) return [""];
  if (hosts.length >= MAX_HOSTS) return hosts;
  return [...hosts, ""];
}

/** Empty rows are dropped. The rest is normalised the same way a blur save is. */
export function hostsToStore(drafts) {
  return normalizeHosts(drafts);
}

/** A remove control belongs on every saved host, including the only one. */
export function rowHasRemove(value) {
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Enter saves the current field and opens a new empty row only when the last
 * row is not already empty.
 * @returns {{ drafts: string[], focus: number, store: string[] }}
 */
export function commitHostEnter(drafts, index) {
  const next = drafts.map((value, i) => (i === index ? normalizeHost(value) : value));
  const filled = next.filter((value) => value.trim() !== "");
  const rows = filled.length >= MAX_HOSTS ? filled : [...filled, ""];
  const focus = rows.findIndex((value) => value.trim() === "");
  return {
    drafts: rows.length ? rows : [""],
    focus: focus === -1 ? Math.max(0, rows.length - 1) : focus,
    store: hostsToStore(rows),
  };
}

/**
 * The add button focuses an existing empty row instead of appending another.
 * @returns {{ drafts: string[], focus: number, added: boolean }}
 */
export function addHostRow(drafts) {
  const emptyAt = drafts.findIndex((value) => value.trim() === "");
  if (emptyAt !== -1) return { drafts, focus: emptyAt, added: false };
  if (drafts.length >= MAX_HOSTS) return { drafts, focus: Math.max(0, drafts.length - 1), added: false };
  const next = [...drafts, ""];
  return { drafts: next, focus: next.length - 1, added: true };
}

/**
 * @returns {{ drafts: string[], store: string[] }}
 */
export function removeHostRow(drafts, index) {
  const next = drafts.filter((_, i) => i !== index);
  const store = hostsToStore(next);
  const filled = next.filter((value) => value.trim() !== "");
  if (filled.length === 0) return { drafts: [""], store };
  const hasEmpty = next.some((value) => value.trim() === "");
  const visible = !hasEmpty && next.length < MAX_HOSTS ? [...next, ""] : next;
  return { drafts: visible, store };
}
