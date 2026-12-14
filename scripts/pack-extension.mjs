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
# Stable paths and ZIP metadata let CI and a recovery build agree on the hash.
def add(z, name, data):
    entry = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
    entry.create_system = 3
    entry.external_attr = 0o100644 << 16
    z.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)

files.sort(key=lambda file: file[1])
os.makedirs(os.path.dirname(${JSON.stringify(unpacked)}), exist_ok=True)
with zipfile.ZipFile(${JSON.stringify(unpacked)}, "w") as local, zipfile.ZipFile(${JSON.stringify(store)}, "w") as cws:
    for full, rel in files:
        with open(full, "rb") as source:
            data = source.read()
        add(local, "breaklock/" + rel, data)
        if rel == "manifest.json":
            manifest = json.loads(data)
            manifest.pop("key", None)
            data = (json.dumps(manifest, indent=2) + chr(10))
        add(cws, rel, data)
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
