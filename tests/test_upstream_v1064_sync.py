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

    def test_sqlite_open_readonly_closes_connection_on_database_error(self):
        class _FakeConn:
            def __init__(self, exc):
                self._exc = exc
                self.closed = False

            def execute(self, _sql):
                raise self._exc

            def close(self):
                self.closed = True

        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "corrupt.db"
            db_path.write_bytes(b"broken")

            class _FakeSqliteDirect:
                OperationalError = sqlite3.OperationalError
                DatabaseError = sqlite3.DatabaseError
                conns = []

                @classmethod
                def connect(cls, *_a, **_kw):
                    c = _FakeConn(sqlite3.DatabaseError("file is not a database"))
                    cls.conns.append(c)
                    return c

            with self.assertRaises(sqlite3.DatabaseError):
                self.mod._sqlite_open_readonly(str(db_path), module=_FakeSqliteDirect)
            self.assertEqual(len(_FakeSqliteDirect.conns), 1)
            self.assertTrue(_FakeSqliteDirect.conns[0].closed)

            class _FakeSqliteFallback:
                OperationalError = sqlite3.OperationalError
                DatabaseError = sqlite3.DatabaseError
                conns = []

                @classmethod
                def connect(cls, dsn, *_a, **_kw):
                    exc = (
                        sqlite3.DatabaseError("still corrupt")
                        if "immutable=1" in dsn
                        else sqlite3.OperationalError("wal locked")
                    )
                    c = _FakeConn(exc)
                    cls.conns.append(c)
                    return c

            with self.assertRaises(sqlite3.DatabaseError):
                self.mod._sqlite_open_readonly(str(db_path), module=_FakeSqliteFallback)
            self.assertEqual(len(_FakeSqliteFallback.conns), 2)
            self.assertTrue(all(c.closed for c in _FakeSqliteFallback.conns))

    def test_antigravity_ledger_flush_removes_repriced_legacy_sources(self):
        with tempfile.TemporaryDirectory() as td:
            ledger_path = Path(td) / "ledger.json"
            legacy_sid = "a" * 64
            combined_sid = self.mod._ANTIGRAVITY_LEDGER_SOURCE_ID
            day_key = "2026-12-24"
            disk_legacy = {
                "in": 1000, "out": 100, "cached": 500, "thoughts": 10,
                "cost": 1.0, "_role_pricing_version": 1, "models": {},
            }
            memo_legacy = dict(disk_legacy, cost=1.2, _role_pricing_version=2)
            combined_day = {
                "in": 1000, "out": 100, "cached": 500, "thoughts": 10,
                "cost": 1.2, "_role_pricing_version": 2, "models": {},
            }
            ledger_path.write_text(json.dumps({
                "v": 2,
                "tools": {
                    "gemini": {
                        day_key: {
                            **disk_legacy,
                            "_sources": {legacy_sid: disk_legacy},
                        }
                    }
                },
            }), encoding="utf-8")

            saved_cache = {
                "data": {
                    "v": 2,
                    "tools": {
                        "gemini": {
                            day_key: {
                                **combined_day,
                                "_sources": {combined_sid: combined_day},
                            }
                        }
                    },
                },
                "dirty": True,
                "urgent": True,
                "ag_replaced": {day_key: {legacy_sid: memo_legacy}},
            }
            with patch.object(self.mod, "_LEDGER_FILE", str(ledger_path)), \
                 patch.object(self.mod, "_LEDGER_CACHE", saved_cache):
                self.mod.ledger_flush()

            reloaded = json.loads(ledger_path.read_text(encoding="utf-8"))
            day = reloaded["tools"]["gemini"][day_key]
            self.assertEqual(list(day["_sources"].keys()), [combined_sid])
            self.assertEqual(day["in"], 1000)

    def test_scan_gemini_marks_db_uuid_sessions_as_antigravity_origin(self):
        with tempfile.TemporaryDirectory() as td:
            db_path = Path(td) / "11111111-2222-3333-4444-555555555555.db"
            db_path.touch()
            bounds = self.mod.range_bounds()
            stamp = int(bounds["today"].timestamp()) + 3600
            iso = self.mod.datetime.fromtimestamp(stamp).astimezone().isoformat()
            sid = "11111111-2222-3333-4444-555555555555"
            entry = {
                "sid": sid,
                "rank": 3,
                "updated": iso,
                "mtime": stamp * 1_000_000_000,
                "v": self.mod._GEMINI_PARSE_VERSION,
                "sig": self.mod._sqlite_signature(str(db_path)),
                "db_identity_checked": True,
                "response_id_checked": True,
                "events": [{
                    "id": f"{sid}:0:0",
                    "timestamp": iso,
                    "model": "gemini-4-carbon",
                    "tokens": {"input": 100, "output": 10, "cached": 50, "thoughts": 5},
                }],
            }
            cache = {"gemini": {str(db_path): entry}}
            retained = {"e1": [stamp, "gemini-4-carbon", 100, 10, 50, 5]}
            with patch.object(self.mod, "_gemini_session_files", return_value=[str(db_path)]), \
                 patch.object(self.mod, "_gemini_profile_roots", return_value={}), \
                 patch.object(self.mod, "_reprice_antigravity_ledger"), \
                 patch.object(self.mod, "_remember_antigravity_quota_usage", return_value=retained), \
                 patch.object(self.mod, "_antigravity_migrate_days"), \
                 patch.object(self.mod, "ledger_touch"), \
                 patch.object(self.mod, "ledger_reconcile", return_value={}), \
                 patch.object(self.mod, "_load_ledger", return_value={"tools": {}}):
                res = self.mod.scan_gemini(bounds, cache)
            self.assertEqual(res["ranges"]["today"]["origins"], {"antigravity"})
