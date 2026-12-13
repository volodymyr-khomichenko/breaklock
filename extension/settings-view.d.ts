export type SettingsMessage = { type: string; [key: string]: unknown };
export function settingsMarkup(mode?: "extension" | "demo" | "companion"): string;
export function mountSettings(root: HTMLElement, options: {
  request: (message: SettingsMessage) => Promise<unknown>;
  audioUrl: (key: "one" | "three" | "chime" | "double-chime") => string;
  subscribe?: (sync: () => void) => () => void;
}): () => void;
