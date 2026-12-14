#!/usr/bin/env python3
"""Generate Tauri v2 latest.json updater manifest from signed release artifacts."""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import hashlib
import json
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import quote


def strict_assets(version: str, root: Path) -> dict[str, Path]:
    targets = {
        "windows-x86_64": f"TokPulse_{version}_x64-setup.exe",
        "darwin-aarch64": "TokPulse_arm64.app.tar.gz",
        "darwin-x86_64": "TokPulse_x86_64.app.tar.gz",
    }
    expected = set(targets.values()) | {f"{name}.sig" for name in targets.values()} | {
        f"TokPulse_{version}_aarch64.dmg",
        f"TokPulse_{version}_x64.dmg",
    }
    assets: dict[str, Path] = {}
    for path in sorted(root.rglob("*")):
        if not path.is_symlink() and path.is_dir():
            continue
        if path.is_symlink() or not path.is_file():
            raise ValueError(f"Not a regular release asset: {path.relative_to(root)}")
        if path.name in assets:
            raise ValueError(f"Duplicate release asset: {path.relative_to(root)}")
        assets[path.name] = path

    unexpected = assets.keys() - expected
    missing = expected - assets.keys()
    if unexpected:
        raise ValueError("Unexpected release assets: " + ", ".join(sorted(unexpected)))
    if missing:
        raise ValueError("Missing release assets: " + ", ".join(sorted(missing)))
    for name, path in assets.items():
        if not name.endswith(".sig") and not path.stat().st_size:
            raise ValueError(f"Empty release asset: {name}")
    for name in targets.values():
        if assets[name].parent != assets[f"{name}.sig"].parent:
            raise ValueError(f"Release asset and signature must come from the same artifact: {name}")
    return {target: assets[name] for target, name in targets.items()}


def verify_signature(asset: Path, signature: str, public_key: str) -> None:
    # Tauri wraps the text of both minisign files in base64.
    try:
        with tempfile.TemporaryDirectory() as tmp:
            key_path = Path(tmp) / "updater.pub"
            sig_path = Path(tmp) / "asset.minisig"
            key_path.write_bytes(base64.b64decode(public_key.strip(), validate=True))
            sig_path.write_bytes(base64.b64decode(signature, validate=True))
            subprocess.run(
                ["minisign", "-Vq", "-p", str(key_path), "-x", str(sig_path), "-m", str(asset.resolve())],
                check=True,
            )
    except (ValueError, OSError, subprocess.CalledProcessError) as exc:
        raise ValueError(f"Updater signature verification failed for {asset.name}: {exc}") from exc


def build_manifest(
    tag: str,
    repo: str,
    artifacts_dir: Path,
    notes: str = "",
    pub_date: str | None = None,
    *,
    strict: bool = False,
    updater_pubkey: str | None = None,
) -> dict | None:
    version = tag[1:] if tag.startswith("v") else tag
    base_url = f"https://github.com/{repo}/releases/download/{tag}"
    if updater_pubkey is not None and (not strict or not updater_pubkey.strip()):
        raise ValueError("Signature verification requires strict mode and a non-blank updater public key")

    platforms: dict[str, dict[str, str]] = {}
    targets = strict_assets(version, artifacts_dir).items() if strict else local_targets(artifacts_dir)
    for target, asset in targets:
        sig_path = asset.with_name(asset.name + ".sig")
        signature = sig_path.read_text(encoding="utf-8").strip()
        if not signature:
            if strict:
                raise ValueError(f"Blank updater signature: {sig_path.name}")
            continue
        if updater_pubkey is not None:
            verify_signature(asset, signature, updater_pubkey)
        platforms[target] = {
            "signature": signature,
            "url": f"{base_url}/{quote(asset.name)}",
        }
        if target == "windows-x86_64":
            with asset.open("rb") as installer:
                platforms[target]["sha256"] = hashlib.file_digest(installer, "sha256").hexdigest()

    if not platforms:
        return None

    return {
        "version": version,
        "notes": notes or f"TokPulse {tag}",
        "pub_date": pub_date
        or dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": platforms,
    }


def local_targets(root: Path):
    for sig_path in sorted(root.rglob("*.sig")):
        asset = sig_path.with_name(sig_path.name[:-4])
        if not asset.is_file():
            continue
        lower = asset.name.lower()
        if lower.endswith(".exe"):
            yield "windows-x86_64", asset
        elif lower.endswith(".app.tar.gz"):
            if "arm64" in lower or "aarch64" in lower:
                yield "darwin-aarch64", asset
            elif "x64" in lower or "x86_64" in lower:
                yield "darwin-x86_64", asset


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate Tauri v2 latest.json")
    parser.add_argument("--tag", required=True)
    parser.add_argument("--repo", default="LovelyYuumi/tokpulse")
    parser.add_argument("--artifacts-dir", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--notes", default="")
    parser.add_argument("--strict", action="store_true", help="Require the exact production asset set")
    parser.add_argument("--tauri-config", type=Path, help="Verify updater signatures using the configured public key and minisign")
    args = parser.parse_args()

    try:
        pubkey = None
        if args.tauri_config:
            config = json.loads(args.tauri_config.read_text(encoding="utf-8"))
            pubkey = config["plugins"]["updater"]["pubkey"]
            if not isinstance(pubkey, str):
                raise ValueError("Expected a string for plugins.updater.pubkey")
        manifest = build_manifest(
            tag=args.tag,
            repo=args.repo,
            artifacts_dir=Path(args.artifacts_dir),
            notes=args.notes,
            strict=args.strict,
            updater_pubkey=pubkey,
        )
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.error(str(exc))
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
