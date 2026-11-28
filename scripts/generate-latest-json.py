#!/usr/bin/env python3
"""Generate Tauri v2 latest.json updater manifest from signed release artifacts."""

from __future__ import annotations

import argparse
import datetime as dt
import json
from pathlib import Path
from urllib.parse import quote


def build_manifest(
    tag: str,
    repo: str,
    artifacts_dir: Path,
    notes: str = "",
    pub_date: str | None = None,
) -> dict | None:
    version = tag[1:] if tag.startswith("v") else tag
    base_url = f"https://github.com/{repo}/releases/download/{tag}"

    platforms: dict[str, dict[str, str]] = {}
    sigs = sorted(artifacts_dir.rglob("*.sig"))
    if not sigs:
        return None

    for sig_path in sigs:
        asset_name = sig_path.name[:-4]
        asset_path = sig_path.with_name(asset_name)
        if not asset_path.is_file():
            continue
        signature = sig_path.read_text(encoding="utf-8").strip()
        if not signature:
            continue

        lower = asset_name.lower()
        target_key: str | None = None
        if lower.endswith(".exe"):
            target_key = "windows-x86_64"
        elif lower.endswith(".app.tar.gz"):
            if "arm64" in lower or "aarch64" in lower:
                target_key = "darwin-aarch64"
            elif "x64" in lower or "x86_64" in lower:
                target_key = "darwin-x86_64"

        if target_key:
            platforms[target_key] = {
                "signature": signature,
                "url": f"{base_url}/{quote(asset_name)}",
            }

    if not platforms:
        return None

    return {
        "version": version,
        "notes": notes or f"TokPulse {tag}",
        "pub_date": pub_date
        or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": platforms,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Tauri v2 latest.json")
    parser.add_argument("--tag", required=True)
    parser.add_argument("--repo", default="LovelyYuumi/tokpulse")
    parser.add_argument("--artifacts-dir", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--notes", default="")
    args = parser.parse_args()

    manifest = build_manifest(
        tag=args.tag,
        repo=args.repo,
        artifacts_dir=Path(args.artifacts_dir),
        notes=args.notes,
    )
    if manifest is None:
        print("No updater signatures found; skipping latest.json generation.")
        return 0

    out = Path(args.output)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Generated {out} with platforms: {', '.join(sorted(manifest['platforms']))}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
