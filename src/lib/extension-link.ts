import { EXTENSION_ID, type PhaseState } from "@/lib/breaklock";

export type ExtensionState = PhaseState & {
  restCue?: string;
  cue?: string;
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

export function sendToExtension(message: unknown): Promise<ExtensionState | null> {
  const runtime = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
  if (!runtime?.sendMessage) return Promise.resolve(null);
  return new Promise((resolve) => {
    const deadline = setTimeout(() => resolve(null), 5_000);
    try {
      runtime.sendMessage(EXTENSION_ID, message, (response) => {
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
