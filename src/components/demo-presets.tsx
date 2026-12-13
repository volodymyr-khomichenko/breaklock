import { useEffect, useState, type FormEvent } from "react";
import { LIMITS } from "@/lib/breaklock";
import { readDemoStorage, writeDemoStorage } from "@/lib/demo-timer";
import { presetValues, readPresets, type Preset } from "../../extension/presets.js";

const key = "breaklock-demo-presets";

export function DemoPresets({ apply }: { apply: (preset: Preset) => void }) {
  const [presets, setPresets] = useState<Preset[]>(() => readPresets(null));
  const [id, setId] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    setPresets(readPresets(readDemoStorage(key, null)));
  }, []);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = presetValues({
      name: data.get("title"), workMinutes: Number(data.get("focus")), breakMinutes: Number(data.get("rest")),
    });
    if (!values) {
      setStatus("Enter a valid name and durations.");
      return;
    }
    const current = readPresets(readDemoStorage(key, presets));
    const preset = { ...values, id: id || crypto.randomUUID() };
    const next = id ? current.map((item) => item.id === id ? preset : item) : [...current, preset];
    writeDemoStorage(key, next);
    setPresets(next);
    setId(preset.id);
    setStatus("");
  }

  function remove() {
    const next = readPresets(readDemoStorage(key, presets)).filter((item) => item.id !== id);
    writeDemoStorage(key, next);
    setPresets(next);
    setId("");
    setStatus("");
  }

  const selected = presets.find((preset) => preset.id === id);
  return (
    <section className="panel demo-presets">
      <h2 className="label">Focus presets</h2>
      <div className="preset-options">
        {presets.map((preset) => (
          <button key={preset.id} type="button" onClick={() => apply(preset)}
            aria-label={`${preset.name}, ${preset.workMinutes} min focus, ${preset.breakMinutes} min break`}>
            {preset.name}
          </button>
        ))}
      </div>
      <details>
        <summary>Manage presets</summary>
        <label className="preset-picker">Preset
          <select value={id} onChange={(event) => { setId(event.target.value); setStatus(""); }}>
            <option value="">New preset</option>
            {presets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
          </select>
        </label>
        <form className="preset-form" key={id} onSubmit={save}>
          <label>Name <input name="title" required maxLength={48} defaultValue={selected?.name} /></label>
          <label>Focus minutes
            <input name="focus" type="number" required min={LIMITS.work[0]} max={LIMITS.work[1]} defaultValue={selected?.workMinutes} />
          </label>
          <label>Break minutes
            <input name="rest" type="number" required min={LIMITS.break[0]} max={LIMITS.break[1]} defaultValue={selected?.breakMinutes} />
          </label>
          <div className="choice">
            <button className="secondary" type="submit">Save preset</button>
            {selected && <button className="secondary" type="button" onClick={remove}>Delete preset</button>}
          </div>
          {status && <p role="status">{status}</p>}
        </form>
      </details>
    </section>
  );
}
