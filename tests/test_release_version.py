import json
import tempfile
import unittest
from pathlib import Path

from scripts.validate_release_version import validate_versions


class ReleaseVersionTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        (self.root / "src-tauri").mkdir()
        self.files = {
            "package.json": json.dumps({"version": "0.2.6"}),
            "src-tauri/tauri.conf.json": json.dumps({"version": "0.2.6"}),
            "src-tauri/Cargo.toml": '[package]\nname = "tokpulse"\nversion = "0.2.6"\n',
            "src-tauri/Cargo.lock": (
                'version = 4\n[[package]]\nname = "dependency"\nversion = "9.9.9"\n'
                '[[package]]\nname = "tokpulse"\nversion = "0.2.6"\n'
            ),
        }
        for file, text in self.files.items():
            self.write(file, text)

    def write(self, file, text):
        (self.root / file).write_text(text, encoding="utf-8")

    def test_matching_versions(self):
        self.assertEqual(validate_versions(self.root, "v0.2.6"), "0.2.6")

    def test_rejects_invalid_tag_syntax(self):
        for tag in ["0.2.6", "v0.2", "v0.2.06", "v0.2.６", "v0.2.6\n", "v0.2.6-rc.1", "v0.2.6+build", "v0.2.6'$"]:
            with self.subTest(tag=tag), self.assertRaisesRegex(ValueError, "vMAJOR.MINOR.PATCH"):
                validate_versions(self.root, tag)

    def test_rejects_mismatch_in_each_version_source(self):
        for file, text in self.files.items():
            with self.subTest(file=file):
                self.write(file, text.replace("0.2.6", "0.2.7"))
                with self.assertRaisesRegex(ValueError, f"{file}.*0.2.7"):
                    validate_versions(self.root, "v0.2.6")
                self.write(file, text)

    def test_rejects_missing_or_ambiguous_local_lock_package(self):
        lock = "src-tauri/Cargo.lock"
        app = '[[package]]\nname = "tokpulse"\nversion = "0.2.6"\n'
        for text in [app + 'source = "registry+https://example.invalid/index"\n', app * 2]:
            with self.subTest(text=text):
                self.write(lock, text)
                with self.assertRaisesRegex(ValueError, "Cargo.lock.*exactly one local"):
                    validate_versions(self.root, "v0.2.6")


if __name__ == "__main__":
    unittest.main()
