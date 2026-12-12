import { LIMITS } from "./cycle.js";

const INITIAL_PRESETS = [
  { id: "quick", name: "Quick Focus", workMinutes: 30, breakMinutes: 10 },
  { id: "balanced", name: "Balanced Focus", workMinutes: 45, breakMinutes: 15 },
  { id: "deep", name: "Deep Work", workMinutes: 60, breakMinutes: 30 },
];

export function presetValues(value) {
  const name = typeof value?.name === "string" ? value.name.trim() : "";
  const { workMinutes, breakMinutes } = value ?? {};
  const within = (number, [min, max]) => Number.isInteger(number) && number >= min && number <= max;
  if (!name || name.length > 48 || !within(workMinutes, LIMITS.work) || !within(breakMinutes, LIMITS.break)) return null;
  return { name, workMinutes, breakMinutes };
}

export function readPresets(stored) {
  if (!Array.isArray(stored)) return INITIAL_PRESETS.map((preset) => ({ ...preset }));
  return stored.filter((preset) => typeof preset?.id === "string" && presetValues(preset));
}
