import { catchUp, normalize, type PhaseState } from "./breaklock";
import { applyRotation, snapshotSet, type BreakSet } from "../../extension/break-sets.js";
import { observeStatistics, type Statistics } from "../../extension/statistics.js";
import { reminderDeadline, reminderMode, type ReminderMode } from "../../extension/reminders.js";
import { reminderClip } from "../../extension/reminder-clips.js";
import { reviewMessage, rotateReview, type ReviewRotation } from "../../extension/reviews.js";
import { demoAudioUrl } from "./demo-audio";

const timerKey = "breaklock";
export const statisticsKey = "breaklock-demo-statistics";
export const modeKey = "breaklock-demo-reminder-mode";
export const voiceKey = "breaklock-demo-reminder-voice";
const receiptKey = "breaklock-demo-reminder-receipt";

export type DemoStatistics = Statistics;
export type DemoReminderMode = ReminderMode;
type TimerUpdate = (state: PhaseState, now: number) => PhaseState;
type Receipt = { endsAt: number | null; minutes: number[] };

export function readDemoStorage<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function writeDemoStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The timer can still run in memory when storage is unavailable.
  }
}

export function readDemoTimer(fallback = normalize(undefined)) {
  return normalize(readDemoStorage(timerKey, fallback));
}

type DemoSnapshot = {
  timer: PhaseState;
  now: number;
  statistics: DemoStatistics | null;
  set: BreakSet | null;
  review: string | null;
  mode: DemoReminderMode;
};

export function createDemoTimer(publish: (snapshot: DemoSnapshot) => void, audioBlocked: () => void) {
  let timer = normalize(undefined);
  let stats: DemoStatistics | null = null;
  let mode: DemoReminderMode = "off";
  let receipt: Receipt | null = null;
  let observed: { at: number; endsAt: number | null; mode: DemoReminderMode } | null = null;
  let observedSince: number | null = null;
  let closed = false;
  let audio: HTMLAudioElement | null = null;

  function withTimer(update?: TimerUpdate, options: { clear?: boolean; mode?: DemoReminderMode; flush?: boolean } = {}) {
    const run = () => {
      if (closed) return;
      const now = Date.now();
      const previous = readDemoTimer(timer);
      const current = catchUp(previous, now);
      const next = update ? update(current, now) : current;
      mode = options.mode ?? reminderMode(readDemoStorage(modeKey, mode));
      if (options.mode) writeDemoStorage(modeKey, mode);

      const savedStats = options.clear ? null : readDemoStorage(statisticsKey, stats);
      if (observedSince === null || !observed || now < observed.at || now - observed.at > 90_000) observedSince = now;
      // Clip this tab's observation to when it opened or resumed. Leave a shared cursor
      // alone until this tab has a checkpoint or a transition to record.
      const cursor = savedStats?.cursor;
      const startingStats = savedStats && cursor && cursor.at < observedSince
        ? { ...savedStats, cursor: { ...cursor, at: observedSince } }
        : savedStats;
      let measured = observeStatistics(startingStats, previous, current, now, {
        complete: true, force: options.clear || options.flush,
      }) ?? null;
      if (next !== current) measured = observeStatistics(measured, current, next, now, { complete: false }) ?? null;
      stats = measured === startingStats ? savedStats : measured;
      if (stats !== savedStats || options.clear) writeDemoStorage(statisticsKey, stats);

      receipt = readDemoStorage(receiptKey, receipt);
      if (next.focusExtended && !current.focusExtended && receipt?.endsAt === current.endsAt) {
        receipt = { ...receipt, endsAt: next.endsAt };
        writeDemoStorage(receiptKey, receipt);
      }
      if (next !== previous) writeDemoStorage(timerKey, next);
      timer = next;

      if (receipt?.endsAt !== timer.endsAt) receipt = { endsAt: timer.endsAt, minutes: [] };
      if (mode !== "off" && observed && observed.mode === mode && observed.endsAt === timer.endsAt) {
        for (const minutes of [3, 1]) {
          const due = reminderDeadline(timer, minutes);
          if (due === null || observed.at >= due || now < due || now > due + 8_000 || receipt.minutes.includes(minutes)) continue;
          receipt.minutes.push(minutes);
          writeDemoStorage(receiptKey, receipt);
          audio = new Audio(demoAudioUrl(reminderClip(mode, minutes, readDemoStorage(voiceKey, null))));
          void audio.play().catch(() => { if (!closed) audioBlocked(); });
        }
      }
      observed = { at: now, endsAt: timer.endsAt, mode };

      let set: BreakSet | null = null;
      let review: string | null = null;
      if (timer.phase === "break") {
        const priorSet = readDemoStorage<Parameters<typeof applyRotation>[0]>("breaklock-rotation", null);
        const rotation = applyRotation(priorSet, timer);
        if (priorSet?.breakId !== rotation.breakId) writeDemoStorage("breaklock-rotation", rotation);
        set = snapshotSet(rotation.setId);
        const priorReview = readDemoStorage<ReviewRotation | null>("breaklock-demo-review", null);
        const nextReview = rotateReview(priorReview, timer);
        if (priorReview?.breakId !== nextReview.breakId) writeDemoStorage("breaklock-demo-review", nextReview);
        review = reviewMessage(nextReview);
      }
      publish({ timer, now, statistics: stats, set, review, mode });
    };
    // A shared origin lock keeps simultaneous tabs from double-counting a phase or playing a cue twice.
    if (navigator.locks) void navigator.locks.request(timerKey, run).catch(() => undefined);
    else run();
  }

  return {
    tick: () => withTimer(),
    change: (update: TimerUpdate) => withTimer(update),
    clear: () => withTimer(undefined, { clear: true }),
    setMode: (next: DemoReminderMode) => withTimer(undefined, { mode: next }),
    flush: () => withTimer(undefined, { flush: true }),
    close() {
      closed = true;
      audio?.pause();
    },
  };
}
