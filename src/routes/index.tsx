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
  parseRest,
  pickRest,
  setHosts,
  setMinutes,
  type PhaseState,
} from "@/lib/breaklock";
import { sendToExtension, type ExtensionState } from "@/lib/extension-link";
import { BreakScreen } from "@/components/break-screen";
import { applyRotation, progressPercent, snapshotSet, unlockLabel, type BreakRotation, type BreakSet } from "../../extension/break-sets.js";
import sessionCss from "../session.css?inline";

const CANONICAL_URL = "https://breaklock-two.vercel.app/";
const STORAGE_KEY = "breaklock";
const EXTENSION_VERSION = "1.3.24";
const ARCHIVE_URL = `https://breaklock-5tq57lz6h-volodymyrkhomichenko.vercel.app/__breaklock_technical/breaklock-${EXTENSION_VERSION}-cws.zip`;

type TimerSearch = { app?: "1"; demo?: "1" };

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): TimerSearch => {
    if (search.app === "1" || search.app === 1) return { app: "1" };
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

function save(state: PhaseState, cue: string, restCue = "") {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, cue, restCue }));
  } catch {
    /* private mode */
  }
}

function Home() {
  const { app, demo } = Route.useSearch();
  useEffect(() => {
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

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

function Timer({ companion }: { companion: boolean }) {
  const [state, setState] = useState<PhaseState>(() => normalize(undefined));
  const [now, setNow] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [workDraft, setWorkDraft] = useState<string | null>(null);
  const [breakDraft, setBreakDraft] = useState<string | null>(null);
  const [allowDrafts, setAllowDrafts] = useState<string[] | null>(null);
  const [invalidHosts, setInvalidHosts] = useState(false);
  const [asking, setAsking] = useState(false);
  const [breakSet, setBreakSet] = useState<BreakSet | null>(null);
  const [setupRequiredVersion, setSetupRequiredVersion] = useState<string | null>(null);
  const [link, setLink] = useState<"unknown" | "on" | "off" | "lost">("unknown");
  const [starting, setStarting] = useState(false);
  const [extending, setExtending] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const startInFlight = useRef(false);
  const extendInFlight = useRef(false);
  const timerAction = useRef(0);
  const canStart = link === "on" || (link === "off" && !companion);
  const cueRef = useRef("");
  const restRef = useRef("");
  const linkedRef = useRef(false);
  const rotationRef = useRef<BreakRotation | null>(
    typeof window === "undefined"
      ? null
      : (() => {
          try {
            return JSON.parse(localStorage.getItem("breaklock-rotation") || "null") as BreakRotation | null;
          } catch {
            return null;
          }
        })(),
  );

  const showRemote = useCallback((remote: ExtensionState) => {
    const next = catchUp(normalize(remote), Date.now());
    setSetupRequiredVersion(remote.setupRequiredVersion ?? null);
    if (next.phase !== "off") setStartFailed(false);
    const storedRest = typeof remote.restCue === "string" ? remote.restCue : "";
    restRef.current = next.phase === "break" ? (parseRest(storedRest) ? storedRest : pickRest("")) : "";
    setBreakSet((current) => {
      if (next.phase !== "break") return null;
      const incoming = remote.breakSet;
      if (incoming && Array.isArray(incoming.activities) && incoming.activities.length === 3) return incoming;
      return current;
    });
    setState(next);
  }, []);

  function remember(state: PhaseState, nextCue: string) {
    cueRef.current = nextCue;
    save(state, nextCue, restRef.current);
  }

  useEffect(() => {
    let gone = false;
    let checking = true;
    void sendToExtension({ type: "get" }).then((remote) => {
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
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as PhaseState & { cue?: unknown; restCue?: unknown };
            const normalized = normalize(parsed);
            const next = catchUp(normalized, Date.now());
            const storedCue = typeof parsed.cue === "string" ? parsed.cue : "";
            const storedRest = typeof parsed.restCue === "string" ? parsed.restCue : "";
            const nextRest = next.phase === "break" ? (parseRest(storedRest) ? storedRest : pickRest("")) : "";
            cueRef.current = "";
            restRef.current = nextRest;
            setState(next);
            if (
              next.phase !== normalized.phase ||
              next.endsAt !== normalized.endsAt ||
              next.enabled !== normalized.enabled ||
              storedCue !== "" ||
              nextRest !== storedRest
            ) {
              save(next, "", nextRest);
            }
          }
        } catch {
          /* keep defaults */
        }
      }
      setNow(Date.now());
    });
    const tick = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      setState((prev) => {
        const next = catchUp(prev, t);
        if (next.phase === prev.phase && next.endsAt === prev.endsAt) return prev;
        if (linkedRef.current) return next;
        const nextRest =
          prev.phase !== "break" && next.phase === "break"
            ? pickRest(restRef.current)
            : next.phase === "break"
              ? parseRest(restRef.current)
                ? restRef.current
                : pickRest("")
              : "";
        cueRef.current = "";
        restRef.current = nextRest;
        save(next, "", nextRest);
        return next;
      });
    }, 250);
    const poll = window.setInterval(() => {
      if (checking || startInFlight.current || extendInFlight.current) return;
      checking = true;
      const actionBeforePoll = timerAction.current;
      void sendToExtension({ type: "get" }).then((remote) => {
        checking = false;
        if (gone || actionBeforePoll !== timerAction.current) return;
        if (remote) {
          linkedRef.current = true;
          setLink("on");
          showRemote(remote);
          return;
        }
        if (linkedRef.current) setLink("lost");
      });
    }, 1000);
    return () => {
      gone = true;
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [companion, showRemote]);

  useEffect(() => {
    if (linkedRef.current || state.phase !== "break" || state.endsAt == null) return;
    const rotation = applyRotation(rotationRef.current, state);
    rotationRef.current = rotation;
    try {
      localStorage.setItem("breaklock-rotation", JSON.stringify(rotation));
    } catch {
      /* private mode */
    }
    setBreakSet(snapshotSet(rotation.setId));
  }, [state.phase, state.endsAt]);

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

  function persist(next: PhaseState) {
    setState(next);
    if (linkedRef.current) sendSettings(next);
    else save(next, cueRef.current, restRef.current);
  }

  function saveAllowedHosts(drafts: string[]) {
    const invalid = drafts.some((value) => value.trim() !== "" && !normalizeHost(value));
    setInvalidHosts(invalid);
    setAllowDrafts(invalid ? drafts : null);
    if (!invalid) persist(setHosts(catchUp(state, Date.now()), drafts));
  }

  function step(kind: "work" | "break", delta: number) {
    if (state.phase === "break") return;
    if (kind === "work") setWorkDraft(null);
    else setBreakDraft(null);
    const current = kind === "work" ? state.workMinutes : state.breakMinutes;
    persist(setMinutes(catchUp(state, Date.now()), kind, current + delta));
    if (state.phase === "work") setDirty(true);
  }

  function commitDraft(kind: "work" | "break", raw: string) {
    if (kind === "work") setWorkDraft(null);
    else setBreakDraft(null);
    if (raw.trim() === "") return;
    persist(setMinutes(catchUp(state, Date.now()), kind, raw));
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
    setState((prev) => {
      const t = Date.now();
      const base = catchUp(prev, t);
      if (base.phase !== "off") return base;
      const next = enable(base, t);
      remember(next, "");
      return next;
    });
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
    setState((prev) => {
      const next = extendFocus(prev, Date.now(), endsAt);
      if (next !== prev) remember(next, cueRef.current);
      return next;
    });
  }

  function stop(takeBreak: boolean) {
    setAsking(false);
    if (linkedRef.current) {
      void sendToExtension({ type: "disable", takeBreak }).then((remote) => {
        if (remote) showRemote(remote);
      });
      return;
    }
    setState((prev) => {
      const t = Date.now();
      const base = catchUp(prev, t);
      if (base.phase !== "work") return base;
      const next = disable(base, t, takeBreak);
      const nextRest = next.phase === "break" ? pickRest(restRef.current) : "";
      restRef.current = nextRest;
      remember(next, next.phase === "work" ? cueRef.current : "");
      return next;
    });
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
    return <BreakScreen set={breakSet} endsAt={state.endsAt} breakMinutes={state.breakMinutes} now={now} />;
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
