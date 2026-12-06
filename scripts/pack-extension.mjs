import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(root, "extension/manifest.json"), "utf8"));
const version = manifest.version;
const output = resolve(root, process.env.BREAKLOCK_PACKAGE_DIR || "artifacts");
const unpacked = join(output, "breaklock.zip");
const store = join(output, `breaklock-${version}-cws.zip`);

mkdirSync(output, { recursive: true });
rmSync(unpacked, { force: true });
rmSync(store, { force: true });

const script = `
import os, json, zipfile
root = ${JSON.stringify(join(root, "extension"))}
skip_suffix = (".test.mjs", ".d.ts", ".map")
files = []
for dirpath, dirnames, names in os.walk(root):
    dirnames[:] = [d for d in dirnames if d != "__pycache__"]
    for name in names:
        if name == ".DS_Store" or name.endswith(skip_suffix) or name.endswith(".pem"):
            continue
        full = os.path.join(dirpath, name)
        rel = os.path.relpath(full, root).replace("\\\\", "/")
        files.append((full, rel))
os.makedirs(os.path.dirname(${JSON.stringify(unpacked)}), exist_ok=True)
with zipfile.ZipFile(${JSON.stringify(unpacked)}, "w", compression=zipfile.ZIP_DEFLATED) as z:
    for full, rel in files:
        z.write(full, "breaklock/" + rel)
with zipfile.ZipFile(${JSON.stringify(store)}, "w", compression=zipfile.ZIP_DEFLATED) as z:
    for full, rel in files:
        if rel == "manifest.json":
            data = json.loads(open(full, encoding="utf-8").read())
            data.pop("key", None)
            z.writestr(rel, json.dumps(data, indent=2) + "\\n")
        else:
            z.write(full, rel)
print(len(files))
`;

const run = spawnSync("python3", ["-c", script], { encoding: "utf8" });
if (run.status !== 0) {
  process.stderr.write(run.stderr || run.stdout || "pack failed\n");
  process.exit(run.status || 1);
}
const count = run.stdout.trim();
console.log(`packed ${count} files`);
console.log(`unpacked ${statSync(unpacked).size} ${unpacked}`);
console.log(`cws ${statSync(store).size} ${store}`);
