import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class WindowsInstallerTests(unittest.TestCase):
    def test_readme_command(self):
        commands = []
        for readme in ("README.md", "README.en.md"):
            text = (ROOT / readme).read_text(encoding="utf-8")
            command, = re.findall(r"```powershell\n([^\n]+)\n```", text)
            commands.append(command)
        self.assertEqual(commands[0], commands[1])
        self.assertIn("https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-windows.ps1", commands[0])

    def test_installer_with_mock_downloads(self):
        shells = [path for name in ("powershell", "pwsh") if (path := shutil.which(name))]
        if not shells:
            self.skipTest("PowerShell unavailable")
        script = "& ([scriptblock]::Create((Get-Content -Raw -LiteralPath ./tests/windows-installer.ps1)))"
        for shell in shells:
            with self.subTest(shell=shell):
                subprocess.run(
                    [shell, "-NoProfile", "-NonInteractive", "-Command", script],
                    cwd=ROOT, timeout=45, check=True,
                )
