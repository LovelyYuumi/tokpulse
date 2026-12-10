#!/usr/bin/env python3
"""Check that a production release tag matches all TokPulse version declarations."""

import argparse
import json
import re
import tomllib
from pathlib import Path

_RELEASE_TAG = re.compile(r"v(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}")


def validate_versions(root: Path, tag: str) -> str:
    if not _RELEASE_TAG.fullmatch(tag):
        raise ValueError("Release tag must be vMAJOR.MINOR.PATCH (no leading zeroes or suffixes)")
    version = tag[1:]

    def read(path: str, load):
        try:
            return load((root / path).read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise ValueError(f"{path}: {exc}") from exc

    package = read("package.json", json.loads)
    tauri = read("src-tauri/tauri.conf.json", json.loads)
    cargo = read("src-tauri/Cargo.toml", tomllib.loads).get("package", {})
    name = cargo.get("name")
    if not name:
        raise ValueError("src-tauri/Cargo.toml: missing package.name")
    lock = read("src-tauri/Cargo.lock", tomllib.loads)
    locked = [entry for entry in lock.get("package", []) if entry.get("name") == name and "source" not in entry]
    if len(locked) != 1:
        raise ValueError(f"src-tauri/Cargo.lock: expected exactly one local package named {name}")

    declarations = {
        "package.json": package.get("version"),
        "src-tauri/tauri.conf.json": tauri.get("version"),
        "src-tauri/Cargo.toml": cargo.get("version"),
        "src-tauri/Cargo.lock": locked[0].get("version"),
    }
    mismatches = [f"{path}: {value!r}" for path, value in declarations.items() if value != version]
    if mismatches:
        raise ValueError(f"Expected version {version} from {tag}; found " + ", ".join(mismatches))
    return version


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", required=True)
    args = parser.parse_args()
    try:
        version = validate_versions(Path(__file__).resolve().parents[1], args.tag)
    except (ValueError, TypeError, AttributeError) as exc:
        parser.error(str(exc))
    print(f"Verified release version {version} in all four declarations.")


if __name__ == "__main__":
    main()
