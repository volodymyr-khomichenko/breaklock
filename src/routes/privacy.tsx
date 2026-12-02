import { createFileRoute, Link } from "@tanstack/react-router";

const CANONICAL = "https://breaklock-two.vercel.app/privacy";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy policy – Breaklock" },
      {
        name: "description",
        content:
          "Breaklock stores your timer on your device. It does not sell data, require an account, or send your browsing history to a server.",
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
      <p className="mt-2 text-muted">Last updated 2 December 2026.</p>
      <p className="mt-6">
        Breaklock is a Pomodoro and deep work timer for Chrome, published by Volodymyr Khomichenko. This
        policy describes the extension and the website at{" "}
        <a className="text-pine underline" href="https://breaklock-two.vercel.app/">
          breaklock-two.vercel.app
        </a>
        . It matches how the product works.
      </p>

      <h2 className="mt-8 text-base font-semibold">The extension stays on your device</h2>
      <p className="mt-2 text-muted">
        The extension does not require an account. It does not sell personal data. It does not send your
        timer, your allowed websites, or your browsing history to a Breaklock server.
      </p>
      <p className="mt-2 text-muted">
        It keeps the session in Chrome’s local storage on that browser: whether the timer is running, the
        work and break lengths, the current phase, when the current block ends, whether the session should
        stop after this break, up to five allowed website hosts, and the break message chosen for this
        break. Deleting the extension removes that storage.
      </p>
      <p className="mt-2 text-muted">
        During a break, the extension reads a tab’s address only to decide whether that ordinary http or
        https page should be covered. It does not keep a history of the pages you visit. It does not
        redirect or cover the Chrome Web Store, New Tab, Chrome Search, chrome:// pages, or the extensions
        management page. You can remove Breaklock from chrome://extensions at any time.
      </p>
      <p className="mt-2 text-muted">
        A phase change can show a Chrome notification on the device. That text is not sent anywhere. Open
        App opens this website in a window. The message between this website and the extension stays in
        the browser. It is not sent to a server.
      </p>
      <p className="mt-2 text-muted">
        While Breaklock is installed, the Breaklock websites can read the timer, including the allowed
        website hosts. Those websites are https://breaklock-two.vercel.app and
        https://breaklock-volodymyrkhomichenko.vercel.app. No other origin can send commands. The page can
        start a session, and it can stop one when a break is not running. It can change the work length,
        the break length, and the allowed hosts only outside a break. A break cannot be skipped from the
        website. The extension checks the page’s origin and rejects a command that is not one of those
        timer actions. The message stays in the browser.
      </p>

      <h2 className="mt-8 text-base font-semibold">The website</h2>
      <p className="mt-2 text-muted">
        The timer on the website stores the same kind of session in localStorage on that browser when the
        extension is not connected. There is no Breaklock account and the product does not ask you to sign
        in. Breaklock does not add Google Analytics, an advertising pixel, or its own analytics product.
      </p>
      <p className="mt-2 text-muted">
        The published pages load https://grok.com/grok-app-builder/extensions.js. That script is the host’s
        “Created with Grok” control, not part of the timer. If the page has a project id, the script asks
        https://app-builder-deployer.grok.com whether that project can be remixed. The request does not
        include cookies and does not include the timer, the allowed websites, or anything stored by
        Breaklock. When the project can be remixed, the script shows a link to grok.com. The file is loaded
        from grok.com, so its contents can change without a Breaklock release. Removing it would remove
        that host control, so it stays.
      </p>
      <p className="mt-2 text-muted">
        The site is hosted on Vercel. The host receives ordinary connection logs, such as IP address, user
        agent, and the page requested, in order to deliver the site. Breaklock does not use those logs to
        build a profile.
      </p>

      <h2 className="mt-8 text-base font-semibold">Permissions</h2>
      <p className="mt-2 text-muted">
        The extension requests storage, alarms, tabs, scripting, notifications, and access to http and https
        pages. Those are used only to run the timer, remind you when a block changes, and cover distracting
        websites during a break. The reasons are listed for reviewers on the{" "}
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
