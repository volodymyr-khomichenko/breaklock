import { catchUp, setHosts } from "@/lib/breaklock";
import { createDemoTimer, modeKey, voiceKey, readDemoStorage, readDemoTimer, writeDemoStorage } from "@/lib/demo-timer";
import { sendToExtension } from "@/lib/extension-link";
import { CUSTOM_PRESET_ID, durationValues, presetValues, readPresets, type PresetChoice } from "../../extension/presets.js";
import { isReminderVoice, reminderVoice } from "../../extension/reminder-clips.js";
import { reminderMode } from "../../extension/reminders.js";
import type { SettingsMessage } from "../../extension/settings-view.js";

export const demoPresetsKey = "breaklock-demo-presets";
export const demoPresetChoiceKey = "breaklock-demo-preset-choice";

export function readDemoPresets() {
  return {
    presets: readPresets(readDemoStorage(demoPresetsKey, null)),
    choice: readDemoStorage<PresetChoice | null>(demoPresetChoiceKey, null),
  };
}

function demoReminderPreferences() {
  return { mode: reminderMode(readDemoStorage(modeKey, undefined)), voice: reminderVoice(readDemoStorage(voiceKey, null)) };
}

export async function requestDemoSettings(message: SettingsMessage) {
  if (message.type === "get") return catchUp(readDemoTimer(), Date.now());
  if (message.type === "presets-get") return readDemoPresets();
  if (message.type === "reminder-get") return demoReminderPreferences();
  if (message.type === "reminder-voice-set") {
    if (!isReminderVoice(message.voice)) throw new Error("Invalid reminder voice.");
    writeDemoStorage(voiceKey, message.voice);
    if (readDemoStorage(voiceKey, null) !== message.voice) throw new Error("Could not save the reminder voice.");
    return demoReminderPreferences();
  }
  if (message.type === "reminder-set") {
    const mode = reminderMode(message.mode);
    return new Promise((resolve, reject) => {
      const controller = createDemoTimer(() => {
        controller.close();
        if (readDemoStorage(modeKey, null) !== mode) reject(new Error("Could not save the reminder preference."));
        else resolve(demoReminderPreferences());
      }, () => {});
      controller.setMode(mode);
    });
  }
  if (message.type === "manual-duration" || message.type === "settings") {
    if (message.type === "manual-duration" && !durationValues(message)) throw new Error("Enter valid focus and break durations.");
    return new Promise((resolve, reject) => {
      let error = "";
      const controller = createDemoTimer(({ timer }) => {
        controller.close();
        if (error) reject(new Error(error));
        else resolve(timer);
      }, () => {});
      controller.change((current) => {
        if (message.type === "settings") {
          if (current.phase === "break") error = "Allowed websites can be changed after the break.";
          return error ? current : setHosts(current, message.allowHosts);
        }
        if (current.phase !== "off") {
          error = "Stop the session before changing durations.";
          return current;
        }
        const durations = durationValues(message)!;
        writeDemoStorage(demoPresetChoiceKey, { id: CUSTOM_PRESET_ID, custom: durations });
        return { ...current, ...durations };
      });
    });
  }
  const changePreset = () => {
    const { presets } = readDemoPresets();
    if (catchUp(readDemoTimer(), Date.now()).phase !== "off") throw new Error("Stop the session before changing presets.");
    if (message.type === "preset-save") {
      const values = presetValues(message);
      if (!values) throw new Error("Enter a preset name and valid durations.");
      const existing = presets.findIndex((preset) => preset.id === message.id);
      if (message.id && existing < 0) throw new Error("That preset is unavailable.");
      const id = existing < 0 ? crypto.randomUUID() : presets[existing].id;
      presets.splice(existing < 0 ? presets.length : existing, existing < 0 ? 0 : 1, { id, ...values });
      writeDemoStorage(demoPresetsKey, presets);
      return { presets, id };
    }
    if (message.type !== "preset-delete") throw new Error("This setting is unavailable.");
    const next = presets.filter((preset) => preset.id !== message.id);
    writeDemoStorage(demoPresetsKey, next);
    return { presets: next };
  };
  return navigator.locks ? navigator.locks.request("breaklock", changePreset) : changePreset();
}

export async function requestCompanionSettings(message: SettingsMessage) {
  if (message.type === "manual-duration" && !durationValues(message)) throw new Error("Enter valid focus and break durations.");
  const type = message.type === "manual-duration" ? "settings" : message.type;
  const next = await sendToExtension({ ...message, type });
  if (!next) throw new Error("Connect the extension to change settings.");
  if (message.type === "manual-duration" && next.phase !== "off") throw new Error("Stop the session before changing durations.");
  return next;
}
