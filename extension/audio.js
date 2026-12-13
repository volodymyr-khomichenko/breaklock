/* global chrome */
let playing = null;

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.target !== "focus-audio" || sender.id !== chrome.runtime.id ||
      sender.url !== chrome.runtime.getURL("background.js")) return;
  void (async () => {
    const state = await chrome.storage.local.get(["phase", "endsAt", "reminderMode"]);
    if (state.phase !== "work" || state.endsAt !== message.endsAt || state.reminderMode !== message.mode ||
        Date.now() > message.expiresAt || Date.now() >= message.endsAt) return { played: false, reason: "stale" };
    const clip = message.mode === "sound" ? "chime" : message.minutes === 3 ? "three" : "one";
    playing = new Audio(`audio/${clip}.ogg`);
    await playing.play();
    return { played: true };
  })().then(respond, (error) => respond({ played: false, reason: error.name }));
  return true;
});
