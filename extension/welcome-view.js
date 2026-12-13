import { LIMITS } from "./cycle.js";
import { readPresets } from "./presets.js";

const presets = readPresets();
const puzzle = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11V6a1 1 0 0 0-1-1h-4a3 3 0 0 0-6 0H5a1 1 0 0 0-1 1v4a3 3 0 0 1 0 6v3a1 1 0 0 0 1 1h5a3 3 0 0 1 6 0h3a1 1 0 0 0 1-1v-4a2 2 0 0 1 0-4Z"/></svg>';
const pin = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 4 4 4-2 2-1 5-2 2-3-3-5 5 5-5-3-3 2-2 5-1 2-2"/></svg>';

export function welcomeMarkup(demo = false) {
  const logo = demo ? "/brand/logo-mark.svg" : "icons/icon128.png";
  return `
    <main class="welcome" data-demo="${demo}">
      <header class="welcome-header">
        <div class="welcome-brand"><img src="${logo}" width="30" height="30" alt=""> Breaklock</div>
        <p class="welcome-eyebrow">${demo ? "Onboarding demo" : "Successfully installed"}</p>
        <h1>Find your rhythm.</h1>
        <p class="welcome-lede">Work with focus. Rest with purpose.</p>
        <p>Three simple steps to get started.</p>
      </header>
      <form class="welcome-steps">
        <section class="welcome-step" aria-labelledby="welcome-pin-title">
          <span class="welcome-number" aria-hidden="true">1</span>
          <div class="welcome-pin-step">
            <div>
              <h2 id="welcome-pin-title">Keep Breaklock one click away</h2>
              <ol class="welcome-pin-guide">
                <li>Open <strong>Extensions</strong> in the Chrome toolbar.</li>
                <li>Select the pin next to <strong>Breaklock</strong>.</li>
              </ol>
              <p class="welcome-pin-state" data-pin role="status">${demo ? "Pinning is optional. This demo can’t read your Chrome toolbar." : "Checking the Chrome toolbar…"}</p>
            </div>
            <div class="welcome-chrome" aria-hidden="true">
              <div class="welcome-chrome-bar"><span class="welcome-address"></span><span class="welcome-tool">${puzzle}</span><span class="welcome-menu-dots">⋮</span></div>
              <div class="welcome-chrome-menu">
                <strong>Extensions</strong>
                <div class="welcome-chrome-row"><img src="${logo}" width="20" height="20" alt=""><span>Breaklock</span><span class="welcome-tool">${pin}</span><span class="welcome-menu-dots">⋮</span></div>
              </div>
            </div>
          </div>
        </section>
        <section class="welcome-step" aria-labelledby="welcome-rhythm-title">
          <span class="welcome-number" aria-hidden="true">2</span>
          <div>
            <h2 id="welcome-rhythm-title">Choose your rhythm</h2>
            <p>Everyone works differently. Find what works for you.</p>
            <div class="welcome-presets" aria-label="Focus presets" role="group">
              ${presets.map(({ id, name, workMinutes, breakMinutes }) => `
                <button type="button" data-preset="${id}" aria-pressed="false"><strong>${name}</strong>
                  <span>${workMinutes} min focus / ${breakMinutes} min break</span>
                </button>`).join("")}
            </div>
            <div class="welcome-minutes">
              <label>Focus minutes <input data-work type="number" min="${LIMITS.work[0]}" max="${LIMITS.work[1]}" step="1" value="30" required></label>
              <label>Break minutes <input data-break type="number" min="${LIMITS.break[0]}" max="${LIMITS.break[1]}" step="1" value="15" required></label>
            </div>
            <p class="welcome-note">You can customize your rhythm anytime.</p>
          </div>
        </section>
        <section class="welcome-step" aria-labelledby="welcome-start-title">
          <span class="welcome-number" aria-hidden="true">3</span>
          <div>
            <h2 id="welcome-start-title">Start your first focus session</h2>
            <p>When your focus session ends, Breaklock temporarily restricts access to websites so you can take a real break.</p>
            ${demo ? '<p class="welcome-note">The demo runs a timer in this tab. Other websites remain available.</p>' : `
              <div class="welcome-setup" data-setup hidden>
                <p>Before starting your first session after installing or updating Breaklock, save your work and manually reload your open tabs.</p>
                <p>Breaklock never reloads tabs automatically and cannot verify which tabs you reloaded.</p>
                <label><input data-ack type="checkbox"> I’ve saved and reloaded my tabs</label>
              </div>`}
            <div class="welcome-actions">
              <button type="submit" class="welcome-primary" data-start disabled>Start my first focus session <span data-duration></span></button>
              <button type="button" class="welcome-later" data-later>I’ll start later</button>
            </div>
            <p class="welcome-message" data-message role="status"></p>
          </div>
        </section>
      </form>
      <footer>Deep Work. Real Breaks.</footer>
    </main>`;
}

export function mountWelcome(root, { read, start, later }) {
  const events = new AbortController();
  const options = { signal: events.signal };
  const form = root.querySelector("form");
  const focus = root.querySelector("[data-work]");
  const rest = root.querySelector("[data-break]");
  const setup = root.querySelector("[data-setup]");
  const acknowledgement = root.querySelector("[data-ack]");
  const submit = root.querySelector("[data-start]");
  const skip = root.querySelector("[data-later]");
  const duration = root.querySelector("[data-duration]");
  const message = root.querySelector("[data-message]");
  const presetButtons = root.querySelectorAll("[data-preset]");
  let ready = false;
  let pending = false;
  let changed = false;
  let version = null;

  function render() {
    for (const button of presetButtons) {
      const preset = presets.find(({ id }) => id === button.dataset.preset);
      const selected = focus.valueAsNumber === preset.workMinutes && rest.valueAsNumber === preset.breakMinutes;
      button.setAttribute("aria-pressed", String(selected));
    }
    submit.disabled = !ready || pending || Boolean(version && !acknowledgement.checked);
    skip.disabled = pending;
    duration.textContent = focus.validity.valid ? `· ${focus.valueAsNumber} min` : "";
  }

  form.addEventListener("input", (event) => {
    if (event.target === focus || event.target === rest) changed = true;
    render();
  }, options);
  for (const button of presetButtons) {
    button.addEventListener("click", () => {
      const preset = presets.find(({ id }) => id === button.dataset.preset);
      focus.value = preset.workMinutes;
      rest.value = preset.breakMinutes;
      changed = true;
      render();
    }, options);
  }
  skip.addEventListener("click", later, options);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled || !form.reportValidity()) return;
    pending = true;
    message.textContent = "";
    render();
    try {
      await start({
        durations: changed ? { workMinutes: focus.valueAsNumber, breakMinutes: rest.valueAsNumber } : undefined,
        version: acknowledgement?.checked ? version : undefined,
      });
      ready = false;
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : "Couldn’t start the session. Try again.";
    } finally {
      pending = false;
      render();
    }
  }, options);
  void read().then((state) => {
    if (events.signal.aborted) return;
    if (!changed) {
      focus.value = state.workMinutes;
      rest.value = state.breakMinutes;
    }
    version = setup ? state.setupRequiredVersion : null;
    if (setup) setup.hidden = !version;
    ready = state.phase === "off";
    if (!ready) message.textContent = "A timer session is already active.";
    render();
  }).catch(() => {
    if (!events.signal.aborted) message.textContent = "The timer is unavailable. You can start later.";
  });
  render();
  return () => events.abort();
}
