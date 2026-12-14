export const REMINDER_CUES = [
  { minutes: 3, speech: "Your break starts in three minutes. Start wrapping up your work.", sound: "Single chime" },
  { minutes: 1, speech: "One minute until your break. Finish what you’re doing and get ready to rest.", sound: "Double chime" },
];

export const REMINDER_VOICES = [
  { id: "eryn", label: "Eryn — Professional & Friendly" },
  { id: "benjamin", label: "Benjamin — Calm & Confident" },
  { id: "serena", label: "Serena — Soft & Relaxing" },
];

export function isReminderVoice(value) {
  return REMINDER_VOICES.some(({ id }) => id === value);
}

export function reminderVoice(value) {
  return isReminderVoice(value) ? value : "eryn";
}

export function reminderClip(mode, minutes, voice) {
  if (mode === "voice") return `${reminderVoice(voice)}-${minutes === 3 ? "three" : "one"}`;
  return minutes === 3 ? "chime" : "double-chime";
}
