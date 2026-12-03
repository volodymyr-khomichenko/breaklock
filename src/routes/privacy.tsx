import { createFileRoute, Link } from "@tanstack/react-router";

const CANONICAL = "https://breaklock-two.vercel.app/privacy";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy policy – Breaklock" },
      {
        name: "description",
        content:
          "How Breaklock handles timer data, tab addresses, browser storage, and the services that deliver its website.",
      },
      { name: "robots", content: "index, follow" },
    ],
    links: [{ rel: "canonical", href: CANONICAL }],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-5 py-10 text-sm leading-relaxed text-ink">
      <header className="flex items-center gap-3">
        <img src="/brand/logo-mark.svg" alt="" width={36} height={36} className="size-9" />
        <div>
          <p className="text-base font-bold leading-tight">Breaklock</p>
          <p className="text-xs text-muted">Privacy policy</p>
        </div>
      </header>
      <h1 className="mt-8 text-3xl font-semibold tracking-tight">Privacy policy</h1>
      <p className="mt-2 text-muted">Last updated 3 December 2026.</p>
      <p className="mt-6">
        Breaklock is a Pomodoro and deep work timer for Chrome, published by Volodymyr Khomichenko. This
        policy covers the extension and its companion websites, including{" "}
        <a className="text-pine underline" href="https://breaklock-two.vercel.app/">
          breaklock-two.vercel.app
        </a>
        .
      </p>

      <h2 className="mt-8 text-base font-semibold">The extension stays on your device</h2>
      <p className="mt-2 text-muted">
        The extension works without a Breaklock account. Breaklock's own timer and enforcement code
        keeps session data in Chrome's local extension storage on your device. It stores the timer
        phase and deadline, work and break lengths, whether the timer should stop after a break, up to
        five allowed website hosts, the break content rotation, and the extension version for which you
        acknowledged the save-and-reload notice.
        Removing the extension removes its local storage.
      </p>
      <p className="mt-2 text-muted">
        Breaklock reads current and pending tab addresses to decide which pages and frames the break
        should cover. It can check eligibility during focus and when a tab changes, so a frame can
        prepare for the next break. It also checks tab addresses to find an existing Open App window.
        These checks stay in the extension and do not create a browsing-history log or read form values.
      </p>
      <p className="mt-2 text-muted">
        Notifications and the timer badge are generated in Chrome. Open App loads the companion website.
        The extension checks the sender's origin and accepts website messages only from
        breaklock-two.vercel.app and breaklock-volodymyrkhomichenko.vercel.app over HTTPS.
        The companion can read session status and the allowlist, acknowledge setup, and send supported
        timer and settings commands. This exchange uses Chrome messaging in the browser.
      </p>

      <h2 className="mt-8 text-base font-semibold">The website</h2>
      <p className="mt-2 text-muted">
        The standalone demo on the landing page stores its session settings and break rotation in
        browser local storage. Clearing site data removes that copy. The connected companion uses
        the extension's state. Breaklock's own timer code does not send timer or allowlist values
        to a backend and does not include an analytics or advertising integration.
      </p>
      <p className="mt-2 text-muted">
        Vercel serves the website and receives ordinary request information such as your IP address,
        browser details, and the requested URL. The site can also load the Created with Grok script from
        grok.com. Loading it makes a separate request to Grok. Where a Grok project identifier is
        configured, the script may use that identifier to check whether remixing is available.
      </p>
      <p className="mt-2 text-muted">
        The Grok script is maintained separately and can change between Breaklock releases. It runs
        in the website's browser context, where scripts can access that origin's page and browser
        storage and can use the extension messaging available to that origin. This is distinct from
        the extension's local storage on your device.
      </p>

      <h2 className="mt-8 text-base font-semibold">Permissions</h2>
      <p className="mt-2 text-muted">
        The extension requests storage, alarms, tabs, scripting, notifications, and access to HTTP and
        HTTPS pages. It uses these permissions for the timer, reminders, break enforcement, and finding
        the Open App window. The reasons are listed for reviewers on the{" "}
        <Link to="/support" className="text-pine underline">
          support page
        </Link>
        .
      </p>

      <h2 className="mt-8 text-base font-semibold">Contact</h2>
      <p className="mt-2 text-muted">
        Questions about this policy can be sent through the public repository issues list linked from the
        support page.
      </p>
      <footer className="mt-10 flex gap-4 text-muted">
        <Link to="/" className="underline">
          Home
        </Link>
        <Link to="/support" className="underline">
          Support
        </Link>
      </footer>
    </main>
  );
}
