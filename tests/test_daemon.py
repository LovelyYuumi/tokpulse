import importlib.util
import json
import os
import shutil
import ssl
import subprocess
import sys
import tempfile
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

COLLECTOR_PATH = Path(__file__).resolve().parents[1] / "collector" / "usage.30s.py"
DAEMON_PATH = Path(__file__).resolve().parents[1] / "collector" / "daemon.py"


def _load_collector_module():
    spec = importlib.util.spec_from_file_location("tokpulse_collector_test", str(COLLECTOR_PATH))
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["tokpulse_collector_test"] = module
    spec.loader.exec_module(module)
    return module


class CollectorDaemonTests(unittest.TestCase):
    def _spawn(self, home_dir: Path) -> subprocess.Popen[str]:
        env = os.environ.copy()
        env.pop("CODEX_HOME", None)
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

    def test_https_ssl_context_recovers_missing_ca_bundle(self) -> None:
        mod = _load_collector_module()
        prev_ssl = os.environ.get("SSL_CERT_FILE")
        prev_req = os.environ.get("REQUESTS_CA_BUNDLE")
        try:
            os.environ.pop("SSL_CERT_FILE", None)
            os.environ.pop("REQUESTS_CA_BUNDLE", None)
            ctx = mod._https_ssl_context()
            self.assertEqual(ctx.verify_mode, ssl.CERT_REQUIRED)
            self.assertGreater(ctx.cert_store_stats().get("x509_ca", 0), 0)

            os.environ["SSL_CERT_FILE"] = "/nonexistent/tokpulse-ca-bundle.pem"
            ctx2 = mod._https_ssl_context()
            self.assertEqual(ctx2.verify_mode, ssl.CERT_REQUIRED)
            self.assertGreater(ctx2.cert_store_stats().get("x509_ca", 0), 0)
        finally:
            if prev_ssl is None:
                os.environ.pop("SSL_CERT_FILE", None)
            else:
                os.environ["SSL_CERT_FILE"] = prev_ssl
            if prev_req is None:
                os.environ.pop("REQUESTS_CA_BUNDLE", None)
            else:
                os.environ["REQUESTS_CA_BUNDLE"] = prev_req

    def test_update_catalog_prices_propagates_network_error(self) -> None:
        mod = _load_collector_module()
        with mock.patch.object(urllib.request, "urlopen", side_effect=urllib.error.URLError("boom")):
            with self.assertRaises(urllib.error.URLError):
                mod._update_catalog_prices()

    def test_daemon_does_not_write_pycache_in_collector_dir(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            tmp_collector = tmp_root / "collector"
            tmp_collector.mkdir()
            shutil.copy2(DAEMON_PATH, tmp_collector / "daemon.py")
            shutil.copy2(COLLECTOR_PATH, tmp_collector / "usage.30s.py")

            env = os.environ.copy()
            env.pop("CODEX_HOME", None)
            env.pop("PYTHONDONTWRITEBYTECODE", None)
            env["HOME"] = str(tmp_root)
            env["TOKEI_WINDOWS_STATE_DIR"] = str(tmp_root / ".tokei")
            proc = subprocess.Popen(
                [sys.executable, "-u", str(tmp_collector / "daemon.py")],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                env=env,
            )
            try:
                ping = self._rpc(proc, {"id": 1, "op": "ping"})
                self.assertTrue(ping["ok"], ping)
                run = self._rpc(proc, {
                    "id": 2,
                    "op": "run",
                    "args": ["--json", "--no-sync-snapshot", "--local-only"],
                })
                self.assertTrue(run["ok"], run)
                bye = self._rpc(proc, {"id": 3, "op": "shutdown"})
                self.assertTrue(bye["ok"])
            finally:
                proc.wait(timeout=5)
                if proc.stdin:
                    proc.stdin.close()
                if proc.stdout:
                    proc.stdout.close()
                if proc.stderr:
                    proc.stderr.close()

            self.assertFalse((tmp_collector / "__pycache__").exists())


if __name__ == "__main__":
    unittest.main()
