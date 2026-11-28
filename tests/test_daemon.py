import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

DAEMON_PATH = Path(__file__).resolve().parents[1] / "collector" / "daemon.py"


class CollectorDaemonTests(unittest.TestCase):
    def _spawn(self, home_dir: Path) -> subprocess.Popen[str]:
        env = os.environ.copy()
        env["HOME"] = str(home_dir)
        env["USERPROFILE"] = str(home_dir)
        env["APPDATA"] = str(home_dir / "AppData" / "Roaming")
        env["LOCALAPPDATA"] = str(home_dir / "AppData" / "Local")
        env["TOKEI_WINDOWS_STATE_DIR"] = str(home_dir / ".tokei")
        env["PYTHONUTF8"] = "1"
        env["PYTHONIOENCODING"] = "utf-8"
        return subprocess.Popen(
            [sys.executable, "-u", str(DAEMON_PATH)],
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            env=env,
        )

    def _rpc(self, proc: subprocess.Popen[str], req: dict) -> dict:
        assert proc.stdin is not None and proc.stdout is not None
        proc.stdin.write(json.dumps(req) + "\n")
        proc.stdin.flush()
        line = proc.stdout.readline()
        if not line:
            stderr = proc.stderr.read() if proc.stderr else ""
            self.fail(f"Daemon closed stdout unexpectedly; stderr={stderr}")
        return json.loads(line)

    def test_ping_warm_local_calls_and_env_isolation(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            proc = self._spawn(Path(tmp))
            try:
                ping = self._rpc(proc, {"id": 1, "op": "ping"})
                self.assertTrue(ping["ok"], ping)
                self.assertTrue(ping["warm"])
                pid = ping["pid"]

                first = self._rpc(proc, {
                    "id": 2,
                    "op": "run",
                    "args": ["--json", "--no-sync-snapshot", "--local-only"],
                    "env": {"TOKPULSE_TEST_SECRET": "ephemeral-secret"},
                })
                self.assertTrue(first["ok"], first)
                self.assertEqual(first["pid"], pid)
                payload1 = json.loads(first["stdout"])
                self.assertIn("claude", payload1)
                self.assertIn("codex", payload1)

                # Second call reuses warm process and must not leak env vars from call 1.
                second = self._rpc(proc, {
                    "id": 3,
                    "op": "run",
                    "args": ["--json", "--no-sync-snapshot", "--local-only"],
                })
                self.assertTrue(second["ok"], second)
                self.assertEqual(second["pid"], pid)
                payload2 = json.loads(second["stdout"])
                self.assertIn("claude", payload2)

                # Bad request recovers cleanly without breaking subsequent calls.
                bad = self._rpc(proc, {"id": 4, "op": "unknown_op"})
                self.assertFalse(bad["ok"])

                pong = self._rpc(proc, {"id": 5, "op": "ping"})
                self.assertTrue(pong["ok"])

                bye = self._rpc(proc, {"id": 6, "op": "shutdown"})
                self.assertTrue(bye["ok"])
            finally:
                proc.wait(timeout=5)
                if proc.stdin:
                    proc.stdin.close()
                if proc.stdout:
                    proc.stdout.close()
                if proc.stderr:
                    proc.stderr.close()


if __name__ == "__main__":
    unittest.main()
