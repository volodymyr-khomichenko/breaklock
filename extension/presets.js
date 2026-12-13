import { LIMITS } from "./cycle.js";

const INITIAL_PRESETS = [
  { id: "quick", name: "Quick Focus", workMinutes: 30, breakMinutes: 10 },
  { id: "balanced", name: "Balanced Focus", workMinutes: 45, breakMinutes: 15 },
  { id: "deep", name: "Deep Work", workMinutes: 60, breakMinutes: 30 },
];

export const DEFAULT_PRESET = { id: "@default", name: "Default", workMinutes: 30, breakMinutes: 15 };
export const CUSTOM_PRESET_ID = "@custom";

export function durationValues(value) {
  const { workMinutes, breakMinutes } = value ?? {};
  const within = (number, [min, max]) => Number.isInteger(number) && number >= min && number <= max;
  return within(workMinutes, LIMITS.work) && within(breakMinutes, LIMITS.break) ? { workMinutes, breakMinutes } : null;
}

export function presetValues(value) {
  const name = typeof value?.name === "string" ? value.name.trim() : "";
  const durations = durationValues(value);
  return name && name.length <= 48 && durations ? { name, ...durations } : null;
}

export function readPresets(stored) {
  if (!Array.isArray(stored)) return INITIAL_PRESETS.map((preset) => ({ ...preset }));
  return stored.filter((preset) => typeof preset?.id === "string" && presetValues(preset));
}

function sameDuration(a, b) {
  return a?.workMinutes === b.workMinutes && a?.breakMinutes === b.breakMinutes;
}

export function presetOptions(state, presets, saved) {
  const named = [DEFAULT_PRESET, ...presets];
  const matching = named.filter((option) => sameDuration(option, state));
  const custom = durationValues(saved?.custom);
  const id = saved?.id === CUSTOM_PRESET_ID && custom && sameDuration(custom, state)
    ? CUSTOM_PRESET_ID
    : (matching.find((option) => option.id === saved?.id) ?? matching[0])?.id ?? CUSTOM_PRESET_ID;
  const durations = id === CUSTOM_PRESET_ID ? durationValues(state) : custom;
  return { id, custom: durations, options: [...named, { id: CUSTOM_PRESET_ID, name: "Custom duration", ...durations }] };
}

export function presetSelection(state, presets, saved, id) {
  const { options, custom } = presetOptions(state, presets, saved);
  const durations = durationValues(options.find((option) => option.id === id));
  return durations ? { durations, choice: { id, custom } } : null;
}

export function presetLabel({ name, workMinutes, breakMinutes }) {
  return workMinutes === undefined ? name : `${name} — ${workMinutes} / ${breakMinutes} min`;
}
