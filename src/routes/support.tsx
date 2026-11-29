import { createFileRoute, Link } from "@tanstack/react-router";

const CANONICAL = "https://breaklock-two.vercel.app/support";

export const Route = createFileRoute("/support")({
  head: () => ({
    meta: [
      { title: "Support – Breaklock" },
      {
        name: "description",
        content:
          "How to install Breaklock, use Open App, allow a website, and remove the extension. Contact and reviewer notes.",
      },
      { name: "robots", content: "index, follow" },
    ],
    links: [{ rel: "canonical", href: CANONICAL }],
  }),
  component: SupportPage,
});

function SupportPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-5 py-10 text-sm leading-relaxed text-ink">
      <header className="flex items-center gap-3">
        <img src="/brand/logo-mark.svg" alt="" width={36} height={36} className="size-9" />
        <div>
          <p className="text-base font-bold leading-tight">Breaklock</p>
          <p className="text-xs text-muted">Support</p>
        </div>
      </header>
      <h1 className="mt-8 text-3xl font-semibold tracking-tight">Support</h1>
      <p className="mt-6 text-muted">
        Breaklock is a free Pomodoro timer. A focus session runs, then a mandatory break. The default is 30
        minutes of work and 15 minutes of rest. You can change either interval before the next session.
      </p>

      <h2 className="mt-8 text-base font-semibold">During a break</h2>
      <p className="mt-2 text-muted">
        Ordinary websites are covered until the break ends. Up to five hosts can stay open. The extension
        does not cover the Chrome Web Store, New Tab, Chrome Search, or chrome:// pages, so you can always
        open chrome://extensions and remove Breaklock.
      </p>
      <p className="mt-2 text-muted">
        The timer cannot be switched off in the middle of a break. That is the product. When the break ends,
        the next focus block starts. If you chose “Start break” while stopping a session, Breaklock turns
        off when that break ends.
      </p>

      <h2 className="mt-8 text-base font-semibold">Open App</h2>
      <p className="mt-2 text-muted">
        Open App, in the extension popup, opens this site in a 420 by 760 window. If that window is already
        open, Breaklock focuses it. The window follows the extension when both are installed in the same
        Chrome profile.
      </p>

      <h2 className="mt-8 text-base font-semibold">Remove Breaklock</h2>
      <ol className="mt-2 list-decimal space-y-2 pl-5 text-muted">
        <li>Open chrome://extensions</li>
        <li>Find Breaklock</li>
        <li>Choose Remove</li>
      </ol>

      <h2 className="mt-8 text-base font-semibold">Contact</h2>
      <p className="mt-2 text-muted">
        Report a problem on the public issue list:{" "}
        <a
          className="text-pine underline"
          href="https://github.com/volodymyr-khomichenko/breaklock/issues"
        >
          github.com/volodymyr-khomichenko/breaklock/issues
        </a>
        . The privacy policy is on this site.
      </p>
      <footer className="mt-10 flex gap-4 text-muted">
        <Link to="/" className="underline">
          Home
        </Link>
        <Link to="/privacy" className="underline">
          Privacy policy
        </Link>
      </footer>
    </main>
  );
}
