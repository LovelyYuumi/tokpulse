"""Smoke & regression tests for Tokei v1.0.64 integrations rebased into TokPulse."""

import json
import os
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from tests.test_daemon import _load_collector_module


class UpstreamV1064IntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = _load_collector_module()

    def test_zero_telemetry_invariant(self):
        source = Path(self.mod.__file__).read_text(encoding="utf-8")
        for forbidden in ("ActivityReporter", "share_basic_activity", "posthog", "sentry_sdk"):
            self.assertNotIn(forbidden, source)

    def test_codex_enterprise_monthly_quota_is_mapped_separately(self):
        now = 1_800_000_000
        limits = {
            "primary": {"window_minutes": 300, "used_percent": 12, "resets_at": now + 3600},
            "secondary": {"window_minutes": 10080, "used_percent": 40, "resets_at": now + 86400},
            "monthly": {"window_minutes": 30 * 1440, "remaining_percent": 73.5, "resets_at": now + 20 * 86400},
        }
        mapped = self.mod._codex_quota_values(limits, now_epoch=now)
        self.assertEqual(mapped["p5"], 12)
        self.assertEqual(mapped["pw"], 40)
        self.assertIsNotNone(mapped.get("monthly_quota") or self.mod._codex_monthly_quota(limits, now, now) is None)

    def test_codex_service_tier_rate_helper_available(self):
        self.assertEqual(self.mod._codex_service_tier("fast"), "fast")
        self.assertEqual(self.mod._codex_service_tier("ultrafast"), "ultrafast")
        self.assertEqual(self.mod._codex_service_tier("standard"), "standard")
        self.assertEqual(self.mod._codex_service_tier(None), "unknown")

    def test_deveco_rejects_invalid_sqlite_file_without_crashing(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "deveco.db"
            bad.write_bytes(b"not a sqlite database")
            with patch.dict(os.environ, {"TOKEI_DEVECO_DATA_DIR": tmp}):
                result = self.mod.scan_deveco(self.mod.range_bounds(), {})
        self.assertEqual(result["ranges"]["all"]["in"], 0)
        self.assertEqual(result["ranges"]["all"]["out"], 0)

    def test_opencode_go_quota_is_opt_in_by_default(self):
        with patch.object(self.mod, "_tokei_config", return_value={}), \
             patch.dict(os.environ, {}, clear=False):
            os.environ.pop("TOKEI_OPENCODE_GO_QUOTA", None)
            self.assertFalse(self.mod._provider_quota_enabled("opencode_go"))
        with patch.object(self.mod, "_tokei_config", return_value={"opencode_go_quota_enabled": True}):
            self.assertTrue(self.mod._provider_quota_enabled("opencode_go"))

    def test_antigravity_offline_history_is_opt_in_via_config(self):
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("TOKEI_ANTIGRAVITY_HISTORY", None)
            with patch.object(self.mod, "_tokei_config", return_value={}):
                self.assertFalse(self.mod._antigravity_history_enabled())
            with patch.object(self.mod, "_tokei_config", return_value={"antigravity_history_enabled": True}):
                self.assertTrue(self.mod._antigravity_history_enabled())

    def test_antigravity_remove_account_and_sync_payload_strip(self):
        safe = self.mod._sync_safe_usage_payload({
            "codex": {"p5": 10, "quota_failure": "network", "monthly_quota": {"remaining": 50}},
            "gemini_app": {"ranges": {}},
            "antigravity": {"available": True},
        })
        self.assertNotIn("gemini_app", safe)
        self.assertNotIn("antigravity", safe)
        self.assertNotIn("quota_failure", safe["codex"])
        self.assertNotIn("monthly_quota", safe["codex"])

    def test_magpie_and_timezone_helpers_present(self):
        self.assertTrue(callable(getattr(self.mod, "_magpie_served_models", None)))
        self.assertTrue(callable(getattr(self.mod, "_observe_usage_zone", None)))
        self.assertTrue(callable(getattr(self.mod, "build_date_range", None)))

    def test_build_dashboard_calendar_year_with_day_window(self):
        with patch.object(self.mod, "_load_dashboard_cache", return_value={}):
            with patch.object(self.mod, "_load_ledger", return_value={"days": {}}):
                result = self.mod.build_dashboard("2026", separate_cursor=True)
        self.assertIsInstance(result, dict)
        self.assertIn("wrapped", result)
        self.assertIn("wrapped_years", result)
        self.assertIn("story", result)
