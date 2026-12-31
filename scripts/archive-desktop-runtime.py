"""Package the Next.js runtime separately from the Windows desktop shell."""
import argparse
import hashlib
import json
import os
import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ARCHIVES = ("application.zip", "dependencies.zip")


def archive_runtime(source: Path, destination: Path) -> dict:
    if not (source / "server.js").is_file() or not (source / "node_modules/next/package.json").is_file():
        raise ValueError("Build the Next.js standalone runtime first.")
    source = source.resolve()
    destination.mkdir(parents=True, exist_ok=False)
    counts = dict.fromkeys(ARCHIVES, 0)
    with ZipFile(destination / ARCHIVES[0], "w") as application, ZipFile(destination / ARCHIVES[1], "w") as dependencies:
        for directory, names, files in os.walk(source):
            names.sort()
            files.sort()
            if ".git" in names:
                names.remove(".git")
            if any((Path(directory) / name).is_symlink() for name in names):
                raise ValueError(f"Unexpected symbolic directory in standalone runtime: {directory}")
            for file in files:
                path = Path(directory) / file
                relative = path.relative_to(source)
                if path.is_symlink() or not path.is_file():
                    raise ValueError(f"Unexpected entry in standalone runtime: {relative}")
                archive = dependencies if relative.parts[0] == "node_modules" else application
                item = ZipInfo(relative.as_posix())
                item.compress_type = ZIP_DEFLATED
                with archive.open(item, "w") as output, path.open("rb") as input_file:
                    shutil.copyfileobj(input_file, output)
                counts[Path(archive.filename).name] += 1

    manifest = {"format": 1, "archives": {}}
    for name in ARCHIVES:
        path = destination / name
        with path.open("rb") as archive:
            digest = hashlib.file_digest(archive, "sha256").hexdigest()
        manifest["archives"][name] = {"sha256": digest, "bytes": path.stat().st_size}
        print(f"{name}: {counts[name]} entries, {path.stat().st_size:,} bytes")
    (destination / "runtime.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    splash_logo = source / "public" / "kitvei-daat-original.png"
    if splash_logo.is_file():
        (destination / "public").mkdir()
        shutil.copyfile(splash_logo, destination / "public" / splash_logo.name)
    # Keep the legacy full-update manifest check valid. The actual entry point
    # is resolved by desktop-runtime.cjs before it is loaded.
    (destination / "server.js").write_text(
        "throw new Error('Start the packaged server through the desktop launcher.');\n", encoding="utf-8"
    )
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    archive_runtime(args.source, args.destination)
