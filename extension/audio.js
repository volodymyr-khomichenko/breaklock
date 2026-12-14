/* global chrome */
import { reminderClip } from "./reminder-clips.js";

let playing = null;

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== "focus-audio" || sender.id !== chrome.runtime.id ||
      sender.url !== chrome.runtime.getURL("background.js")) return;
  void (async () => {
    // Offscreen documents only have chrome.runtime, so the worker validates the live timer.
    const authorized = await chrome.runtime.sendMessage({ type: "authorize-focus-audio", cue: message });
    if (authorized !== true ||
        Date.now() > message.expiresAt || Date.now() >= message.endsAt) return { played: false, reason: "stale" };
    const clip = reminderClip(message.mode, message.minutes, message.voice);
    playing = new Audio(`audio/${clip}.ogg`);
    await playing.play();
    return { played: true };
  })().then(respond, (error) => respond({ played: false, reason: error.name }));
  return true;
});
