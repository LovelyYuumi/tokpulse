import importlib.util
import tempfile
import unittest
from pathlib import Path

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


if __name__ == "__main__":
    unittest.main()
