import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tests.test_daemon import _load_collector_module


def summary(remaining):
    bucket = {"window": "weekly"}
    if remaining is not None:
        bucket["remainingFraction"] = remaining
    return {"groups": [{"displayName": "Gemini", "buckets": [bucket]}]}


class AntigravityQuotaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = _load_collector_module()

    def setUp(self):
        self.mod._ag_failures = self.mod._ag_retry_at = 0
        self.directory = self.enterContext(tempfile.TemporaryDirectory())
        self.log = Path(self.directory) / "diagnostics.json"
        self.enterContext(patch.object(self.mod, "_ANTIGRAVITY_DIAGNOSTICS", str(self.log)))
        self.enterContext(patch.object(self.mod, "_provider_quota_enabled", return_value=True))
        def replace(name, **kwargs):
            mock = patch.object(self.mod, name, **kwargs)
            self.addCleanup(mock.stop)
            return mock.start()

        self.processes = replace("_antigravity_running_processes", return_value=[{"pid": 1}])
        replace("_antigravity_endpoints", side_effect=lambda proc: [proc["pid"]])
        self.original_request = self.mod._antigravity_request
        self.request = replace("_antigravity_request")
        self.cache = replace("_cached_provider_quota", return_value=None)
        self.save = replace("_save_provider_quota_cache")

    def test_unknown_readings_are_not_cached_but_zero_is_valid(self):
        self.request.side_effect = [summary(None), summary(0), {}]
        self.assertEqual(self.mod.fetch_antigravity_quota(), {"failure": "empty"})
        self.save.assert_not_called()
        result = self.mod.fetch_antigravity_quota()
        self.assertTrue(result["available"])
        self.assertEqual(result["windows"][0]["used_pct"], 100)
        self.assertFalse(result["windows"][1]["usage_known"])
        self.save.assert_called_once()

    def test_placeholder_only_legacy_cache_does_not_block_recovery(self):
        old = self.mod._normalize_antigravity_quota_summary(summary(None))
        self.cache.return_value = {**old, "available": True}
        self.request.side_effect = [summary(0.25), {}]
        result = self.mod.fetch_antigravity_quota()
        self.assertEqual(result["windows"][0]["used_pct"], 75)
        self.save.assert_called_once()

    def test_live_instance_precedes_stale_fallback(self):
        self.processes.return_value.append({"pid": 2})
        stale = self.mod._normalize_antigravity_quota_summary(summary(0.2))
        self.cache.side_effect = [None, {**stale, "account": "one", "stale": True}, None]
        self.request.side_effect = [TimeoutError(), summary(0.5), {}]
        result = self.mod.fetch_antigravity_quota()
        self.assertFalse(result["stale"])
        self.assertEqual(result["windows"][0]["used_pct"], 50)

    def test_failure_keeps_stale_status_without_writing_a_new_reading(self):
        stale = self.mod._normalize_antigravity_quota_summary(summary(0.2))
        self.cache.side_effect = [None, {**stale, "account": "one", "stale": True}]
        self.request.side_effect = [TimeoutError(), {"email": "one"}]
        result = self.mod.scan_antigravity_quota()
        self.assertTrue(result["stale"])
        self.assertTrue(result["account_verified"])
        self.assertEqual(result["retry_after"], 4)
        self.save.assert_not_called()

    def test_account_change_or_unknown_identity_suppresses_old_numbers(self):
        stale = self.mod._normalize_antigravity_quota_summary(summary(0.2))
        for status in [{"email": "two"}, {}, TimeoutError()]:
            self.mod._ag_retry_at = 0
            self.cache.side_effect = [None, {**stale, "account": "one", "stale": True}]
            self.request.side_effect = [TimeoutError("private message"), status]
            with patch.object(self.mod, "_latest_cached_provider_quota", return_value=stale):
                result = self.mod.scan_antigravity_quota()
            self.assertEqual(result["known_windows"], ["antigravity-gemini-weekly"])
            self.assertNotIn("windows", result)
            self.assertNotIn("account", result)
        self.assertNotIn("private", self.log.read_text())

    def test_one_short_retry_then_backoff_and_recovery(self):
        fresh = self.mod._normalize_antigravity_quota_summary(summary(0.2))
        with patch.object(self.mod, "_latest_cached_provider_quota", return_value=fresh), \
             patch.object(self.mod, "fetch_antigravity_quota", side_effect=[{}, {}, fresh]) as scan, \
             patch.object(self.mod._time, "monotonic", return_value=100) as clock:
            self.assertEqual(self.mod.scan_antigravity_quota()["retry_after"], 4)
            clock.return_value = 101
            self.assertEqual(self.mod.scan_antigravity_quota()["retry_after"], 3)
            self.assertEqual(scan.call_count, 1)
            clock.return_value = 104
            self.assertNotIn("retry_after", self.mod.scan_antigravity_quota())
            clock.return_value = 129
            self.assertEqual(self.mod.scan_antigravity_quota()["failure"], "waiting")
            self.assertEqual(scan.call_count, 2)
            clock.return_value = 135
            self.assertEqual(self.mod.scan_antigravity_quota(), fresh)
            self.assertEqual(self.mod._ag_failures, 0)
        self.assertEqual(json.loads(self.log.read_text())[-1]["kind"], "recovered")

    def test_diagnostics_are_bounded_and_contain_only_failure_metadata(self):
        for n in range(25):
            self.mod._ag_diagnostic("timeout", n)
        rows = json.loads(self.log.read_text())
        self.assertEqual(len(rows), 16)
        self.assertEqual(set(rows[-1]), {"kind", "ms", "at"})
        self.assertEqual(rows[-1]["ms"], 24)

    def test_missing_service_shortens_negative_cache_only_after_a_recent_reading(self):
        previous = self.mod._normalize_antigravity_quota_summary(summary(0.25))
        self.processes.return_value = []
        with patch.object(self.mod, "_latest_cached_provider_quota", return_value=None) as cached, \
             patch.object(self.mod, "ANTIGRAVITY_SCAN_CACHE", str(Path(self.directory) / "miss.json")):
            self.mod._record_antigravity_scan(False, now_epoch=100)
            self.assertEqual(self.mod.scan_antigravity_quota(), {})
            self.assertFalse(self.log.exists())
            self.assertTrue(self.mod._antigravity_scan_recently_empty(105))
            cached.return_value = previous
            missing = self.mod.scan_antigravity_quota()
            self.assertEqual(missing["failure"], "no_service")
            self.assertTrue(self.mod._antigravity_scan_recently_empty(103))
            self.assertFalse(self.mod._antigravity_scan_recently_empty(104))
            self.assertEqual(missing["known_windows"], ["antigravity-gemini-weekly"])

    def test_new_service_registration_bypasses_negative_cache_and_retry_delay(self):
        directory = Path(self.directory)
        daemon = directory / "daemon"
        fresh = self.mod._normalize_antigravity_quota_summary(summary(0.4))
        with patch.object(self.mod, "ANTIGRAVITY_DAEMON_DIRS", [str(daemon)]), \
             patch.object(self.mod, "ANTIGRAVITY_SCAN_CACHE", str(directory / "miss.json")), \
             patch.object(self.mod, "fetch_antigravity_quota", return_value=fresh):
            self.mod._record_antigravity_scan(False, now_epoch=100)
            self.assertTrue(self.mod._antigravity_scan_recently_empty(102))
            daemon.mkdir()
            self.assertFalse(self.mod._antigravity_scan_recently_empty(102))
            self.mod._ag_retry_at = self.mod._time.monotonic() + 90
            self.assertEqual(self.mod.scan_antigravity_quota(), fresh)

    def test_only_targeted_summary_has_extended_timeout(self):
        with patch.object(self.mod, "_provider_json_request") as request:
            for args, method, timeout in [
                (["--json"], "RetrieveUserQuotaSummary", 2),
                (["--antigravity-only"], "GetUserStatus", 2),
                (["--antigravity-only"], "RetrieveUserQuotaSummary", 6),
            ]:
                with patch.object(self.mod.sys, "argv", ["collector", *args]):
                    self.original_request(("https", 1234, None, False), "/" + method, {})
                    self.assertEqual(request.call_args.kwargs["timeout"], timeout)

    def test_targeted_retry_does_not_recompute_other_providers(self):
        fresh = self.mod._normalize_antigravity_quota_summary(summary(0.5))
        with patch.object(self.mod, "scan_antigravity_quota", return_value=fresh), \
             patch.object(self.mod, "compute", side_effect=AssertionError("unexpected full scan")), \
             patch.object(self.mod, "_record_local_quota_readings") as record, \
             patch("builtins.print") as output:
            self.mod.main_antigravity()
            record.assert_called_once_with({"antigravity": fresh})
            self.assertEqual(json.loads(output.call_args.args[0]), fresh)

    def test_disabled_provider_never_reads_cache_or_queries_processes(self):
        with patch.object(self.mod, "_provider_quota_enabled", return_value=False):
            self.assertEqual(self.mod.scan_antigravity_quota(), {})
        self.processes.assert_not_called()
        self.cache.assert_not_called()
        self.request.assert_not_called()
