import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { demoAudioUrl } from "@/lib/demo-audio";
import { requestCompanionSettings, requestDemoSettings } from "@/lib/demo-settings";
import { mountSettings, settingsMarkup } from "../../extension/settings-view.js";
import uiCss from "../../extension/ui.css?inline";
import settingsCss from "../../extension/settings.css?inline";

export const Route = createFileRoute("/settings")({
  validateSearch: (values: Record<string, unknown>) => ({ app: values.app === "1" || values.app === 1 ? "1" : undefined }),
  head: () => ({ meta: [{ title: "Breaklock Settings" }, { name: "robots", content: "noindex, nofollow" }] }),
  component: Settings,
});

function Settings() {
  const { app } = Route.useSearch();
  const root = useRef<HTMLDivElement>(null);
  const mode = app ? "companion" : "demo";
  useEffect(() => {
    if (!root.current) return;
    return mountSettings(root.current, {
      request: app ? requestCompanionSettings : requestDemoSettings,
      audioUrl: demoAudioUrl,
      subscribe(refresh) {
        const update = (event: StorageEvent) => { if (event.key?.startsWith("breaklock")) refresh(); };
        window.addEventListener("storage", update);
        const poll = app ? window.setInterval(refresh, 1000) : undefined;
        return () => {
          window.removeEventListener("storage", update);
          if (poll !== undefined) window.clearInterval(poll);
        };
      },
    });
  }, [app]);
  return <><style>{uiCss + settingsCss}</style><div ref={root} dangerouslySetInnerHTML={{ __html: settingsMarkup(mode) }} /></>;
}
