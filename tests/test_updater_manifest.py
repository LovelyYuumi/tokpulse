import hashlib
import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

_SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "generate-latest-json.py"
_SPEC = importlib.util.spec_from_file_location("generate_latest_json", _SCRIPT)
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MOD)


class UpdaterManifestTests(unittest.TestCase):
    def test_generates_manifest_when_signatures_present(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name, sig in [
                ("TokPulse_0.2.0_x64-setup.exe", "SIG_WIN"),
                ("TokPulse_arm64.app.tar.gz", "SIG_ARM64"),
                ("TokPulse_x86_64.app.tar.gz", "SIG_X64"),
            ]:
                (root / name).write_bytes(b"binary")
                (root / f"{name}.sig").write_text(sig + "\n", encoding="utf-8")

            manifest = _MOD.build_manifest("v0.2.0", "LovelyYuumi/tokpulse", root, pub_date="2026-11-29T00:00:00Z")
            self.assertIsNotNone(manifest)
            assert manifest is not None
            self.assertEqual(manifest["version"], "0.2.0")
            self.assertEqual(set(manifest["platforms"].keys()), {"windows-x86_64", "darwin-aarch64", "darwin-x86_64"})
            self.assertEqual(manifest["platforms"]["windows-x86_64"]["signature"], "SIG_WIN")
            self.assertEqual(
                manifest["platforms"]["darwin-aarch64"]["url"],
                "https://github.com/LovelyYuumi/tokpulse/releases/download/v0.2.0/TokPulse_arm64.app.tar.gz",
            )

    def test_skips_when_no_signatures_exist(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "TokPulse_0.2.0_x64-setup.exe").write_bytes(b"binary")
            self.assertIsNone(_MOD.build_manifest("v0.2.0", "LovelyYuumi/tokpulse", root))


class StrictUpdaterManifestTests(unittest.TestCase):
    WINDOWS = "TokPulse_0.2.6_x64-setup.exe"
    MAC_ARM = "TokPulse_arm64.app.tar.gz"
    MAC_X64 = "TokPulse_x86_64.app.tar.gz"
    DMG_ARM = "TokPulse_0.2.6_aarch64.dmg"
    DMG_X64 = "TokPulse_0.2.6_x64.dmg"

    def setUp(self):
        tmp = self.enterContext(tempfile.TemporaryDirectory())
        self.root = Path(tmp) / "artifacts"
        for platform, updater, installer in [
            ("windows", self.WINDOWS, None),
            ("macos-arm", self.MAC_ARM, self.DMG_ARM),
            ("macos-x64", self.MAC_X64, self.DMG_X64),
        ]:
            group = self.root / platform
            group.mkdir(parents=True)
            (group / updater).write_bytes(b"binary")
            (group / f"{updater}.sig").write_text("signature\n", encoding="utf-8")
            if installer:
                (group / installer).write_bytes(b"installer")

    def build(self):
        return _MOD.build_manifest("v0.2.6", "LovelyYuumi/tokpulse", self.root, strict=True)

    def asset(self, name):
        return next(self.root.rglob(name))

    def test_requires_both_installers_and_all_three_updater_pairs(self):
        manifest = self.build()
        self.assertEqual(manifest["version"], "0.2.6")
        self.assertEqual(
            {target: entry["url"].rsplit("/", 1)[-1] for target, entry in manifest["platforms"].items()},
            {"windows-x86_64": self.WINDOWS, "darwin-aarch64": self.MAC_ARM, "darwin-x86_64": self.MAC_X64},
        )
        self.assertTrue(all(entry["signature"] == "signature" for entry in manifest["platforms"].values()))
        self.assertEqual(
            manifest["platforms"]["windows-x86_64"]["sha256"],
            hashlib.sha256(self.asset(self.WINDOWS).read_bytes()).hexdigest(),
        )

    def test_rejects_missing_and_orphaned_assets(self):
        for name in [f"{self.WINDOWS}.sig", self.MAC_ARM, f"{self.MAC_X64}.sig", self.DMG_ARM, self.DMG_X64]:
            with self.subTest(name=name):
                path = self.asset(name)
                contents = path.read_bytes()
                path.unlink()
                with self.assertRaisesRegex(ValueError, "Missing release assets"):
                    self.build()
                path.write_bytes(contents)

    def test_rejects_blank_signature_and_empty_artifact(self):
        path = self.asset(f"{self.MAC_ARM}.sig")
        path.write_text(" \n\t", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Blank updater signature"):
            self.build()
        path.write_text("signature", encoding="utf-8")
        self.asset(self.DMG_X64).write_bytes(b"")
        with self.assertRaisesRegex(ValueError, "Empty release asset"):
            self.build()

    def test_rejects_duplicate_basename_across_artifact_groups(self):
        (self.root / "macos-arm" / f"{self.MAC_X64}.sig").write_text("duplicate", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Duplicate release asset"):
            self.build()

    def test_rejects_pair_split_across_artifact_groups(self):
        self.asset(f"{self.MAC_X64}.sig").rename(self.root / "macos-arm" / f"{self.MAC_X64}.sig")
        with self.assertRaisesRegex(ValueError, "same artifact"):
            self.build()

    def test_rejects_unexpected_names_including_orphan_signatures(self):
        for name in ["TokPulse_0.2.5_x64-setup.exe", "TokPulse_0.2.6_arm64.dmg", "orphan.sig"]:
            with self.subTest(name=name):
                path = self.root / "windows" / name
                path.write_bytes(b"unexpected")
                with self.assertRaisesRegex(ValueError, "Unexpected release assets"):
                    self.build()
                path.unlink()

    def test_public_key_verification_checks_each_pair(self):
        with mock.patch.object(_MOD, "verify_signature") as verify:
            _MOD.build_manifest("v0.2.6", "LovelyYuumi/tokpulse", self.root, strict=True, updater_pubkey="key")
        verify.assert_has_calls([
            mock.call(self.asset(name), "signature", "key") for name in [self.WINDOWS, self.MAC_ARM, self.MAC_X64]
        ])
        self.assertEqual(verify.call_count, 3)

    def test_strict_cli_fails_without_writing_manifest(self):
        self.asset(f"{self.WINDOWS}.sig").unlink()
        output = self.root.parent / "latest.json"
        result = subprocess.run(
            [sys.executable, str(_SCRIPT), "--strict", "--tag", "v0.2.6",
             "--artifacts-dir", str(self.root), "--output", str(output)],
            capture_output=True, text=True,
        )
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Missing release assets", result.stderr)
        self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
