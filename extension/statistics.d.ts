import type { PhaseState } from "./cycle.js";

export interface DayStatistics {
  focusMs: number;
  breakMs: number;
  focusCount: number;
  breakCount: number;
}

export interface Statistics {
  days: Record<string, DayStatistics>;
  cursor: { phase: "work" | "break"; endsAt: number | null; at: number; zone: string } | null;
}

export const emptyDay: DayStatistics;
export function observeStatistics(
  data: Statistics | null,
  previous: PhaseState,
  next: PhaseState,
  now: number,
  options?: { continuous?: boolean; complete?: boolean; force?: boolean; zone?: string },
): Statistics | null;
export function dailyRows(data: Statistics | null, now: number, length: number): (DayStatistics & { time: number })[];
export function dailyInsight(yesterday: DayStatistics): string | null;
