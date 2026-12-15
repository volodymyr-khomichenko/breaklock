import { LIMITS, normalizeHost } from "./cycle.js";
import { addHostRow, commitHostEnter, removeHostRow, rowsForSaved } from "./hosts.js";
import { durationValues, presetValues } from "./presets.js";
import { reminderMode } from "./reminders.js";
import { REMINDER_CUES, REMINDER_VOICES, reminderClip, reminderVoice } from "./reminder-clips.js";

const durationFields = `
  <div class="duration">
    <label>Focus minutes <input type="number" name="focus" required min="${LIMITS.work[0]}" max="${LIMITS.work[1]}"></label>
    <label>Break minutes <input type="number" name="rest" required min="${LIMITS.break[0]}" max="${LIMITS.break[1]}"></label>
  </div>`;

export function settingsMarkup(mode = "extension") {
  const inBrowser = mode !== "extension";
  return `<main class="settings-page">
    <header class="brand"><img src="${inBrowser ? "/brand/logo-mark.svg" : "icons/icon32.png"}" alt=""> Breaklock
      ${inBrowser ? `<a href="/?${mode === "companion" ? "app" : "demo"}=1">Back to timer</a>` : ""}
    </header>
    <div><h1>Settings</h1><p class="note">${mode === "demo"
      ? "Changes apply to this browser’s demo timer. The demo does not block websites."
      : "Choose your focus and break rhythm."}</p></div>
    <section id="focus-presets" class="panel" aria-labelledby="preset-heading">
      <div class="section-title"><h2 id="preset-heading">Focus presets</h2><button type="button" data-add-preset disabled>+ Add preset</button></div>
      <ul class="list" data-presets aria-label="Saved presets"></ul>
      <form data-editor hidden>
        <label>Preset name <input name="title" required maxlength="48"></label>${durationFields}
        <div class="controls"><button type="submit">Save preset</button><button type="button" data-cancel>Cancel</button></div>
      </form>
      <p class="note" data-duration-lock hidden>Stop the session to change durations or presets.</p>
      <form id="manual-duration" data-manual>
        <h3>Custom duration</h3>${durationFields}
      </form>
      <p data-preset-status class="note status" role="status"></p>
    </section>
    ${mode === "companion" ? `<p class="note">Open Settings from the Chrome extension to manage its presets and reminders.</p>` : `
    <section id="focus-reminders" class="panel" aria-labelledby="reminder-heading">
      <h2 id="reminder-heading">Focus reminders</h2>
      <fieldset data-reminder aria-label="Focus reminder mode" disabled>
        <label class="mode"><input name="reminder" type="radio" value="off"><span><strong>Off</strong><br><span class="note">No audio reminders.</span></span></label>
        <label class="mode"><input name="reminder" type="radio" value="voice" checked><span><strong>Voice reminders</strong><br><span class="note">Spoken notifications at three minutes and one minute before the break.</span></span></label>
        <label class="mode"><input name="reminder" type="radio" value="sound"><span><strong>Sound reminders</strong><br><span class="note">Soft chimes at three minutes and one minute before the break.</span></span></label>
      </fieldset>
      ${mode === "demo" ? `<p class="note">Keep the timer tab open for reminders. Browsers can block or delay audio in background tabs.</p>` : ""}
      <label data-voice-setting class="voice-setting" hidden>
        Reminder voice
        <select data-voice>
          ${REMINDER_VOICES.map(({ id, label }) => `<option value="${id}">${label.replace("&", "&amp;")}</option>`).join("")}
        </select>
      </label>
      <div data-previews hidden>
        <div class="controls"><button type="button" data-stop-preview disabled>Stop preview</button></div>
        ${REMINDER_CUES.map(({ minutes }) => `<div class="preview">
          <strong>${minutes} ${minutes === 1 ? "minute" : "minutes"} before break</strong>
          <button type="button" data-play="${minutes}" aria-label="Play preview, ${minutes} ${minutes === 1 ? "minute" : "minutes"} before break">Play preview</button>
          <p class="note" data-description="${minutes}"></p>
        </div>`).join("")}
      </div>
      <p data-reminder-status class="note status" role="status"></p>
    </section>`}
    <section class="panel" id="allowed-websites" aria-labelledby="host-heading">
      <h2 id="host-heading">Allowed websites <span data-host-count></span></h2>
      <p class="note">Allow up to five websites to stay available during breaks.</p>
      <p class="note" data-host-lock hidden>Allowed websites can be changed after the break.</p>
      <div class="hosts" data-hosts></div>
      <div><button data-add-host type="button">+ Add website</button></div>
      <p data-host-status class="note status" id="host-feedback" role="status"></p>
    </section>
  </main>`;
}

export function mountSettings(root, { request, audioUrl, subscribe }) {
  const events = new AbortController();
  const options = { signal: events.signal };
  const on = (element, type, listener) => element?.addEventListener(type, listener, options);
  const query = (selector) => root.querySelector(selector);
  const list = query("[data-presets]");
  const editor = query("[data-editor]");
  const manual = query("[data-manual]");
  const addPreset = query("[data-add-preset]");
  const presetStatus = query("[data-preset-status]");
  const reminder = query("[data-reminder]");
  const voicePicker = query("[data-voice]");
  const previews = query("[data-previews]");
  const stopPreview = query("[data-stop-preview]");
  const reminderStatus = query("[data-reminder-status]");
  const hosts = query("[data-hosts]");
  const addHost = query("[data-add-host]");
  const hostStatus = query("[data-host-status]");
  let current;
  let savedPresets = [];
  let listed;
  let editing = null;
  let mode = reminderMode();
  let voice = reminderVoice();
  let modeRevision = 0;
  let playing;
  let submitting = false;
  let invalidHosts = false;
  let pending = Promise.resolve();

  function status(element, message, error = false) {
    if (!element || events.signal.aborted) return;
    element.textContent = message;
    element.toggleAttribute("data-error", error);
  }

  async function send(type, fields = {}) {
    const result = await request({ type, ...fields });
    if (!result || result.error) throw new Error(result?.error ?? "Breaklock could not save or load this setting.");
    return result;
  }

  function run(statusElement, operation) {
    pending = pending.catch(() => {}).then(async () => {
      if (events.signal.aborted) return;
      try {
        await operation();
      } catch (error) {
        status(statusElement, error.message, true);
      }
    });
    return pending;
  }

  function fill(form, values) {
    form.elements.focus.value = values?.workMinutes ?? "";
    form.elements.rest.value = values?.breakMinutes ?? "";
  }

  function durations(form) {
    return { workMinutes: form.elements.focus.valueAsNumber, breakMinutes: form.elements.rest.valueAsNumber };
  }

  function button(label, listener, ariaLabel) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    if (ariaLabel) element.setAttribute("aria-label", ariaLabel);
    on(element, "click", listener);
    return element;
  }

  function renderPresets() {
    const locked = !current || current.phase !== "off";
    const key = JSON.stringify([savedPresets, locked]);
    if (listed === key) return;
    listed = key;
    list.replaceChildren(...savedPresets.map((preset) => {
      const row = document.createElement("li");
      const title = document.createElement("div");
      const name = document.createElement("strong");
      const timings = document.createElement("p");
      name.textContent = preset.name;
      timings.className = "note";
      timings.textContent = `${preset.workMinutes} min focus · ${preset.breakMinutes} min break`;
      title.append(name, timings);
      const actions = document.createElement("div");
      actions.className = "controls";
      const edit = button("Edit", () => openEditor(preset), `Edit ${preset.name}`);
      const remove = button("Delete", () => {
        if (!window.confirm(`Delete the preset “${preset.name}”?`)) return;
        void run(presetStatus, async () => {
          const result = await send("preset-delete", { id: preset.id });
          savedPresets = result.presets;
          renderPresets();
          if (editing === preset.id) editor.hidden = true;
          status(presetStatus, "Preset deleted.");
          addPreset.focus();
        });
      }, `Delete ${preset.name}`);
      edit.disabled = remove.disabled = locked;
      actions.append(edit, remove);
      row.append(title, actions);
      return row;
    }));
    addPreset.disabled = locked;
    query("[data-duration-lock]").hidden = !current || !locked;
    for (const input of root.querySelectorAll("[data-manual] input, [data-editor] input, [data-editor] button[type=submit]")) input.disabled = locked;
  }

  function openEditor(preset) {
    editing = preset?.id ?? null;
    editor.hidden = false;
    query("[data-cancel]").textContent = preset ? "Close" : "Cancel";
    editor.elements.title.value = preset?.name ?? "";
    fill(editor, preset ?? current);
    editor.elements.title.focus();
    status(presetStatus, "");
  }

  async function savePreset(values, id, close) {
    const result = await send("preset-save", { ...values, id });
    savedPresets = result.presets;
    if (editing === id) {
      editing = result.id;
      if (close) {
        editor.hidden = true;
        addPreset.focus();
      }
    }
    renderPresets();
    status(presetStatus, "Preset saved.");
  }

  on(addPreset, "click", () => openEditor(null));
  on(query("[data-cancel]"), "click", () => {
    editor.hidden = true;
    editing = null;
    addPreset.focus();
  });
  on(editor, "submit", (event) => {
    event.preventDefault();
    if (submitting) return;
    const values = presetValues({ name: editor.elements.title.value, ...durations(editor) });
    if (!values) return status(presetStatus, "Enter a preset name and valid durations.", true);
    const id = editing;
    submitting = true;
    void run(presetStatus, () => savePreset(values, id, true)).finally(() => { submitting = false; });
  });
  on(editor, "change", (event) => {
    if (!editing || event.relatedTarget?.closest?.("button")) return;
    const values = presetValues({ name: editor.elements.title.value, ...durations(editor) });
    if (!values) return status(presetStatus, "Enter a preset name and valid durations.", true);
    const id = editing;
    void run(presetStatus, () => savePreset(values, id, false));
  });
  function saveManual() {
    const values = durationValues(durations(manual));
    if (!values) return status(presetStatus, "Use whole minutes. Focus: 1–180, break: 1–120.", true);
    void run(presetStatus, async () => {
      const result = await send("manual-duration", values);
      current = result;
      status(presetStatus, "Custom duration saved.");
    });
  }
  on(manual, "submit", (event) => {
    event.preventDefault();
    saveManual();
  });
  on(manual, "change", saveManual);

  function stop() {
    const last = playing;
    playing = undefined;
    if (last) {
      last.pause();
      last.currentTime = 0;
    }
    if (stopPreview) stopPreview.disabled = true;
  }

  function showPreferences(value, selected = voice) {
    const next = reminderMode(value);
    const nextVoice = reminderVoice(selected);
    if (next !== mode || nextVoice !== voice) stop();
    mode = next;
    voice = nextVoice;
    if (!reminder) return;
    reminder.disabled = false;
    for (const radio of reminder.querySelectorAll("input")) radio.checked = radio.value === mode;
    previews.hidden = mode === "off";
    voicePicker.value = voice;
    voicePicker.parentElement.hidden = mode !== "voice";
    for (const { minutes, speech, sound } of REMINDER_CUES) {
      query(`[data-description="${minutes}"]`).textContent = mode === "voice" ? `“${speech}”` : sound;
    }
  }

  function saveReminderPreference({ type, ...fields }, nextMode, nextVoice, confirmation) {
    const revision = ++modeRevision;
    const previous = { mode, voice };
    showPreferences(nextMode, nextVoice);
    status(reminderStatus, "");
    void run(reminderStatus, async () => {
      try {
        const saved = await send(type, fields);
        if (revision !== modeRevision) return;
        showPreferences(saved.mode, saved.voice);
        status(reminderStatus, confirmation);
      } catch (error) {
        if (revision !== modeRevision) return;
        showPreferences(previous.mode, previous.voice);
        refresh();
        throw error;
      }
    });
  }

  on(reminder, "change", (event) => {
    const value = event.target.value;
    saveReminderPreference({ type: "reminder-set", mode: value }, value, voice, "Reminder preference saved.");
  });
  on(voicePicker, "change", () => {
    saveReminderPreference({ type: "reminder-voice-set", voice: voicePicker.value }, mode, voicePicker.value, "Reminder voice saved.");
  });
  on(stopPreview, "click", stop);
  for (const play of root.querySelectorAll("[data-play]")) {
    on(play, "click", () => {
      if (mode === "off") return;
      stop();
      status(reminderStatus, "");
      const preview = new Audio(audioUrl(reminderClip(mode, Number(play.dataset.play), voice)));
      playing = preview;
      stopPreview.disabled = false;
      preview.addEventListener("ended", () => { if (playing === preview) stop(); }, { once: true });
      void preview.play().catch(() => {
        if (playing !== preview) return;
        stop();
        status(reminderStatus, "This browser could not play the preview.", true);
      });
    });
  }

  const hostValues = () => Array.from(hosts.querySelectorAll("input"), (input) => input.value);

  function validateHosts() {
    invalidHosts = false;
    for (const input of hosts.querySelectorAll("input")) {
      const invalid = Boolean(input.value.trim() && !normalizeHost(input.value));
      input.setAttribute("aria-invalid", String(invalid));
      invalidHosts ||= invalid;
    }
    if (invalidHosts) status(hostStatus, "Enter a valid hostname, IP address, or HTTP(S) URL.", true);
    return !invalidHosts;
  }

  function saveHosts() {
    if (!validateHosts()) return;
    const allowHosts = hostValues();
    void run(hostStatus, async () => {
      const result = await send("settings", { allowHosts });
      if (result.phase === "break") throw new Error("Allowed websites can be changed after the break.");
      current = result;
      query("[data-host-count]").textContent = `(${result.allowHosts.length})`;
      status(hostStatus, "Allowed websites saved.");
    });
  }

  function renderHosts(values, focus) {
    const locked = !current || current.phase === "break";
    hosts.replaceChildren(...values.map((value, index) => {
      const row = document.createElement("div");
      row.className = "host";
      const input = document.createElement("input");
      input.type = "text";
      input.placeholder = "spotify.com";
      input.spellcheck = false;
      input.autocomplete = "off";
      input.value = value;
      input.disabled = locked;
      input.setAttribute("aria-label", `Allowed website ${index + 1}`);
      input.setAttribute("aria-describedby", "host-feedback");
      const remove = button("×", () => {
        const result = removeHostRow(hostValues(), index);
        renderHosts(result.drafts, Math.min(index, result.drafts.length - 1));
        saveHosts();
      }, `Remove website ${index + 1}`);
      remove.hidden = !value.trim();
      remove.disabled = locked;
      on(input, "input", () => {
        remove.hidden = !input.value.trim();
        if (invalidHosts && validateHosts()) status(hostStatus, "");
      });
      on(input, "change", saveHosts);
      on(input, "keydown", (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        if (!validateHosts()) return;
        const result = commitHostEnter(hostValues(), index);
        renderHosts(result.drafts, result.focus);
        saveHosts();
      });
      row.append(input, remove);
      return row;
    }));
    addHost.disabled = locked || values.length >= 5 && !values.some((value) => !value.trim());
    if (focus !== undefined) hosts.querySelectorAll("input")[focus]?.focus();
  }

  on(addHost, "click", () => {
    const result = addHostRow(hostValues());
    if (result.added) renderHosts(result.drafts, result.focus);
    else hosts.querySelectorAll("input")[result.focus]?.focus();
  });

  function refresh() {
    void run(presetStatus, async () => {
      const companion = !reminder;
      const revision = modeRevision;
      const [state, presets, cue] = await Promise.all([
        send("get"), companion ? { presets: [] } : send("presets-get"),
        companion ? null : send("reminder-get"),
      ]);
      const phaseChanged = current?.phase !== state.phase;
      const sitesChanged = JSON.stringify(current?.allowHosts) !== JSON.stringify(state.allowHosts);
      current = state;
      savedPresets = presets.presets;
      renderPresets();
      if (companion) addPreset.hidden = true;
      if (!manual.contains(document.activeElement)) fill(manual, state);
      if (!hosts.children.length || !invalidHosts && !hosts.contains(document.activeElement) && sitesChanged) {
        renderHosts(rowsForSaved(state.allowHosts));
      } else if (phaseChanged) {
        const locked = state.phase === "break";
        for (const field of hosts.querySelectorAll("input, button")) field.disabled = locked;
        addHost.disabled = locked || hostValues().length >= 5 && hostValues().every((value) => value.trim());
      }
      query("[data-host-lock]").hidden = state.phase !== "break";
      query("[data-host-count]").textContent = `(${state.allowHosts.length})`;
      if (cue && modeRevision === revision) showPreferences(cue.mode, cue.voice);
    });
  }

  const unsubscribe = subscribe?.(refresh);
  on(window, "focus", refresh);
  on(window, "pagehide", stop);
  refresh();
  return () => { stop(); events.abort(); unsubscribe?.(); };
}
