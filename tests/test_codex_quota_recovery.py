import json
import os
import ssl
import sys
import tempfile
import time
import unittest
from contextlib import ExitStack
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError, URLError

from tests.bench_codex_scan import COLLECTOR, isolated_env, load_collector, token_record


class CodexQuotaRecoveryTests(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        self.home = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        stack.enter_context(isolated_env(self.home))
        stack.enter_context(patch.object(sys, "argv", ["test", "--json", "--no-sync-snapshot"]))
        self.mod = load_collector(COLLECTOR, "quota_recovery")
        self.auth = Path(self.mod.CODEX_AUTH)
        self.auth.parent.mkdir(parents=True)
        self.cache = Path(self.mod.CODEX_QUOTA_CACHE)
        self.network = stack.enter_context(patch("urllib.request.urlopen"))
        opener = MagicMock()
        opener.open.side_effect = lambda req, timeout=None: self.network(req, timeout=timeout)
        stack.enter_context(patch.object(self.mod, "_no_redirect_opener", return_value=opener))
        stack.enter_context(patch.object(self.mod, "_https_ssl_context", return_value=None))
        self.network.return_value = self.response()
        self.sign_in()

    def sign_in(self, account="first", **fields):
        self.auth.write_text(json.dumps({
            "auth_mode": "chatgpt", "tokens": {"access_token": "fixture", "account_id": account}, **fields,
        }))

    def response(self):
        result = MagicMock()
        result.__enter__.return_value = result
        result.geturl.return_value = self.mod._CODEX_USAGE_URL
        result.read.return_value = json.dumps({"rate_limit": {"primary_window": {
            "used_percent": 17, "limit_window_seconds": 604800, "reset_after_seconds": 80000,
        }}}).encode()
        return result

    def scan(self, **kwargs):
        return self.mod.scan_codex(self.mod.range_bounds(), {}, **kwargs)

    def age_failure(self, age):
        state = json.loads(self.cache.read_text())
        state["last_failure_at"] = time.time() - age
        self.cache.write_text(json.dumps(state))

    def test_unrelated_api_key_does_not_hide_codex_subscription_or_local_usage(self):
        os.environ["OPENAI_API_KEY"] = "synthetic-key"
        sessions = Path(self.mod.CODEX_DIR)
        sessions.mkdir()
        (sessions / "rollout-api.jsonl").write_text(token_record(datetime.now(timezone.utc), 160, used=95))
        data = self.scan()
        self.assertEqual(data["ranges"]["today"]["in"], 160)
        quota = self.mod._codex_quota_values(data["limits"])
        self.assertIsNone(quota["p5"])
        self.assertEqual(quota["pw"], 17)
        request = self.network.call_args.args[0]
        self.assertEqual(request.full_url, self.mod._CODEX_USAGE_URL)
        self.assertNotIn("synthetic-key", str(request.header_items()))
        self.assertEqual(self.scan(local_only=True)["limits"]["primary"]["used_percent"], 95)
        self.network.assert_called_once()

    def test_api_only_and_unknown_provider_do_not_reuse_login_or_quota(self):
        self.assertIsNotNone(self.scan()["limits"])
        self.auth.write_text(json.dumps({"OPENAI_API_KEY": "synthetic-key"}))
        result = self.scan()
        self.assertEqual(result["quota_failure"], "api_key")
        self.assertIsNone(result["limits"])
        self.assertEqual(self.mod.fetch_codex_reset_cards(), {})
        Path(self.mod.CODEX_CONFIG).write_text('model_provider = "alternate"')
        self.sign_in()
        self.assertEqual(self.scan()["quota_failure"], "custom_provider")
        self.network.assert_called_once()

    def test_explicit_api_key_mode_ignores_leftover_subscription_for_both_queries(self):
        self.sign_in(auth_mode="apikey")
        self.assertEqual(self.scan()["quota_failure"], "api_key")
        self.assertEqual(self.mod.fetch_codex_reset_cards(), {})
        self.network.assert_not_called()

    def test_unusable_cache_is_replaced_and_one_bad_window_does_not_break_the_other(self):
        self.scan()
        state = json.loads(self.cache.read_text())
        state["limits"]["primary"]["resets_at"] = "invalid"
        self.cache.write_text(json.dumps(state))
        self.network.return_value.read.return_value = json.dumps({"rate_limit": {
            "primary_window": {"used_percent": "NaN", "reset_at": "invalid"},
            "secondary_window": {"used_percent": 0, "limit_window_seconds": 604800},
        }}).encode()
        current = self.scan()
        self.assertEqual(self.network.call_count, 2)
        self.assertIsNone(current["limits"]["primary"])
        self.assertEqual(self.mod._codex_quota_values(current["limits"])["pw"], 0)
        self.assertIsNone(self.mod._codex_quota_values(state["limits"])["pw"])
        self.assertIsNone(self.mod._window_from_codex_live({"used_percent": "NaN"}))
        self.assertIsNone(self.mod._window_from_codex_live({"used_percent": True}))

    def test_older_python_does_not_treat_inactive_profile_as_default(self):
        Path(self.mod.CODEX_CONFIG).write_text('[profiles.alternate]\nmodel_provider = "alternate"')
        with patch.dict(sys.modules, {"tomllib": None}):
            self.assertFalse(self.mod._codex_is_custom_provider())
            self.assertIsNotNone(self.scan()["limits"])

    def test_switching_accounts_never_reuses_the_other_accounts_cache(self):
        self.assertIsNotNone(self.scan()["limits"])
        self.sign_in("second")
        self.network.side_effect = TimeoutError("private detail")
        result = self.scan()
        self.assertIsNone(result["limits"])
        self.assertEqual(result["quota_failure"], "network")
        self.assertNotIn("private detail", self.cache.read_text())
        self.sign_in("third")
        self.network.side_effect = None
        self.assertIsNotNone(self.scan()["limits"])

    def test_transient_failure_backs_off_then_allows_interactive_recovery(self):
        self.network.side_effect = [URLError(TimeoutError()), self.response()]
        self.assertEqual(self.scan()["quota_failure"], "network")
        self.age_failure(20)
        self.assertEqual(self.scan()["quota_failure"], "network")
        self.network.assert_called_once()
        sys.argv.append("--fresh-quotas")
        self.assertIsNotNone(self.scan()["limits"])
        self.assertNotIn("last_failure_at", json.loads(self.cache.read_text()))

    def test_background_retry_reuses_the_original_timestamp_then_recovers(self):
        reading, _ = self.mod.fetch_codex_live_limits()
        state = json.loads(self.cache.read_text())
        state["fetched_at"] = reading[2] - 100
        self.cache.write_text(json.dumps(state))
        self.network.side_effect = [TimeoutError(), self.response()]
        previous, reason = self.mod.fetch_codex_live_limits()
        self.assertEqual(reason, "network")
        self.assertEqual(previous[2], state["fetched_at"])
        self.age_failure(50)
        fresh, reason = self.mod.fetch_codex_live_limits()
        self.assertIsNone(reason)
        self.assertGreater(fresh[2], previous[2])
        self.assertEqual(self.network.call_count, 3)

    def test_incomplete_response_never_replaces_a_valid_quota(self):
        self.network.return_value.read.return_value = json.dumps({
            "rate_limit": {"primary_window": {"limit_window_seconds": 604800}},
        }).encode()
        result = self.scan()
        self.assertIsNone(result["limits"])
        self.assertEqual(result["quota_failure"], "response")
        self.assertNotIn("quota_failure", self.mod._sync_safe_usage_payload({"codex": result})["codex"])

    def test_rate_limit_and_sign_in_failures_are_not_hammered(self):
        sys.argv.append("--fresh-quotas")
        for code, reason in [(401, "auth_rejected"), (403, "forbidden"), (429, "rate_limited")]:
            self.sign_in(str(code))
            self.network.reset_mock()
            self.network.side_effect = HTTPError("https://example.invalid", code, "detail", {}, None)
            self.assertEqual(self.scan()["quota_failure"], reason)
            self.age_failure(120)
            self.assertEqual(self.scan()["quota_failure"], reason)
            self.network.assert_called_once()
        self.assertEqual(self.mod._codex_failure_kind(URLError(ssl.SSLError())), "tls")

    def test_local_failure_does_not_block_remote_and_cache_failure_does_not_drop_success(self):
        errors = {}
        with patch.object(self.mod, "_scan_codex_local", side_effect=ValueError()), \
             patch.object(self.mod, "_atomic_write_json", side_effect=PermissionError()):
            data = self.scan(errors=errors)
        self.assertIn("codex", errors)
        self.assertEqual(self.mod._codex_quota_values(data["limits"])["pw"], 17)
        self.assertIsNone(data["quota_failure"])

    def test_codex_home_resolves_login_and_sessions_together(self):
        root = self.home / "custom"
        with patch.dict(os.environ, {"CODEX_HOME": str(root)}):
            mod = load_collector(COLLECTOR, "quota_home")
            self.assertEqual(Path(mod.CODEX_AUTH), root / "auth.json")
            self.assertEqual(Path(mod.CODEX_CONFIG), root / "config.toml")
            self.assertEqual(Path(mod.CODEX_DIR), root / "sessions")
            self.assertEqual(Path(mod.CODEX_ARCHIVED_DIR), root / "archived_sessions")
            self.assertEqual(mod.fetch_codex_live_limits(), (None, "no_auth"))
        self.network.assert_not_called()
