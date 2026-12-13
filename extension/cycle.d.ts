export type Phase = "off" | "work" | "break";

export interface PhaseState {
  enabled: boolean;
  workMinutes: number;
  breakMinutes: number;
  phase: Phase;
  endsAt: number | null;
  focusExtended: boolean;
  stopAfterBreak: boolean;
  allowHosts: string[];
}

export const LIMITS: {
  work: readonly [number, number];
  break: readonly [number, number];
};

export const MAX_HOSTS: number;
export const FOCUS_EXTENSION_MINUTES: 5;

export function clampMinutes(kind: "work" | "break", value: unknown): number;
export function normalizeHost(value: unknown): string;
export function normalizeHosts(value: unknown, legacy?: unknown): string[];
export function hostAllowed(pageHost: string, allowHosts: string[] | string): boolean;
export function normalize(raw: unknown): PhaseState;
export function catchUp(state: PhaseState, now: number): PhaseState;
export function enable(state: PhaseState, now: number): PhaseState;
export function extendFocus(state: PhaseState, now: number, expectedDeadline: number): PhaseState;
export function disable(state: PhaseState, now?: number, takeBreak?: boolean): PhaseState;
export function setMinutes(
  state: PhaseState,
  kind: "work" | "break",
  value: unknown,
): PhaseState;
export function setHosts(state: PhaseState, values: unknown): PhaseState;
export function formatRemaining(ms: number): string;
