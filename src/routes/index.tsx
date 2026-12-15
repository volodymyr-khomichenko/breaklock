import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  catchUp,
  disable,
  enable,
  extendFocus,
  FOCUS_EXTENSION_MINUTES,
  formatRemaining,
  hostAllowed,
  normalize,
  setMinutes,
  type PhaseState,
} from "@/lib/breaklock";
import { sendToExtension, type ExtensionState } from "@/lib/extension-link";
import { BreakScreen } from "@/components/break-screen";
import { createDemoTimer, readDemoTimer, writeDemoStorage } from "@/lib/demo-timer";
import { demoPresetsKey, demoPresetChoiceKey, readDemoPresets } from "@/lib/demo-settings";
import { CUSTOM_PRESET_ID, presetLabel, presetOptions, presetSelection, type PresetChoice } from "../../extension/presets.js";
import navigationCss from "../../extension/navigation.css?inline";
import { progressPercent, unlockLabel, type BreakSet } from "../../extension/break-sets.js";
import { welcomeMarkup } from "../../extension/welcome-view.js";
import welcomePin from "../../extension/welcome-images/pin.webp?no-inline";
import welcomeOpen from "../../extension/welcome-images/open.webp?no-inline";
import welcomeRhythm from "../../extension/welcome-images/rhythm.webp?no-inline";
import welcomeReminders from "../../extension/welcome-images/reminders.webp?no-inline";
import welcomeStart from "../../extension/welcome-images/start.webp?no-inline";
import welcomeBreak from "../../extension/welcome-images/break.webp?no-inline";
import welcomeCss from "../../extension/welcome.css?inline";
import { version as extensionVersion } from "../../extension/manifest.json";
import { bindPopupFooter, popupFooterMarkup } from "../../extension/popup-footer.js";
import popupFooterCss from "../../extension/popup-footer.css?inline";
import popupCss from "../../extension/popup.css?inline";
import sessionCss from "../session.css?inline";

import { formatVerifiedTime, parseVerifiedBuild } from "@/lib/verified-build";

const CANONICAL_URL = "https://breaklock-two.vercel.app/";
const verifiedBuild = parseVerifiedBuild(import.meta.env.VITE_BREAKLOCK_DELIVERY);
const previousArchive = "https://breaklock-5tq57lz6h-volodymyrkhomichenko.vercel.app/__breaklock_technical/breaklock-1.3.24-cws.zip";

type TimerSearch = { app?: "1"; demo?: "1" | "onboarding" };

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): TimerSearch => {
    if (search.app === "1" || search.app === 1) return { app: "1" };
    if (search.demo === "onboarding") return { demo: "onboarding" };
    if (search.demo === "1" || search.demo === 1) return { demo: "1" };
    return {};
  },
  head: () => ({
    meta: [
      { title: "Breaklock" },
      { name: "robots", content: "noindex, nofollow" },
    ],
    links: [{ rel: "canonical", href: CANONICAL_URL }],
  }),
  component: Home,
});

function Home() {
  const { app, demo } = Route.useSearch();
  useEffect(() => {
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  if (demo === "onboarding") return <WelcomeDemo />;
  if (app || demo) return <Timer key={app ? "app" : "demo"} companion={app === "1"} />;

  return <DownloadDashboard />;
}

function DownloadDashboard() {
  const [localTime, setLocalTime] = useState<string>();
  useEffect(() => {
    if (verifiedBuild) setLocalTime(formatVerifiedTime(verifiedBuild.verifiedAt));
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col items-center justify-center px-6 py-12 text-center">
      <img src="/brand/logo-mark.svg" alt="" width={48} height={48} className="size-12" />
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-ink">Breaklock</h1>
      <p className="mt-2 text-sm text-muted">Version {verifiedBuild?.version ?? "1.3.24"}</p>
      {verifiedBuild && (
        <div className="mt-2 space-y-1 text-sm text-muted">
          <p>{verifiedBuild.status} · <code title={verifiedBuild.commit}>{verifiedBuild.commit.slice(0, 7)}</code></p>
          <p>
            Last updated{" "}
            <time dateTime={verifiedBuild.verifiedAt}>
              {localTime ?? `${formatVerifiedTime(verifiedBuild.verifiedAt, "UTC")} UTC`}
            </time>
          </p>
          <p className="break-all text-xs">SHA-256 <code>{verifiedBuild.sha256}</code></p>
        </div>
      )}
      <div className="mt-8 grid w-full gap-3">
        <a
          href={verifiedBuild?.archiveUrl ?? previousArchive}
          referrerPolicy="no-referrer"
          className="flex h-12 items-center justify-center rounded bg-pine px-4 text-sm font-bold text-paper"
        >
          Download Extension
        </a>
        <Link
          to="/"
          search={{ demo: "1" }}
          className="flex h-12 items-center justify-center rounded border border-line px-4 text-sm font-semibold text-pine"
        >
          Try Breaklock
        </Link>
      </div>
    </main>
  );
}

function WelcomeDemo() {
  const images = {
    pin: welcomePin, open: welcomeOpen, rhythm: welcomeRhythm,
    reminders: welcomeReminders, start: welcomeStart, break: welcomeBreak,
  };
  return <><style>{welcomeCss}</style><div dangerouslySetInnerHTML={{
    __html: welcomeMarkup({ images, logo: "/brand/logo-mark.svg", preview: true }),
  }} /></>;
}

const timerFooterMarkup = popupFooterMarkup(extensionVersion);

function PopupFooter() {
  const links = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!links.current) return;
    return bindPopupFooter(links.current, extensionVersion, {
      async read(key) { return localStorage.getItem(key) === "true"; },
      async write(key) { localStorage.setItem(key, "true"); },
    });
  }, []);
  return (
    <div>
      <footer className="footer">DEEP WORK. REAL BREAKS.</footer>
      <div ref={links} className="popup-links" dangerouslySetInnerHTML={{ __html: timerFooterMarkup }} />
    </div>
  );
}

function Timer({ companion }: { companion: boolean }) {
  const [state, setState] = useState<PhaseState>(() => normalize(undefined));
  const [now, setNow] = useState(0);
  const [asking, setAsking] = useState(false);
  const [breakSet, setBreakSet] = useState<BreakSet | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [feedbackHidden, setFeedbackHidden] = useState(false);
  const [workDraft, setWorkDraft] = useState<string | null>(null);
  const [breakDraft, setBreakDraft] = useState<string | null>(null);
  const [presetData, setPresetData] = useState<ReturnType<typeof readDemoPresets>>({ presets: [], choice: null });
  const [remoteChoice, setRemoteChoice] = useState<PresetChoice | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [setupRequiredVersion, setSetupRequiredVersion] = useState<string | null>(null);
  const [link, setLink] = useState<"unknown" | "on" | "off" | "lost">("unknown");
  const [starting, setStarting] = useState(false);
  const [extending, setExtending] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const startInFlight = useRef(false);
  const extendInFlight = useRef(false);
  const timerAction = useRef(0);
  const canStart = link === "on" || (link === "off" && !companion);
  const demo = link === "off" && !companion;
  const demoTimer = useRef<ReturnType<typeof createDemoTimer> | null>(null);
  const linkedRef = useRef(false);

  const showRemote = useCallback((remote: ExtensionState) => {
    const next = catchUp(normalize(remote), Date.now());
    setSetupRequiredVersion(remote.setupRequiredVersion ?? null);
    if (next.phase !== "off") setStartFailed(false);
    setReview(next.phase === "break" ? remote.reviewMessage ?? null : null);
    setFeedbackHidden(remote.feedbackHidden === true);
    setBreakSet((current) => {
      if (next.phase !== "break") return null;
      const incoming = remote.breakSet;
      if (incoming && Array.isArray(incoming.activities) && incoming.activities.length === 3) return incoming;
      return current;
    });
    setState(next);
  }, []);

  useEffect(() => {
    let gone = false;
    let checking = true;
    const initial = sendToExtension({ type: "get" });
    void initial.then((remote) => {
      checking = false;
      if (gone) return;
      if (remote) {
        linkedRef.current = true;
        setLink("on");
        showRemote(remote);
      } else {
        setLink(linkedRef.current ? "lost" : "off");
        if (linkedRef.current || companion) {
          setNow(Date.now());
          return;
        }
        demoTimer.current = createDemoTimer(({ timer, now, set, review }) => {
          setState(timer);
          setNow(now);
          setBreakSet(set);
          setReview(review);
        }, () => setAudioBlocked(true));
        demoTimer.current.tick();
      }
      setNow(Date.now());
    });
    const tick = window.setInterval(() => {
      if (demoTimer.current) {
        demoTimer.current.tick();
        return;
      }
      const t = Date.now();
      setNow(t);
      if (linkedRef.current) setState((prev) => catchUp(prev, t));
    }, 250);
    const poll = window.setInterval(() => {
      if (checking || startInFlight.current || extendInFlight.current) return;
      checking = true;
      const actionBeforePoll = timerAction.current;
      void sendToExtension({ type: "get" }).then((remote) => {
        checking = false;
        if (gone || actionBeforePoll !== timerAction.current) return;
        if (remote) {
          demoTimer.current?.close();
          demoTimer.current = null;
          linkedRef.current = true;
          setLink("on");
          showRemote(remote);
          return;
        }
        if (linkedRef.current) setLink("lost");
      });
    }, 1000);
    const flush = () => { if (document.hidden) demoTimer.current?.flush(); };
    document.addEventListener("visibilitychange", flush);
    return () => {
      gone = true;
      demoTimer.current?.close();
      demoTimer.current = null;
      document.removeEventListener("visibilitychange", flush);
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [companion, showRemote]);

  useEffect(() => { setAsking(false); }, [state.phase]);

  useEffect(() => {
    if (!demo) return;
    const refresh = () => setPresetData(readDemoPresets());
    refresh();
    window.addEventListener("focus", refresh);
    const storage = (event: StorageEvent) => {
      if (event.key === demoPresetsKey || event.key === demoPresetChoiceKey) refresh();
    };
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", storage);
    };
  }, [demo]);

  const presets = demo ? presetData.presets : [];
  const savedChoice = demo ? presetData.choice : remoteChoice;
  const choices = presetOptions(state, presets, savedChoice);

  function applyPreset(id: string) {
    if (state.phase !== "off") return;
    const existing = demo ? readDemoPresets() : { presets, choice: savedChoice };
    const selection = presetSelection(demo ? readDemoTimer(state) : state, existing.presets, existing.choice, id);
    if (!selection && id === CUSTOM_PRESET_ID) {
      window.open(`/settings${demo ? "" : "?app=1"}#manual-duration`, "_blank", "noopener");
      return;
    }
    if (!selection) return;
    if (demoTimer.current) {
      demoTimer.current.change((current) => {
        if (current.phase !== "off") return current;
        const saved = readDemoPresets();
        const next = presetSelection(current, saved.presets, saved.choice, id);
        if (!next) return current;
        writeDemoStorage(demoPresetChoiceKey, next.choice);
        setPresetData({ presets: saved.presets, choice: next.choice });
        return { ...current, ...next.durations };
      });
    } else if (link === "on") {
      void sendToExtension({ type: "settings", ...selection.durations }).then((remote) => {
        if (!remote) return;
        setRemoteChoice(selection.choice);
        showRemote(remote);
      });
    }
  }

  function changeDuration(kind: "work" | "break", raw: string, delta = 0) {
    if (kind === "work") setWorkDraft(null);
    else setBreakDraft(null);
    if (state.phase !== "off" || (!delta && !raw.trim())) return;
    const key = kind === "work" ? "workMinutes" : "breakMinutes";
    function durationsFor(current: PhaseState) {
      const { workMinutes, breakMinutes } = current;
      return { workMinutes, breakMinutes, [key]: setMinutes(current, kind, delta ? current[key] + delta : raw)[key] };
    }
    if (demoTimer.current) {
      demoTimer.current.change((current) => {
        if (current.phase !== "off") return current;
        const durations = durationsFor(current);
        if (durations[key] === current[key]) return current;
        const choice = { id: CUSTOM_PRESET_ID, custom: durations };
        writeDemoStorage(demoPresetChoiceKey, choice);
        setPresetData({ ...readDemoPresets(), choice });
        return { ...current, ...durations };
      });
    } else if (link === "on") {
      const durations = durationsFor(state);
      if (durations[key] === state[key]) return;
      void sendToExtension({ type: "settings", [key]: durations[key] }).then((remote) => {
        if (!remote || remote.phase !== "off") return;
        setRemoteChoice({ id: CUSTOM_PRESET_ID, custom: remote });
        showRemote(remote);
      });
    }
  }

  function toggle() {
    if (state.phase === "work") {
      setAsking(true);
      return;
    }
    if (state.phase !== "off" || !canStart || startInFlight.current) return;
    if (link === "on") {
      if (setupRequiredVersion) return;
      timerAction.current += 1;
      startInFlight.current = true;
      setStarting(true);
      setStartFailed(false);
      void sendToExtension({ type: "enable" }).then((remote) => {
        startInFlight.current = false;
        setStarting(false);
        if (remote && (!remote.rejected || remote.phase === "off")) showRemote(remote);
        if ((!remote || remote.rejected || remote.phase === "off") && !remote?.setupRequiredVersion) {
          setStartFailed(true);
        }
      });
      return;
    }
    demoTimer.current?.change(enable);
  }

  function extend() {
    if (state.phase !== "work" || state.focusExtended || state.endsAt == null || extendInFlight.current) return;
    const endsAt = state.endsAt;
    if (linkedRef.current) {
      if (link !== "on") return;
      timerAction.current += 1;
      extendInFlight.current = true;
      setExtending(true);
      void sendToExtension({ type: "extend-focus", endsAt }).then((remote) => {
        extendInFlight.current = false;
        setExtending(false);
        if (remote) showRemote(remote);
      });
      return;
    }
    demoTimer.current?.change((current, now) => extendFocus(current, now, endsAt));
  }

  function stop(takeBreak: boolean) {
    setAsking(false);
    if (linkedRef.current) {
      void sendToExtension({ type: "disable", takeBreak }).then((remote) => {
        if (remote) showRemote(remote);
      });
      return;
    }
    demoTimer.current?.change((current, now) => current.phase === "work" ? disable(current, now, takeBreak) : current);
  }

  const locked = state.phase === "break";
  const displayMs =
    state.phase === "off" || state.endsAt == null || now === 0
      ? state.workMinutes * 60000
      : state.endsAt - now;
  const time = formatRemaining(displayMs);
  const pageHost = typeof window === "undefined" ? "" : window.location.hostname;
  const allowed = locked && hostAllowed(pageHost, state.allowHosts);
  const running = state.phase !== "off";
  const slogan =
    state.phase === "work" ? "One task. Full attention." : locked ? breakSet?.slogan || "" : "Make time for deep work.";
  const hint = locked
    ? breakSet?.subtitle ||
      (state.allowHosts.length
        ? `Closed, except ${state.allowHosts.join(", ")}.`
        : "Tabs stay closed until the time is up.")
    : state.phase === "work"
      ? "Protect your time from distractions."
      : `${state.workMinutes} minutes of focus. ${state.breakMinutes} minutes of recovery.`;
  const progress =
    !running || state.endsAt == null || now === 0
      ? 0
      : progressPercent(
          locked ? state.breakMinutes : state.workMinutes + (state.focusExtended ? FOCUS_EXTENSION_MINUTES : 0),
          state.endsAt, now,
        );

  if (locked && !allowed && state.endsAt != null && now > 0) {
    return <BreakScreen
      set={breakSet}
      endsAt={state.endsAt}
      breakMinutes={state.breakMinutes}
      now={now}
      demo={demo}
      review={review}
      feedbackHidden={linkedRef.current ? feedbackHidden : undefined}
      onFeedbackChange={linkedRef.current ? (hidden) => {
        void sendToExtension({ type: "set-feedback-visibility", hidden }).then((remote) => {
          if (typeof remote?.feedbackHidden === "boolean") setFeedbackHidden(remote.feedbackHidden);
        });
      } : undefined}
    />;
  }
  const setupPending = link === "on" && !running && setupRequiredVersion;
  const session = (
    <>
      <style>{popupCss + navigationCss + popupFooterCss + sessionCss}</style>
      <div className={companion ? "session-root popup app" : "session-root popup"}>
        <main>
          <header className="brand">
            <img src="/brand/icon32.png" alt="" width={28} height={28} />
            Breaklock
            <div><small>Pomodoro & Deep Work Timer</small></div>
            {link === "on" || demo ? <nav className="timer-nav" aria-label="Timer pages">
              <a href={demo ? "/settings" : "/settings?app=1"} target="_blank" rel="noopener" title="Settings" aria-label="Settings">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2.5" fill="white"/><circle cx="15" cy="17" r="2.5" fill="white"/></svg>
              </a>
              {demo && <a href="/statistics" target="_blank" rel="noopener" title="Statistics" aria-label="Statistics"
                onClick={() => demoTimer.current?.flush()}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19h16M7 15v-4m5 4V5m5 10V8"/></svg>
              </a>}
            </nav> : null}
          </header>
          <section className={running ? "panel timer live" : "panel timer"}>
            <p className="phase">{locked ? "Break" : state.phase === "work" ? "Focus session" : "Ready to focus"}</p>
            <p className="time">{time}</p>
            <div className="progress" hidden={!running}>
              <i style={{ width: `${progress}%` }} />
            </div>
            <p className="caption end" hidden={!running || state.endsAt == null}>
              {locked ? "Screen unlocks at" : "Next break at"} <strong>{state.endsAt ? unlockLabel(state.endsAt, now) : ""}</strong>
              {state.phase === "work" && !state.focusExtended && !asking ? (
                <button type="button" className="secondary extend-focus" onClick={extend}
                  disabled={extending || displayMs <= 0 || (linkedRef.current && link !== "on")}>
                  +5 min
                </button>
              ) : null}
            </p>
            {slogan ? <h2 className="slogan">{slogan}</h2> : null}
            <p className="hint">{hint}</p>
            {setupPending ? (
              <div id="setup">
                <h2 className="slogan">One-time setup</h2>
                <p className="hint">Before starting your first session after installing or updating Breaklock, save your work and manually reload your open tabs.</p>
                <p className="hint">Breaklock never reloads tabs automatically and cannot verify which tabs you reloaded.</p>
                <button
                  type="button"
                  id="acknowledge-setup"
                  className="action primary"
                  onClick={() => {
                    void sendToExtension({ type: "acknowledge-setup", version: setupPending }).then((remote) => {
                      if (remote) showRemote(remote);
                    });
                  }}
                >
                  I’ve saved and reloaded my tabs
                </button>
              </div>
            ) : asking && state.phase === "work" ? (
              <div id="choice">
                <p className="ask">Start a break?</p>
                <div className="choice">
                  <button type="button" className="primary" onClick={() => stop(true)}>
                    Start break
                  </button>
                  <button type="button" className="secondary" onClick={() => stop(false)}>
                    Just stop
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={toggle}
                disabled={locked || (state.phase === "off" && (!canStart || starting))}
                className={state.phase === "off" ? "action primary" : "action secondary"}
              >
                {starting ? "Starting…" : state.phase === "off" ? "Start session" : locked ? "Locked" : "Stop session"}
              </button>
            )}
            {startFailed && !running && !setupPending ? (
              <p className="hint" role="status">The extension did not confirm the start. Try again when it is connected.</p>
            ) : null}
          </section>
          {!running ? (
            <section className="panel settings">
              <span className="label">Session settings</span>
              <MinuteRow label="Work" value={workDraft ?? String(state.workMinutes)} min={1} max={180}
                decLabel="Decrease work time" incLabel="Increase work time" disabled={!canStart}
                onDraft={setWorkDraft} onCommit={(raw) => changeDuration("work", raw)} onStep={(delta) => changeDuration("work", "", delta)} />
              <MinuteRow label="Rest" value={breakDraft ?? String(state.breakMinutes)} min={1} max={120}
                decLabel="Decrease rest time" incLabel="Increase rest time" disabled={!canStart}
                onDraft={setBreakDraft} onCommit={(raw) => changeDuration("break", raw)} onStep={(delta) => changeDuration("break", "", delta)} />
              {!setupPending && canStart ? <div className="preset-picker">
                <header>
                  <label className="label" htmlFor="preset-choice">Focus presets</label>
                  {demo && <a href="/settings#focus-presets" target="_blank" rel="noopener">Manage presets</a>}
                </header>
                <select id="preset-choice" aria-describedby="preset-duration-label" value={choices.id}
                  onChange={(event) => applyPreset(event.target.value)}>
                  {choices.options.map((option) => <option key={option.id} value={option.id}>{presetLabel(option)}</option>)}
                </select>
                <p id="preset-duration-label">Focus / Break duration</p>
              </div> : null}
            </section>
          ) : null}
          {audioBlocked && demo && <p className="note" role="status">Your browser blocked reminder audio. Check this tab’s sound settings.</p>}
          <section className="panel next" hidden={state.phase !== "work"}>
            <p className="label">Next recovery block</p>
            <strong>{state.breakMinutes}-minute break</strong>
          </section>
          {link === "unknown" ? null : (
            <p className={link === "on" ? "connection" : "connection off"}>
              {link === "on" ? "Extension connected" : companion || link === "lost"
                ? "Connect the extension to start a session."
                : "Extension not connected. Website blocking is not active."}
            </p>
          )}
          <PopupFooter />
        </main>
      </div>
    </>
  );

  return <div className="app-page">{session}</div>;
}

function MinuteRow({
  label,
  value,
  min,
  max,
  decLabel,
  incLabel,
  onDraft,
  onCommit,
  onStep,
  disabled,
}: {
  label: string;
  value: string;
  min: number;
  max: number;
  decLabel: string;
  incLabel: string;
  onDraft: (value: string) => void;
  onCommit: (value: string) => void;
  onStep: (delta: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className="row">
      <span>{label}</span>
      <div className="step">
        <button type="button" aria-label={decLabel} onClick={() => onStep(-1)} disabled={disabled}>
          −
        </button>
        <input
          aria-label={`${label} minutes`}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          onChange={(event) => onDraft(event.target.value)}
          onBlur={(event) => onCommit(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
        />
        <span>min</span>
        <button type="button" aria-label={incLabel} onClick={() => onStep(1)} disabled={disabled}>
          +
        </button>
      </div>
    </div>
  );
}
