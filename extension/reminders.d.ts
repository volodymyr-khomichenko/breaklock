import type { PhaseState } from "./cycle.js";

export type ReminderMode = "off" | "voice" | "sound";
export function reminderMode(value?: unknown): ReminderMode;
export function reminderDeadline(state: PhaseState, minutes: number): number | null;
