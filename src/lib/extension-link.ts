import { EXTENSION_ID, type PhaseState } from "@/lib/breaklock";

export type ExtensionState = PhaseState & {
  restCue?: string;
  cue?: string;
  reviewMessage?: string | null;
  feedbackHidden?: boolean;
  rejected?: boolean;
  setupRequiredVersion?: string | null;
  error?: string;
  breakSet?: {
    id: number;
    slogan: string;
    subtitle: string;
    activities: { title: string; description: string; svg: string }[];
  } | null;
};

type Runtime = {
  sendMessage: (extensionId: string, message: unknown, callback: (response: unknown) => void) => void;
  lastError?: { message?: string };
};

function extensionIdForPage() {
  const configured = import.meta.env.VITE_BREAKLOCK_EXTENSION_ID?.trim();
  if (configured) return /^[a-p]{32}$/.test(configured) ? configured : null;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(globalThis.location?.hostname);
  return import.meta.env.DEV || local ? EXTENSION_ID : null;
}

export function sendToExtension(message: unknown): Promise<ExtensionState | null> {
  const runtime = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
  const extensionId = extensionIdForPage();
  if (!extensionId || !runtime?.sendMessage) return Promise.resolve(null);
  return new Promise((resolve) => {
    const deadline = setTimeout(() => resolve(null), 5_000);
    try {
      runtime.sendMessage(extensionId, message, (response) => {
        clearTimeout(deadline);
        const body = response as ExtensionState | undefined;
        if (runtime.lastError || !body || body.error) resolve(null);
        else resolve(body);
      });
    } catch {
      clearTimeout(deadline);
      resolve(null);
    }
  });
}
