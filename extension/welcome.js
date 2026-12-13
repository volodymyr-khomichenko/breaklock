/* global chrome */
import { mountWelcome, welcomeMarkup } from "./welcome-view.js";

const root = document.querySelector("#welcome-root");
root.innerHTML = welcomeMarkup();

async function closeWelcome() {
  const tab = await chrome.tabs.getCurrent();
  if (tab?.id != null) await chrome.tabs.remove(tab.id);
}

mountWelcome(root, {
  async read() {
    const state = await chrome.runtime.sendMessage({ type: "get" });
    if (!state || state.error) throw new Error("Couldn’t read the timer.");
    return state;
  },
  async start(selection) {
    const state = await chrome.runtime.sendMessage({ type: "welcome-start", ...selection });
    if (state?.phase !== "work") throw new Error(state?.error ?? "Couldn’t start the session.");
    await closeWelcome().catch(() => {
      root.querySelector("[data-message]").textContent = "Your focus session has started.";
    });
  },
  later() {
    void closeWelcome().catch(() => window.close());
  },
});

const pinStatus = root.querySelector("[data-pin]");
async function showPin() {
  try {
    const { isOnToolbar } = await chrome.action.getUserSettings();
    pinStatus.dataset.pinned = String(isOnToolbar);
    const text = isOnToolbar ? "Pinned to your Chrome toolbar" : "Pinning is optional";
    if (pinStatus.textContent !== text) pinStatus.textContent = text;
  } catch {
    pinStatus.textContent = "Pinning is optional. Check the Chrome toolbar for your pin status.";
  }
}

if (chrome.action.onUserSettingsChanged) chrome.action.onUserSettingsChanged.addListener(showPin);
else window.setInterval(showPin, 1000);
window.addEventListener("focus", showPin);
void showPin();
