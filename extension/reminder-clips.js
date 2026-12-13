export const REMINDER_CUES = [
  { minutes: 3, speech: "Your break starts in three minutes. Start wrapping up your work.", sound: "Single chime" },
  { minutes: 1, speech: "One minute until your break. Finish what you’re doing and get ready to rest.", sound: "Double chime" },
];

export function reminderClip(mode, minutes) {
  if (mode === "voice") return minutes === 3 ? "three" : "one";
  return minutes === 3 ? "chime" : "double-chime";
}
