import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  catchUp,
  disable,
  enable,
  formatRemaining,
  hostAllowed,
  MAX_HOSTS,
  normalize,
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

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { app?: "1" } => ({
    app: search.app === "1" || search.app === 1 ? "1" : undefined,
  }),
  component: Home,
});

const STORAGE_KEY = "breaklock";
const CHROME_STORE_LISTED = false;
const EXTENSION_VERSION = "1.3.10";

function save(state: PhaseState, cue: string, restCue = "") {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, cue, restCue }));
  } catch {
    /* private mode */
  }
}

function Home() {
  const { app } = Route.useSearch();
  const [state, setState] = useState<PhaseState>(() => normalize(undefined));
  const [now, setNow] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [workDraft, setWorkDraft] = useState<string | null>(null);
  const [breakDraft, setBreakDraft] = useState<string | null>(null);
  const [allowDrafts, setAllowDrafts] = useState<string[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [breakSet, setBreakSet] = useState<BreakSet | null>(null);
  const [inWindow, setInWindow] = useState(false);
  const [link, setLink] = useState<"unknown" | "on" | "off">("unknown");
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
    void sendToExtension({ type: "get" }).then((remote) => {
      if (gone) return;
      if (remote) {
        linkedRef.current = true;
        setLink("on");
        showRemote(remote);
      } else {
        setLink("off");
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
      void sendToExtension({ type: "get" }).then((remote) => {
        if (remote) {
          linkedRef.current = true;
          setLink("on");
          showRemote(remote);
          return;
        }
        if (linkedRef.current) {
          linkedRef.current = false;
          setLink("off");
        }
      });
    }, 1000);
    return () => {
      gone = true;
      window.clearInterval(tick);
      window.clearInterval(poll);
    };
  }, [showRemote]);

  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const syncWindow = () => {
      setInWindow(media.matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true);
    };
    syncWindow();
    media.addEventListener("change", syncWindow);
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    return () => {
      media.removeEventListener("change", syncWindow);
    };
  }, []);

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
    if (linkedRef.current) {
      void sendToExtension({ type: "enable" }).then((remote) => {
        if (remote) showRemote(remote);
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
      : progressPercent(locked ? state.breakMinutes : state.workMinutes, state.endsAt, now);

  if (locked && !allowed && state.endsAt != null && now > 0) {
    return <BreakScreen set={breakSet} endsAt={state.endsAt} breakMinutes={state.breakMinutes} now={now} />;
  }

  const clean = app === "1" || inWindow;
  const session = (
    <>
      <style>{sessionCss}</style>
      <div className={clean ? "session-root app" : "session-root"}>
        <header className="brand">
          <img src="/brand/logo-mark.svg" alt="" />
          Breaklock
          <div>
            <small>Deep Work & Focus Timer</small>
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
          </p>
          {slogan ? <h2 className="slogan">{slogan}</h2> : null}
          <p className="hint">{hint}</p>
          {asking && state.phase === "work" ? (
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
              disabled={locked}
              className={state.phase === "off" ? "action primary" : "action secondary"}
            >
              {state.phase === "off" ? "Start session" : locked ? "Locked" : "Stop session"}
            </button>
          )}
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
                  onBlur={(event) => {
                    const root = event.currentTarget.closest("[data-hosts]");
                    const next = event.relatedTarget;
                    if (root && next instanceof Node && root.contains(next)) return;
                    const current = root
                      ? [...root.querySelectorAll("input")].map((input) => input.value)
                      : hosts;
                    setAllowDrafts(null);
                    persist(setHosts(catchUp(state, Date.now()), current));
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
                      setAllowDrafts(null);
                      persist(setHosts(catchUp(state, Date.now()), current.length ? current : [""]));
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
          </div>
        </details>
        <section className="panel next" hidden={state.phase !== "work"}>
          <p className="label">Next recovery block</p>
          <strong>{state.breakMinutes}-minute break</strong>
        </section>
        {link === "unknown" ? null : (
          <p className={link === "on" ? "connection" : "connection off"}>
            {link === "on" ? "Extension connected" : "Extension not connected. Website blocking is not active."}
          </p>
        )}
        <footer className="footer">DEEP WORK. REAL BREAKS.</footer>
      </div>
    </>
  );

  if (clean) {
    return <div className="app-page">{session}</div>;
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-5 py-10">
      <header className="flex items-center gap-3">
        <img src="/brand/logo-mark.svg" alt="" width={36} height={36} className="size-9" />
        <div>
          <p className="text-base font-bold leading-tight">Breaklock</p>
          <p className="text-xs text-muted">Deep Work & Focus Timer</p>
        </div>
      </header>
      <h1 className="mt-8 text-4xl font-semibold leading-tight tracking-tight">Deep Work. Real Breaks.</h1>
      <p className="mt-3 text-base text-ink">Protect your focus. Break with discipline.</p>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        A professional focus timer for deep work, with mandatory breaks and website blocking during rest.
      </p>
      <div className="mt-6">
        <a
          href="breaklock.zip"
          download="breaklock.zip"
          className="flex h-12 items-center justify-center rounded bg-pine text-base font-bold text-paper"
        >
          {CHROME_STORE_LISTED ? "Add to Chrome" : "Download the extension"}
        </a>
      </div>
      <p className="mt-2 text-center text-xs leading-relaxed text-muted">
        Open App is inside the extension, after you install it. Version {EXTENSION_VERSION}.
      </p>
      <div className="mt-8">{session}</div>
      <img
        src="/brand/product-preview.png"
        alt="Breaklock popup, the app window, and the break screen"
        width={960}
        height={600}
        className="mt-8 w-full rounded-xl border border-line"
      />
      <section className="mt-10">
        <h2 className="text-base font-semibold">Install</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Try the rhythm here. The extension on your computer is what blocks the tabs.
        </p>
        <a
          href="breaklock.zip"
          download="breaklock.zip"
          className="mt-4 inline-flex text-sm font-semibold text-pine"
        >
          Download the extension
        </a>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted">
          <li>Unzip the file.</li>
          <li>
            In the Chrome address bar open <code className="text-ink">chrome://extensions</code>
          </li>
          <li>Turn on Developer mode.</li>
          <li>Choose Load unpacked and select the breaklock folder.</li>
        </ol>
        <button
          type="button"
          className="mt-4 text-sm text-pine underline decoration-line underline-offset-4"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText("chrome://extensions");
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
        >
          {copied ? "Address copied" : "Copy chrome://extensions"}
        </button>
        <p className="mt-4 text-sm leading-relaxed text-muted">
          You cannot turn it off during a break. Chrome does not let extensions block the
          extensions page. In a private window, allow the extension separately.
        </p>
      </section>
      <footer className="mt-10 text-sm text-muted">
        <a
          href="https://khomichenko.com/privacy-policy/"
          className="underline decoration-line underline-offset-4"
        >
          Privacy policy
        </a>
      </footer>
    </main>
  );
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
