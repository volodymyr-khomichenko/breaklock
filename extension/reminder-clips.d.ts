export type ReminderVoice = "eryn" | "benjamin" | "serena";
export type ReminderClip = `${ReminderVoice}-${"one" | "three"}` | "chime" | "double-chime";
export const REMINDER_CUES: ReadonlyArray<{ minutes: number; speech: string; sound: string }>;
export const REMINDER_VOICES: ReadonlyArray<{ id: ReminderVoice; label: string }>;
export function isReminderVoice(value: unknown): value is ReminderVoice;
export function reminderVoice(value: unknown): ReminderVoice;
export function reminderClip(mode: "off" | "voice" | "sound", minutes: number, voice?: unknown): ReminderClip;
