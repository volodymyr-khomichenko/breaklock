import { createFileRoute } from "@tanstack/react-router";
import { Minus, Plus } from "lucide-react";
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

export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { app?: "1" } => ({
    app: search.app === "1" || search.app === 1 ? "1" : undefined,
  }),
  component: Home,
});

const STORAGE_KEY = "breaklock";
const CHROME_STORE_LISTED = false;
const EXTENSION_VERSION = "1.3.6";

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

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
  const [restLine, setRestLine] = useState("");
  const [installEvent, setInstallEvent] = useState<InstallPrompt | null>(null);
  const [inWindow, setInWindow] = useState(false);
  const [windowHint, setWindowHint] = useState("");
  const cueRef = useRef("");
  const restRef = useRef("");
  const linkedRef = useRef(false);

  const showRemote = useCallback((remote: ExtensionState) => {
    const next = catchUp(normalize(remote), Date.now());
    const storedRest = typeof remote.restCue === "string" ? remote.restCue : "";
    restRef.current = next.phase === "break" ? (parseRest(storedRest) ? storedRest : pickRest("")) : "";
    setRestLine(restRef.current);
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
        showRemote(remote);
      } else {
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
            setRestLine(nextRest);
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
        setRestLine(nextRest);
        save(next, "", nextRest);
        return next;
      });
    }, 250);
    const poll = window.setInterval(() => {
      if (!linkedRef.current) return;
      void sendToExtension({ type: "get" }).then((remote) => {
        if (remote) showRemote(remote);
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
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPrompt);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setInWindow(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    return () => {
      media.removeEventListener("change", syncWindow);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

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

  async function useWindow() {
    setWindowHint("");
    if (installEvent) {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      setInstallEvent(null);
      if (choice.outcome === "accepted") setInWindow(true);
      return;
    }
    const opened = window.open(
      `${window.location.origin}/?app=1`,
      "breaklock-window",
      "popup=yes,width=440,height=820",
    );
    if (!opened) {
      setWindowHint("Allow pop-ups, or install the page from the browser menu.");
    }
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
      setRestLine(nextRest);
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
  const breakLine = state.allowHosts.length
    ? `Protect your focus. Break with discipline. Except ${state.allowHosts.join(", ")}.`
    : "Protect your focus. Break with discipline.";
  const hint = locked
    ? breakLine
    : state.phase === "work"
      ? dirty
        ? "The new time starts with the next block."
        : "Stop asks whether to take the break."
      : `${state.workMinutes} min of work, then ${state.breakMinutes} min with tabs closed.`;

  if (locked && !allowed) {
    const message = parseRest(restLine);
    const themes: Record<string, string> = {
      shore: "linear-gradient(180deg, #c5e4dc 0%, #f7f3ea 46%, #f6d7b8 100%)",
      sage: "linear-gradient(180deg, #d7eadc 0%, #f7f3ea 46%, #e4f0df 100%)",
      dune: "linear-gradient(180deg, #f6e6cf 0%, #f7f3ea 46%, #f6c9a2 100%)",
      dusk: "linear-gradient(180deg, #ddd8f0 0%, #f7f3ea 46%, #f6e3ea 100%)",
      lagoon: "linear-gradient(180deg, #c9ebe6 0%, #f7f3ea 46%, #d7f0e4 100%)",
      dawn: "linear-gradient(180deg, #fde7cf 0%, #f7f3ea 46%, #f8d0b0 100%)",
    };
    return (
      <main
        className="flex min-h-dvh flex-col items-center justify-center overflow-hidden px-6 text-center text-[#16324a]"
        style={{ background: themes[message?.theme || "shore"] }}
      >
        <p className="text-xs font-bold tracking-[0.16em] text-[#3e5668] uppercase">Break</p>
        <p className="font-time mt-2 text-6xl leading-none font-bold tabular-nums sm:text-8xl" aria-live="polite">
          {time}
        </p>
        {message ? (
          <div className="mt-6 w-full max-w-lg rounded-2xl bg-white/80 px-5 py-4">
            <p className="text-2xl leading-snug font-bold">{message.headline}</p>
            <p className="mt-2 text-base leading-relaxed text-[#3e5668]">{message.description}</p>
          </div>
        ) : null}
        <p className="mt-4 max-w-md text-sm leading-relaxed text-[#3e5668]">
          Protect your focus. Break with discipline.
        </p>
        {state.allowHosts.length ? (
          <p className="mt-2 max-w-md text-sm leading-relaxed text-[#3e5668]">
            Except {state.allowHosts.join(", ")}.
          </p>
        ) : null}
      </main>
    );
  }

  const clean = app === "1" || inWindow;
  const timer = (
      <section className={`${clean ? "" : "mt-8 "}rounded-xl border border-line bg-paper p-5`}>
      <p className="text-center text-xs font-bold tracking-[0.14em] text-pine uppercase">
        {locked ? "Break" : state.phase === "work" ? "Work session" : "Ready"}
      </p>
      <p className="font-time mt-3 text-center text-6xl leading-none font-bold tabular-nums" aria-live="polite">
        {time}
      </p>
      {asking && state.phase === "work" ? (
        <div className="mt-6 flex flex-col gap-2">
          <p className="text-base">Start a break?</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => stop(true)}
              className="flex h-12 flex-1 items-center justify-center rounded bg-pine text-base font-bold text-paper"
            >
              Start break
            </button>
            <button
              type="button"
              onClick={() => stop(false)}
              className="flex h-12 flex-1 items-center justify-center rounded border border-line bg-paper text-base font-bold"
            >
              Just stop
            </button>
          </div>
        </div>
      ) : (
      <button
        type="button"
        onClick={toggle}
        disabled={locked}
        className={
          state.phase === "work"
            ? "mt-5 flex h-11 w-full items-center justify-center rounded border border-line bg-paper text-base font-bold disabled:opacity-50"
            : "mt-5 flex h-11 w-full items-center justify-center rounded bg-pine text-base font-bold text-paper disabled:opacity-50"
        }
      >
        {state.phase === "off" ? "Start session" : locked ? "Locked" : "Stop"}
      </button>
      )}

      <div className="mt-5 flex flex-col gap-1">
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
          label="Break"
          value={breakDraft ?? String(state.breakMinutes)}
          min={1}
          max={120}
          decLabel="Decrease break time"
          incLabel="Increase break time"
          onDraft={setBreakDraft}
          onCommit={(raw) => commitDraft("break", raw)}
          onStep={(delta) => step("break", delta)}
          disabled={locked}
        />
        <div data-hosts className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
          <span id="allow-label" className="text-xs text-muted">
            Allowed websites
          </span>
          {hosts.map((value, index) => (
            <div key={index} className="flex gap-2">
              <input
                aria-labelledby="allow-label"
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
                className="h-10 min-w-0 flex-1 border-b border-line bg-transparent px-0 text-base disabled:opacity-50"
              />
              {hosts.length > 1 ? (
                <button
                  type="button"
                  aria-label="Remove site"
                  disabled={locked}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={(event) => {
                    const root = event.currentTarget.closest("[data-hosts]");
                    const current = root
                      ? [...root.querySelectorAll("input")].map((input) => input.value)
                      : hosts;
                    current.splice(index, 1);
                    setAllowDrafts(null);
                    persist(setHosts(catchUp(state, Date.now()), current));
                  }}
                  className="grid size-11 shrink-0 place-items-center rounded-md border border-line bg-paper disabled:opacity-50"
                >
                  <Minus className="size-4" />
                </button>
              ) : null}
            </div>
          ))}
          {hosts.length < MAX_HOSTS ? (
            <button
              type="button"
              aria-label="Add a site"
              disabled={locked}
              onMouseDown={(event) => event.preventDefault()}
              onClick={(event) => {
                const root = event.currentTarget.closest("[data-hosts]");
                const current = root
                  ? [...root.querySelectorAll("input")].map((input) => input.value)
                  : hosts;
                setAllowDrafts([...current, ""]);
              }}
              className="flex h-10 items-center justify-center text-sm font-semibold text-pine disabled:opacity-50"
            >
              + Add website
            </button>
          ) : null}
        </div>
      </div>
      <p className="mt-4 text-center text-sm leading-relaxed text-muted">{hint}</p>
      {clean ? (
        <p className="mt-3 text-center text-xs leading-relaxed text-muted">
          {linkedRef.current
            ? "Same session as the extension."
            : "Install the extension in this Chrome to share the session and block tabs."}
        </p>
      ) : null}
      </section>
  );

  if (clean) {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-5 py-8">
        {timer}
      </main>
    );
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
      <div className="mt-6 flex flex-col gap-2">
        <button
          type="button"
          onClick={() => void useWindow()}
          className="flex h-12 items-center justify-center rounded bg-pine text-base font-bold text-paper"
        >
          Use in a window
        </button>
        <a
          href="breaklock.zip"
          download="breaklock.zip"
          className="flex h-12 items-center justify-center rounded border border-line bg-paper text-base font-bold"
        >
          {CHROME_STORE_LISTED ? "Add to Chrome" : "Download the extension"}
        </a>
      </div>
      <p className="mt-2 text-center text-xs leading-relaxed text-muted">
        The window is only the timer. It follows the extension session. Version {EXTENSION_VERSION}.
      </p>
      {windowHint ? <p className="mt-1 text-center text-xs text-muted">{windowHint}</p> : null}
      {timer}
      <img
        src="/brand/product-preview.png"
        alt="Breaklock popup and the blue break screen"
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
  const id = label === "Work" ? "work-label" : "break-label";
  return (
    <div className="flex items-center justify-between gap-3">
      <span id={id} className="text-sm text-muted">
        {label}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={decLabel}
          onClick={() => onStep(-1)}
          disabled={disabled}
          className="grid size-8 place-items-center rounded border border-line bg-mist text-ink disabled:opacity-50"
        >
          <Minus className="size-3.5" />
        </button>
        <input
          aria-labelledby={id}
          inputMode="numeric"
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          onChange={(event) => onDraft(event.target.value)}
          onBlur={(event) => onCommit(event.target.value)}
          className="w-10 bg-transparent text-center text-sm font-semibold tabular-nums disabled:opacity-50"
        />
        <span className="text-sm font-semibold">min</span>
        <button
          type="button"
          aria-label={incLabel}
          onClick={() => onStep(1)}
          disabled={disabled}
          className="grid size-8 place-items-center rounded border border-line bg-mist text-ink disabled:opacity-50"
        >
          <Plus className="size-3.5" />
        </button>
      </div>
    </div>
  );
}
