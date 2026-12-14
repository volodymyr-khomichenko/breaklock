/* global chrome */
import { mountSettings, settingsMarkup } from "./settings-view.js";

const root = document.querySelector("#settings-root");
root.innerHTML = settingsMarkup();
mountSettings(root, {
  request: (message) => chrome.runtime.sendMessage(message),
  audioUrl: (key) => chrome.runtime.getURL(`audio/${key}.ogg`),
  subscribe(refresh) {
    const changed = (changes, area) => {
      if (area === "local" && ["presets", "workMinutes", "breakMinutes", "allowHosts", "reminderMode", "reminderVoice", "phase"]
        .some((key) => key in changes)) refresh();
    };
    chrome.storage.onChanged.addListener(changed);
    return () => chrome.storage.onChanged.removeListener(changed);
  },
});
