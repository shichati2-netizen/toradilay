import argparse
import hashlib
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


PACKAGE_JSON = "resources/app/package.json"
MANIFEST = "portable-update-delta.json"
REQUIRED = {
    "Kinyan-Daat.exe",
    PACKAGE_JSON,
    "resources/app/standalone/server.js",
    "resources/app/electron/main.cjs",
    "resources/app/electron/wia-scan.ps1",
    "resources/app/electron/ScanDeskew.cs",
    "resources/app/electron/NativeDuplexScan.cs",
    "resources/app/electron/NAPS2.Wia.dll",
    "resources/app/electron/NAPS2.Wia-LICENSE.txt",
    "resources/app/electron/portable-update.cjs",
    "resources/app/electron/portable-update.ps1",
}


def package_update(previous_zip, app, output, previous_version, version, *, delta_only=False):
    installed_files = {
        file.relative_to(app).as_posix(): file
        for file in sorted(app.rglob("*")) if file.is_file()
    }
    missing = REQUIRED - installed_files.keys()
    if missing or len(installed_files) < 20 or MANIFEST in installed_files:
        raise ValueError(f"Invalid unpacked Windows application. Missing: {sorted(missing)}")
    if json.loads(installed_files[PACKAGE_JSON].read_bytes())["version"] != version:
        raise ValueError("The unpacked application has the wrong version.")

    output.mkdir(parents=True, exist_ok=True)
    delta_path = output / f"Kinyan-Daat-Update-v{previous_version}-to-v{version}.zip"
    full_path = output / f"Kinyan-Daat-Windows-v{version}.zip"

    with ZipFile(previous_zip) as previous:
        previous_files = {
            entry.filename.replace("\\", "/"): entry
            for entry in previous.infolist() if not entry.filename.endswith(("/", "\\"))
        }
        if REQUIRED - previous_files.keys() or len(previous_files) < 20:
            raise ValueError("The base ZIP must contain the complete Windows application.")
        if json.loads(previous.read(previous_files[PACKAGE_JSON]))["version"] != previous_version:
            raise ValueError("The base ZIP does not match the expected version.")

        current_names = {name.casefold() for name in installed_files}
        previous_entries = {name.casefold(): entry for name, entry in previous_files.items()}
        removed = sorted(name for name in previous_files if name.casefold() not in current_names)
        changed = []
        for name, file in installed_files.items():
            entry = previous_entries.get(name.casefold())
            if entry and entry.file_size == file.stat().st_size:
                with previous.open(entry) as old, file.open("rb") as new:
                    if hashlib.file_digest(old, "sha256").digest() == hashlib.file_digest(new, "sha256").digest():
                        continue
            changed.append(name)

        with ZipFile(delta_path, "x", compression=ZIP_DEFLATED) as delta:
            delta.writestr(MANIFEST, json.dumps({
                "format": 1, "from": previous_version, "to": version, "remove": removed,
            }))
            for name in changed:
                delta.write(installed_files[name], name)
        print(f"{delta_path.name}: {len(changed)} new or changed files, {len(removed)} removals, {delta_path.stat().st_size} bytes")

    if delta_only:
        return
    with ZipFile(full_path, "x", compression=ZIP_DEFLATED) as full:
        for name, file in installed_files.items():
            full.write(file, name)
    print(f"{full_path.name}: {len(installed_files)} files, {full_path.stat().st_size} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create the incremental update and full Windows portable ZIPs.")
    parser.add_argument("--previous-zip", type=Path, required=True)
    parser.add_argument("--app", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--previous-version", required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--delta-only", action="store_true")
    args = parser.parse_args()
    for candidate in (args.previous_version, args.version):
        if not re.fullmatch(r"\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}", candidate):
            parser.error("Invalid application version.")
    package_update(args.previous_zip, args.app, args.output, args.previous_version, args.version, delta_only=args.delta_only)
