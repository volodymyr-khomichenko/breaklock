export interface PresetValues {
  name: string;
  workMinutes: number;
  breakMinutes: number;
}

export interface Preset extends PresetValues {
  id: string;
}

export function presetValues(value: unknown): PresetValues | null;
export function readPresets(stored: unknown): Preset[];
