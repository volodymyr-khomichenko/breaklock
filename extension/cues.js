export const CUES = [
  "One task until this block ends.",
  "Start with the work you keep delaying.",
  "This block. Nothing else.",
  "Close the extra tabs.",
  "Depth over busyness.",
  "Begin. The first step is the work.",
  "Stay with the task in front of you.",
  "Focus first. The rest can wait.",
  "Protect this block.",
  "Work now. The break is already scheduled.",
];

/** @param {string} [previous] @param {number} [roll] */
export function pickCue(previous = "", roll = Math.random()) {
  const start = Math.floor(roll * CUES.length) % CUES.length;
  if (CUES[start] !== previous) return CUES[start];
  return CUES[(start + 1) % CUES.length];
}
