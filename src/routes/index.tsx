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
  MAX_HOSTS,
  normalize,
  normalizeHost,
  setHosts,
  setMinutes,
  type PhaseState,
} from "@/lib/breaklock";
import { sendToExtension, type ExtensionState } from "@/lib/extension-link";
import { BreakScreen } from "@/components/break-screen";
import { DemoPresets } from "@/components/demo-presets";
import { DemoStatistics } from "@/components/demo-statistics";
import { createDemoTimer, readDemoTimer, type DemoReminderMode, type DemoStatistics as StatisticsData } from "@/lib/demo-timer";
import { reminderMode } from "../../extension/reminders.js";
import { progressPercent, unlockLabel, type BreakSet } from "../../extension/break-sets.js";
import { mountWelcome, welcomeMarkup } from "../../extension/welcome-view.js";
import welcomeCss from "../../extension/welcome.css?inline";
import sessionCss from "../session.css?inline";

const CANONICAL_URL = "https://breaklock-two.vercel.app/";
const EXTENSION_VERSION = "1.3.24";
const ARCHIVE_URL = `https://breaklock-5tq57lz6h-volodymyrkhomichenko.vercel.app/__breaklock_technical/breaklock-${EXTENSION_VERSION}-cws.zip`;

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

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col items-center justify-center px-6 py-12 text-center">
      <img src="/brand/logo-mark.svg" alt="" width={48} height={48} className="size-12" />
      <h1 className="mt-4 text-3xl font-semibold tracking-tight text-ink">Breaklock</h1>
      <p className="mt-2 text-sm text-muted">Version {EXTENSION_VERSION}</p>
      <div className="mt-8 grid w-full gap-3">
        <a
          href={ARCHIVE_URL}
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
  const root = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  const navigate = Route.useNavigate();
  useEffect(() => {
    if (!root.current || started) return;
    return mountWelcome(root.current, {
      async read() {
        return catchUp(readDemoTimer(), Date.now());
      },
      async start({ durations }) {
        await new Promise<void>((resolve, reject) => {
          let accepted = false;
          const controller = createDemoTimer(() => {
            controller.close();
            if (accepted) resolve();
            else reject(new Error("A demo timer session is already active."));
          }, () => undefined);
          controller.change((current, now) => {
            if (current.phase !== "off") return current;
            accepted = true;
            const configured = durations
              ? setMinutes(setMinutes(current, "work", durations.workMinutes), "break", durations.breakMinutes)
              : current;
            return enable(configured, now);
          });
        });
        setStarted(true);
      },
      later() {
        void navigate({ search: { demo: "1" } });
      },
    });
  }, [started, navigate]);
  if (started) return <Timer companion={false} standalone />;
  return <><style>{welcomeCss}</style><div ref={root} dangerouslySetInnerHTML={{ __html: welcomeMarkup(true) }} /></>;
}

function Timer({ companion, standalone = false }: { companion: boolean; standalone?: boolean }) {
  const [state, setState] = useState<PhaseState>(() => normalize(undefined));
  const [now, setNow] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [workDraft, setWorkDraft] = useState<string | null>(null);
  const [breakDraft, setBreakDraft] = useState<string | null>(null);
  const [allowDrafts, setAllowDrafts] = useState<string[] | null>(null);
  const [invalidHosts, setInvalidHosts] = useState(false);
  const [asking, setAsking] = useState(false);
  const [breakSet, setBreakSet] = useState<BreakSet | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [statistics, setStatistics] = useState<StatisticsData | null>(null);
  const [showStatistics, setShowStatistics] = useState(false);
  const [mode, setMode] = useState<DemoReminderMode>("off");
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
    const initial = standalone ? Promise.resolve(null) : sendToExtension({ type: "get" });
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
        demoTimer.current = createDemoTimer(({ timer, now, set, review, statistics, mode }) => {
          setState(timer);
          setNow(now);
          setBreakSet(set);
          setReview(review);
          setStatistics(statistics);
          setMode(mode);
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
      if (standalone || checking || startInFlight.current || extendInFlight.current) return;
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
  }, [companion, showRemote, standalone]);

  useEffect(() => {
    setDirty(false);
    setAsking(false);
  }, [state.phase]);

  function sendSettings(next: PhaseState) {
    void sendToExtension({
      type: "settings",
      workMinutes: next.workMinutes,
      breakMinutes: next.breakMinutes,
      allowHosts: next.allowHosts,
    }).then((remote) => {
      if (remote) showRemote(remote);
    });
  }

  function persist(update: (state: PhaseState) => PhaseState) {
    if (demoTimer.current) demoTimer.current.change(update);
    else if (linkedRef.current) {
      const next = update(catchUp(state, Date.now()));
      setState(next);
      sendSettings(next);
    }
  }

  function saveAllowedHosts(drafts: string[]) {
    const invalid = drafts.some((value) => value.trim() !== "" && !normalizeHost(value));
    setInvalidHosts(invalid);
    setAllowDrafts(invalid ? drafts : null);
    if (!invalid) persist((current) => setHosts(current, drafts));
  }

  function step(kind: "work" | "break", delta: number) {
    if (state.phase === "break") return;
    if (kind === "work") setWorkDraft(null);
    else setBreakDraft(null);
    persist((current) => setMinutes(current, kind, (kind === "work" ? current.workMinutes : current.breakMinutes) + delta));
    if (state.phase === "work") setDirty(true);
  }

  function commitDraft(kind: "work" | "break", raw: string) {
    if (kind === "work") setWorkDraft(null);
    else setBreakDraft(null);
    if (raw.trim() === "") return;
    persist((current) => setMinutes(current, kind, raw));
    if (state.phase === "work") setDirty(true);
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
  const hosts = allowDrafts ?? (state.allowHosts.length ? state.allowHosts : [""]);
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
      ? dirty
        ? "The new time starts with the next block."
        : "Protect your time from distractions."
      : `${state.workMinutes} minutes of focus. ${state.breakMinutes} minutes of recovery.`;
  const progress =
    !running || state.endsAt == null || now === 0
      ? 0
      : progressPercent(
          locked ? state.breakMinutes : state.workMinutes + (state.focusExtended ? FOCUS_EXTENSION_MINUTES : 0),
          state.endsAt, now,
        );

  if (locked && !allowed && state.endsAt != null && now > 0) {
    return <BreakScreen set={breakSet} endsAt={state.endsAt} breakMinutes={state.breakMinutes} now={now} demo={demo} review={review} />;
  }
  if (demo && showStatistics) {
    return <DemoStatistics data={statistics} now={now} close={() => setShowStatistics(false)} clear={() => demoTimer.current?.clear()} />;
  }

  const setupPending = link === "on" && !running && setupRequiredVersion;
  const session = (
    <>
      <style>{sessionCss}</style>
      <div className={companion ? "session-root app" : "session-root"}>
        <header className="brand">
          <img src="/brand/logo-mark.svg" alt="" />
          Breaklock
          <div>
            <small>Pomodoro & Deep Work Timer</small>
          </div>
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
            <div>
              <h2 className="slogan">One-time setup</h2>
              <p className="hint">Before starting your first session after installing or updating Breaklock, save your work and manually reload your open tabs.</p>
              <p className="hint">Breaklock never reloads tabs automatically and cannot verify which tabs you reloaded.</p>
              <button
                type="button"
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
            <div>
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
        {state.phase === "off" ? (
          <section className="panel settings">
            <span className="label">Session settings</span>
            <MinuteRow
              label="Work"
              value={workDraft ?? String(state.workMinutes)}
              min={1}
              max={180}
              decLabel="Decrease work time"
              incLabel="Increase work time"
              onDraft={setWorkDraft}
              onCommit={(raw) => commitDraft("work", raw)}
              onStep={(delta) => step("work", delta)}
              disabled={locked}
            />
            <MinuteRow
              label="Rest"
              value={breakDraft ?? String(state.breakMinutes)}
              min={1}
              max={120}
              decLabel="Decrease rest time"
              incLabel="Increase rest time"
              onDraft={setBreakDraft}
              onCommit={(raw) => commitDraft("break", raw)}
              onStep={(delta) => step("break", delta)}
              disabled={locked}
            />
          </section>
        ) : null}
        {demo && state.phase === "off" && <DemoPresets apply={(preset) => persist((current) =>
          current.phase === "off" ? { ...current, workMinutes: preset.workMinutes, breakMinutes: preset.breakMinutes } : current
        )} />}
        {demo && <section className="panel demo-tools">
          <label className="reminder-setting">Focus reminder{" "}
            <select value={mode} onChange={(event) => {
              setAudioBlocked(false);
              demoTimer.current?.setMode(reminderMode(event.target.value));
            }}>
              <option value="off">Off</option>
              <option value="voice">Voice</option>
              <option value="sound">Sound</option>
            </select>
          </label>
          <p className="note">Keep this tab open for reminders. Your browser may block or delay audio, especially in background tabs.</p>
          {audioBlocked && <p className="note" role="status">Your browser blocked reminder audio. Check this tab’s sound settings.</p>}
          <button type="button" className="secondary" onClick={() => {
            demoTimer.current?.flush();
            setShowStatistics(true);
          }}>Statistics</button>
        </section>}
        <details>
          <summary className="host-count">Allowed websites ({state.allowHosts.length})</summary>
          <div className="hosts" data-hosts>
            {hosts.map((value, index) => (
              <div key={index} className="host">
                <input
                  aria-label={`Allowed website ${index + 1}`}
                  aria-invalid={invalidHosts && value.trim() !== "" && !normalizeHost(value)}
                  aria-describedby="host-error"
                  placeholder="spotify.com"
                  spellCheck={false}
                  autoComplete="off"
                  disabled={locked}
                  value={value}
                  onChange={(event) => {
                    const next = [...hosts];
                    next[index] = event.target.value;
                    setAllowDrafts(next);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      event.currentTarget.blur();
                    }
                  }}
                  onBlur={(event) => {
                    const root = event.currentTarget.closest("[data-hosts]");
                    const next = event.relatedTarget;
                    if (root && next instanceof Node && root.contains(next)) return;
                    const current = root
                      ? [...root.querySelectorAll("input")].map((input) => input.value)
                      : hosts;
                    saveAllowedHosts(current);
                  }}
                />
                {value.trim() ? (
                  <button
                    type="button"
                    aria-label="Remove website"
                    disabled={locked}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      const root = event.currentTarget.closest("[data-hosts]");
                      const current = root
                        ? [...root.querySelectorAll("input")].map((input) => input.value)
                        : hosts;
                      current.splice(index, 1);
                      saveAllowedHosts(current);
                    }}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ))}
            {hosts.length < MAX_HOSTS ? (
              <button
                type="button"
                className="add"
                disabled={locked || hosts.some((value) => value.trim() === "")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  const root = event.currentTarget.closest("[data-hosts]");
                  const current = root
                    ? [...root.querySelectorAll("input")].map((input) => input.value)
                    : hosts;
                  if (current.some((value) => value.trim() === "")) return;
                  setAllowDrafts([...current, ""]);
                }}
              >
                + Add website
              </button>
            ) : null}
            <p id="host-error" className="hint" role="status" hidden={!invalidHosts}>
              Enter a valid hostname, IP address, or HTTP(S) URL.
            </p>
          </div>
        </details>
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
        <footer className="footer">DEEP WORK. REAL BREAKS.</footer>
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
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          onChange={(event) => onDraft(event.target.value)}
          onBlur={(event) => onCommit(event.target.value)}
        />
        <span>min</span>
        <button type="button" aria-label={incLabel} onClick={() => onStep(1)} disabled={disabled}>
          +
        </button>
      </div>
    </div>
  );
}
