import chime from "../../extension/audio/chime.ogg?url";
import doubleChime from "../../extension/audio/double-chime.ogg?url";
import one from "../../extension/audio/one.ogg?url";
import three from "../../extension/audio/three.ogg?url";

const cues = { chime, "double-chime": doubleChime, one, three };

export function demoAudioUrl(key: keyof typeof cues) {
  return cues[key];
}
