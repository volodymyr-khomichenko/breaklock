const MAX_GAP = 90_000;
const CHECKPOINT = 30_000;
const MINUTE = 60_000;

export const emptyDay = { focusMs: 0, breakMs: 0, focusCount: 0, breakCount: 0 };

function dayKey(time) {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dayOffset(now, offset) {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).getTime();
}

function boundedDays(days, now) {
  const oldest = dayKey(dayOffset(now, -29));
  return Object.fromEntries(Object.entries(days ?? {}).filter(([key]) =>
    /^\d{4}-\d{2}-\d{2}$/.test(key) && key >= oldest).sort(([a], [b]) => a.localeCompare(b)).slice(-32));
}

function increment(days, date, field, value) {
  const key = dayKey(date);
  const row = days[key] ?? emptyDay;
  const previous = Number.isFinite(row[field]) && row[field] > 0 ? row[field] : 0;
  days[key] = { ...emptyDay, ...row, [field]: previous + value };
}

function recordDuration(days, phase, start, end) {
  const field = phase === "work" ? "focusMs" : "breakMs";
  while (start < end) {
    const boundary = Math.min(end, dayOffset(start, 1));
    increment(days, start, field, boundary - start);
    start = boundary;
  }
}

export function observeStatistics(data, previous, next, now, {
  continuous = true, complete = false, force = false, zone = Intl.DateTimeFormat().resolvedOptions().timeZone,
} = {}) {
  const cursor = data?.cursor;
  const active = next.phase === "work" || next.phase === "break";
  const matches = cursor?.phase === previous.phase && cursor?.endsAt === previous.endsAt;
  const continuousPoint = continuous && matches && cursor.zone === zone &&
    Number.isFinite(cursor.at) && now >= cursor.at && now - cursor.at <= MAX_GAP;
  const changed = previous.phase !== next.phase || previous.endsAt !== next.endsAt;
  if (!force && !changed && continuous) {
    if (!active && !cursor) return data;
    if (continuousPoint && now - cursor.at < CHECKPOINT) return data;
  }
  const days = boundedDays(data?.days, now);
  if (continuousPoint && (previous.phase === "work" || previous.phase === "break")) {
    const end = Math.min(now, previous.endsAt);
    recordDuration(days, previous.phase, cursor.at, end);
    if (complete && changed && cursor.at < previous.endsAt && end === previous.endsAt) {
      increment(days, end, previous.phase === "work" ? "focusCount" : "breakCount", 1);
    }
  }
  return { days: boundedDays(days, now), cursor: active ? { phase: next.phase, endsAt: next.endsAt, at: now, zone } : null };
}

export function dailyRows(data, now, length) {
  return Array.from({ length }, (_, index) => {
    const time = dayOffset(now, index + 1 - length);
    const key = dayKey(time);
    return { ...emptyDay, ...data?.days?.[key], time };
  });
}

export function dailyInsight(yesterday) {
  if (yesterday.focusCount < 1 || yesterday.focusMs < 30 * MINUTE) return null;
  if (yesterday.focusMs >= 240 * MINUTE) return "Yesterday was a busy focus day. Consider a gentler pace today.";
  const recovery = yesterday.breakMs / yesterday.focusMs;
  if (yesterday.breakCount && recovery >= 0.18 && recovery <= 0.6) return "A balanced work-rest routine. Keep it up!";
  if (recovery < 0.18) return "Consider giving yourself a little more recovery time.";
  return "A fresh day. Find your rhythm.";
}
