import { setTimeout as delay } from "node:timers/promises";

// Test the normal timer and blocking UI after the user dismisses first-run onboarding.
export async function dismissFirstRun(context, worker) {
  const url = new URL("welcome.html", worker.url()).href;
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const welcome = context.pages().find((page) => page.url() === url);
    if (welcome) {
      await welcome.close();
      return;
    }
    await delay(50);
  }
  throw new Error("A fresh Chrome fixture did not open the welcome page.");
}
