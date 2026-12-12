/* global chrome */
export function mountPresets(applyState) {
  const buttons = document.querySelector("#preset-options");
  const form = document.querySelector("#preset-form");
  const picker = form.elements.preset;
  const remove = document.querySelector("#delete-preset");
  const status = document.querySelector("#preset-status");
  let presets = [];

  async function request(message) {
    try {
      const result = await chrome.runtime.sendMessage(message);
      if (result?.error) throw new Error(result.error);
      return result;
    } catch (error) {
      status.textContent = error.message;
      return null;
    }
  }

  function edit() {
    const preset = presets.find(({ id }) => id === picker.value);
    form.elements.title.value = preset?.name ?? "";
    form.elements.focus.value = preset?.workMinutes ?? "";
    form.elements.rest.value = preset?.breakMinutes ?? "";
    remove.hidden = !preset;
    status.textContent = "";
  }

  function render(values, selection = "") {
    presets = values;
    picker.replaceChildren(new Option("New preset", ""), ...presets.map(({ id, name }) => new Option(name, id)));
    picker.value = selection;
    buttons.replaceChildren(...presets.map(({ id, name, workMinutes, breakMinutes }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = name;
      button.setAttribute("aria-label", `${name}, ${workMinutes} min focus, ${breakMinutes} min break`);
      button.title = `${workMinutes} min focus · ${breakMinutes} min break`;
      button.addEventListener("click", async () => {
        const result = await request({ type: "preset-apply", id });
        if (result?.state) applyState(result.state);
      });
      return button;
    }));
    edit();
  }

  picker.addEventListener("change", edit);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const result = await request({
      type: "preset-save", id: picker.value, name: form.elements.title.value,
      workMinutes: form.elements.focus.valueAsNumber, breakMinutes: form.elements.rest.valueAsNumber,
    });
    if (result?.presets) render(result.presets, result.id);
  });
  remove.addEventListener("click", async () => {
    const result = await request({ type: "preset-delete", id: picker.value });
    if (result?.presets) render(result.presets);
  });

  void request({ type: "presets-get" }).then((result) => {
    if (result?.presets) render(result.presets);
  });
}
