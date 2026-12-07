"""Build and verify the keyless, installable Preview archive from the existing packer."""
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile

directory, version, commit = sys.argv[1:]
directory = Path(directory)
archive = f"breaklock-{version}-test-{commit[:12]}.zip"
extensions = {".js", ".css", ".html", ".svg", ".png", ".json"}
tracked = subprocess.check_output(["git", "ls-files", "-z", "extension"]).decode().split("\0")
expected = {
    path.removeprefix("extension/") for path in tracked
    if path and not path.endswith((".test.mjs", ".d.ts", ".map"))
}
assert "manifest.json" in expected
assert all(Path(name).suffix in extensions and not any(
    part.startswith(".") for part in Path(name).parts
) for name in expected), "Unexpected source file type in the extension package"

with tempfile.TemporaryDirectory() as raw:
    # The standard packer creates both formats. The Store format already strips
    # the Chrome development key. Only the distinct nested test ZIP is retained.
    subprocess.run(["node", "scripts/pack-extension.mjs"], check=True, env={
        **os.environ,
        "BREAKLOCK_PACKAGE_DIR": raw,
    })
    with ZipFile(Path(raw) / f"breaklock-{version}-cws.zip") as store:
        assert store.testzip() is None
        assert len(store.namelist()) == len(expected) and set(store.namelist()) == expected
        source_manifest = json.loads(Path("extension/manifest.json").read_bytes())
        source_manifest.pop("key", None)
        assert json.loads(store.read("manifest.json")) == source_manifest
        assert source_manifest["manifest_version"] == 3 and source_manifest["version"] == version
        with ZipFile(directory / archive, "w", compression=ZIP_DEFLATED) as test_zip:
            for name in sorted(expected):
                data = store.read(name)
                if name != "manifest.json":
                    assert data == (Path("extension") / name).read_bytes(), name
                test_zip.writestr("breaklock/" + name, data)

with ZipFile(directory / archive) as test_zip:
    assert test_zip.testzip() is None
    assert set(test_zip.namelist()) == {"breaklock/" + name for name in expected}
    test_zip.extractall(directory / "unpacked")

data = (directory / archive).read_bytes()
metadata = {
    "version": version, "commit": commit,
    "updatedAt": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
    "archive": archive, "sha256": hashlib.sha256(data).hexdigest(),
    "bytes": len(data), "files": len(expected),
}
(directory / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n")
