export interface PresetValues {
  name: string;
  workMinutes: number;
  breakMinutes: number;
}

export interface Preset extends PresetValues {
  id: string;
}

export type Durations = Omit<PresetValues, "name">;
export type PresetChoice = { id: string; custom: Durations | null };
export type PresetOption = { id: string; name: string } & Partial<Durations>;
export const DEFAULT_PRESET: Preset;
export const CUSTOM_PRESET_ID: string;
export function durationValues(value: unknown): Durations | null;
export function presetOptions(state: Durations, presets: Preset[], saved: unknown): { id: string; custom: Durations | null; options: PresetOption[] };
export function presetSelection(state: Durations, presets: Preset[], saved: unknown, id: string): { durations: Durations; choice: PresetChoice } | null;
export function presetLabel(option: PresetOption): string;

export function presetValues(value: unknown): PresetValues | null;
export function readPresets(stored: unknown): Preset[];
