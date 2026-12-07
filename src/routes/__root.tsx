import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { VerifiedPreviewBanner } from "@/components/verified-preview-banner";
import { verifiedPreview } from "@/lib/verified-preview";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Breaklock – Free Pomodoro & Deep Work Timer" },
      {
        name: "description",
        content:
          "Free Pomodoro timer for Chrome with customizable focus sessions, mandatory breaks, and automatic website blocking. Build better deep work habits with Breaklock.",
      },
      { name: "theme-color", content: "#ffffff" },
      ...(verifiedPreview ? [{ name: "robots", content: "noindex, nofollow, noarchive" }] : []),
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
    ],
  }),
  component: () => (
    <html lang="en" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <VerifiedPreviewBanner />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  ),
});
