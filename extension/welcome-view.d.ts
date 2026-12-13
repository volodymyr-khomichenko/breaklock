import type { PhaseState } from "./cycle.js";

export type WelcomeStart = {
  durations?: { workMinutes: number; breakMinutes: number };
  version?: string | null;
};

export function welcomeMarkup(demo?: boolean): string;
export function mountWelcome(root: HTMLElement, options: {
  read(): Promise<PhaseState & { setupRequiredVersion?: string | null }>;
  start(selection: WelcomeStart): Promise<void>;
  later(): void;
}): () => void;
