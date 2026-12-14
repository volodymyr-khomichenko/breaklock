import chime from "../../extension/audio/chime.ogg?url";
import doubleChime from "../../extension/audio/double-chime.ogg?url";
import erynThree from "../../extension/audio/eryn-three.ogg?url";
import erynOne from "../../extension/audio/eryn-one.ogg?url";
import benjaminThree from "../../extension/audio/benjamin-three.ogg?url";
import benjaminOne from "../../extension/audio/benjamin-one.ogg?url";
import serenaThree from "../../extension/audio/serena-three.ogg?url";
import serenaOne from "../../extension/audio/serena-one.ogg?url";

import type { ReminderClip } from "../../extension/reminder-clips.js";

const cues: Record<ReminderClip, string> = {
  "chime": chime,
  "double-chime": doubleChime,
  "eryn-three": erynThree,
  "eryn-one": erynOne,
  "benjamin-three": benjaminThree,
  "benjamin-one": benjaminOne,
  "serena-three": serenaThree,
  "serena-one": serenaOne,
};

export function demoAudioUrl(key: ReminderClip) {
  return cues[key];
}
