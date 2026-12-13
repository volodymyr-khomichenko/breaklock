export const REMINDER_CUES: ReadonlyArray<{ minutes: number; speech: string; sound: string }>;
export function reminderClip(mode: "off" | "voice" | "sound", minutes: number): "three" | "one" | "chime" | "double-chime";
