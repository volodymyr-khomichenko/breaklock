/* global chrome */
import { dailyInsight, dailyRows } from "./statistics.js";

const daily = document.querySelector("#daily");
const insight = document.querySelector("#insight");
const period = document.querySelector("#period");
const history = document.querySelector("#history");
const empty = document.querySelector("#empty");
const clear = document.querySelector("#clear");
const status = document.querySelector("#status");
const dateFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
let data;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function duration(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (!minutes && ms > 0) return "<1 min";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
}

function summary(title, row) {
  const section = node("section", "", "panel");
  const list = node("dl");
  for (const [label, value] of [
    ["Focus time", duration(row.focusMs)], ["Break time", duration(row.breakMs)],
    ["Completed sessions", row.focusCount], ["Completed breaks", row.breakCount],
  ]) {
    const line = node("div");
    line.append(node("dt", label), node("dd", String(value)));
    list.append(line);
  }
  section.append(node("h2", title), list);
  return section;
}

function bar(label, value, max, className) {
  const group = node("div", "", className);
  const gauge = node("meter");
  gauge.max = max;
  gauge.value = value;
  gauge.setAttribute("aria-label", `${label}: ${duration(value)}`);
  group.append(node("span", `${label} ${duration(value)}`), gauge);
  return group;
}

function render() {
  const now = Date.now();
  const [yesterday, today] = dailyRows(data, now, 2);
  daily.replaceChildren(summary("Today", today), summary("Yesterday", yesterday));
  const message = dailyInsight(yesterday);
  insight.hidden = !message;
  insight.textContent = message ?? "";
  const rows = dailyRows(data, now, Number(period.value));
  const max = Math.max(0, ...rows.flatMap(({ focusMs, breakMs }) => [focusMs, breakMs]));
  empty.hidden = max > 0 || rows.some((row) => row.focusCount || row.breakCount);
  history.replaceChildren();
  if (!empty.hidden) return;
  for (const { time, focusMs, breakMs } of rows.reverse()) {
    const row = node("li");
    const comparison = node("div", "", "comparison");
    comparison.append(bar("Focus", focusMs, Math.max(1, max), "focus"), bar("Break", breakMs, Math.max(1, max), "break"));
    row.append(node("strong", dateFormat.format(time)), comparison);
    history.append(row);
  }
}

async function refresh(type) {
  try {
    const result = await chrome.runtime.sendMessage({ type });
    if (!result?.days) throw new Error("Statistics are unavailable.");
    data = result;
    render();
    status.hidden = type !== "statistics-clear";
    status.textContent = type === "statistics-clear" ? "Statistics cleared." : "";
  } catch {
    status.hidden = false;
    status.textContent = "Statistics are unavailable. Try opening this page again.";
  }
}

period.addEventListener("change", render);
clear.addEventListener("click", () => {
  if (window.confirm("Clear all recorded focus and break statistics from this device?")) void refresh("statistics-clear");
});
void refresh("statistics-get");
