import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  catchUp,
  disable,
  enable,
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
import { verifiedPreview, verifiedPreviewDownload } from "@/lib/verified-preview";
import { applyRotation, progressPercent, snapshotSet, unlockLabel, type BreakRotation, type BreakSet } from "../../extension/break-sets.js";
import sessionCss from "../session.css?inline";

const CANONICAL_URL = "https://breaklock-two.vercel.app/";
const SEO_DESCRIPTION =
  "Free Pomodoro timer for Chrome with customizable focus sessions, mandatory breaks, and automatic website blocking. Build better deep work habits with Breaklock.";

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { app?: "1" } => ({
    app: search.app === "1" || search.app === 1 ? "1" : undefined,
  }),
  head: ({ match }) => {
    const appMode = match.search.app === "1";
    if (appMode) {
      return {
        meta: [
          { title: "Breaklock" },
          { name: "robots", content: "noindex, nofollow" },
        ],
        links: [{ rel: "canonical", href: CANONICAL_URL }],
      };
    }
    return {
      meta: [
        { name: "robots", content: "index, follow" },
        {
          "script:ld+json": {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: "Breaklock – Pomodoro & Deep Work Timer",
            applicationCategory: "BrowserApplication",
            operatingSystem: "Chrome",
            url: CANONICAL_URL,
            image: `${CANONICAL_URL}brand/product-preview.png`,
            description: SEO_DESCRIPTION,
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
          },
        },
      ],
      links: [{ rel: "canonical", href: CANONICAL_URL }],
    };
  },
  component: Home,
});

const STORAGE_KEY = "breaklock";
const CHROME_STORE_LISTED = false;
const PUBLIC_DOWNLOAD_VERSION = "1.3.16";

function save(state: PhaseState, cue: string, restCue = "") {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, cue, restCue }));
  } catch {
    /* private mode */
  }
}

function standaloneWindow() {
  return window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function Home() {
  const { app } = Route.useSearch();
  const [state, setState] = useState<PhaseState>(() => normalize(undefined));
  const [now, setNow] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [workDraft, setWorkDraft] = useState<string | null>(null);
  const [breakDraft, setBreakDraft] = useState<string | null>(null);
  const [allowDrafts, setAllowDrafts] = useState<string[] | null>(null);
  const [invalidHosts, setInvalidHosts] = useState(false);
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [breakSet, setBreakSet] = useState<BreakSet | null>(null);
  const [inWindow, setInWindow] = useState(false);
  const [setupRequiredVersion, setSetupRequiredVersion] = useState<string | null>(null);
  const [link, setLink] = useState<"unknown" | "on" | "off" | "lost">("unknown");
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const startInFlight = useRef(false);
  const startAttempt = useRef(0);
  const companion = app === "1" || inWindow;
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
        if (linkedRef.current || app === "1" || standaloneWindow()) {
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
      if (checking || startInFlight.current) return;
      checking = true;
      const startedBeforePoll = startAttempt.current;
      void sendToExtension({ type: "get" }).then((remote) => {
        checking = false;
        if (gone || startedBeforePoll !== startAttempt.current) return;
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
  }, [app, showRemote]);

  useEffect(() => {
    const media = window.matchMedia("(display-mode: standalone)");
    const syncWindow = () => {
      setInWindow(standaloneWindow());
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
      startAttempt.current += 1;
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

  if (companion) {
    return <div className="app-page">{session}</div>;
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-5 py-10">
      <header className="flex items-center gap-3">
        <img
        src="/brand/logo-mark.svg"
        alt="Breaklock logo"
        width={36}
        height={36}
        className="size-9"
      />
        <div>
          <p className="text-base font-bold leading-tight">Breaklock</p>
          <p className="text-xs text-muted">Pomodoro & Deep Work Timer</p>
        </div>
      </header>
      <p className="mt-8 text-sm font-semibold text-pine">Deep Work. Real Breaks.</p>
      <h1 className="mt-2 text-4xl font-semibold leading-tight tracking-tight">Pomodoro Timer for Deep Work</h1>
      <p className="mt-3 text-base text-ink">Protect your focus. Break with discipline.</p>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        Breaklock is a free Pomodoro and deep work timer that helps you stay focused, take real breaks, and
        build sustainable productivity habits. Customize your work and break intervals, block distracting
        websites during breaks, and return to work refreshed.
      </p>
      <div className="mt-6">
        <a
          href={verifiedPreviewDownload ?? "breaklock.zip"}
          download={verifiedPreview?.archive ?? "breaklock.zip"}
          className="flex h-12 items-center justify-center rounded bg-pine text-base font-bold text-paper"
        >
          {verifiedPreview ? "Download Test Build" : CHROME_STORE_LISTED ? "Add to Chrome" : "Download the extension"}
        </a>
      </div>
      <p className="mt-2 text-center text-xs leading-relaxed text-muted">
        {verifiedPreview
          ? `Test extension version ${verifiedPreview.version}.`
          : `Open App is inside the extension, after you install it. Version ${PUBLIC_DOWNLOAD_VERSION}.`}
      </p>
      <div className="mt-8">{session}</div>
      <img
        src="/brand/product-preview.png"
        alt="Breaklock Pomodoro timer: the popup, the app window, and the break screen"
        width={960}
        height={600}
        className="mt-8 w-full rounded-xl border border-line"
        decoding="async"
        loading="lazy"
      />
      <section className="mt-10">
        <h2 className="text-base font-semibold">Install</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Try the rhythm here. The extension on your computer is what blocks the tabs.
        </p>
        <a
          href={verifiedPreviewDownload ?? "breaklock.zip"}
          download={verifiedPreview?.archive ?? "breaklock.zip"}
          className="mt-4 inline-flex text-sm font-semibold text-pine"
        >
          {verifiedPreview ? "Download Test Build" : "Download the extension"}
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
      <SeoGuide />
      <footer className="mt-10 flex gap-4 text-sm text-muted">
        <Link to="/privacy" className="underline decoration-line underline-offset-4">
          Privacy policy
        </Link>
        <Link to="/support" className="underline decoration-line underline-offset-4">
          Support
        </Link>
      </footer>
    </main>
  );
}

function SeoGuide() {
  return (
    <div className="mt-10 space-y-8">
      <section>
        <h2 className="text-base font-semibold">What is Breaklock?</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Breaklock is a free Pomodoro timer and Chrome focus timer for deep work. You run a focus session,
          then take a mandatory break before the next one. The default rhythm is 30 minutes of work and 15
          minutes of rest. It is a Pomodoro-inspired productivity timer, not a fixed 25-and-5 clock.
        </p>
      </section>
      <section>
        <h2 className="text-base font-semibold">How the Pomodoro Timer works</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Start a session from the popup or from this page. The timer counts down the focus block. When it
          ends, Breaklock starts the break. With the Pomodoro Chrome extension installed, distracting tabs
          stay closed until the break finishes. The same break screen stays up for the whole rest. When the
          time is up, the next work block is ready.
        </p>
      </section>
      <section>
        <h2 className="text-base font-semibold">Why mandatory breaks matter</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          A focus timer only helps if the pause is real. Breaks you can skip turn into more sitting. Breaklock
          makes the rest part of the session: while a break is running, the extension cannot be switched off.
          That is what makes it a work and break timer, not only a countdown.
        </p>
      </section>
      <section>
        <h2 className="text-base font-semibold">Customizable work and break intervals</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Defaults are 30 minutes of focus and 15 minutes of recovery. Change either length while the timer is
          idle. The new length starts with the next block. Use a classic Pomodoro technique of 25 and 5, a
          longer deep work block, or a study timer that fits the task. It is a custom Pomodoro timer.
        </p>
      </section>
      <section>
        <h2 className="text-base font-semibold">Automatic website blocking during breaks</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          The website blocker runs during the break, not during focus. The Chrome extension closes distracting
          tabs and keeps the break screen in front of them, which is the break reminder. You can allow up to
          five sites, such as music or a calendar, and those stay open. Without the extension, this page is
          still a focus and break timer, and it says clearly that website blocking is not active.
        </p>
      </section>
      <section>
        <h2 className="text-base font-semibold">Breaklock vs. traditional Pomodoro timers</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          A traditional Pomodoro timer usually counts 25 minutes, then a 5-minute pause you can ignore.
          Breaklock keeps the same idea — focused work, then recovery — and changes two things. The default
          rest is longer, and both intervals are yours to set. The break also blocks websites, so the pause
          happens even when a tab is more interesting than the rest.
        </p>
      </section>
      <section>
        <h2 className="text-base font-semibold">Frequently Asked Questions</h2>
        <div className="mt-3 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Is Breaklock a free Pomodoro timer?</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Yes. The timer on this site and the Chrome extension are free.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">What are the default intervals?</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">30 minutes of work and 15 minutes of rest.</p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Can I use 25 minutes and 5 minutes?</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Yes. Set the work and break minutes before you start. A running block keeps its current length.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">When does the website blocker turn on?</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Only during a break, and only when the extension is installed and connected. Focus time stays
              open.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Can some sites stay open on a break?</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Yes. Add up to five allowed websites. They stay available until the break ends.
            </p>
          </div>
          <div>
            <h3 className="text-sm font-semibold">Can I stop in the middle of a break?</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              No. You can end a focus session early and choose to start the break or just stop. A break that
              has already started runs until the end.
            </p>
          </div>
        </div>
      </section>
    </div>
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
