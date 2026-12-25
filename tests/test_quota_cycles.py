import time
import unittest
from datetime import datetime, timezone
from unittest.mock import patch

from tests.test_daemon import _load_collector_module


class QuotaCycleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = _load_collector_module()

    def test_interactive_quota_check_shortens_only_desktop_cache(self):
        for flags, expected in (([], 300), (["--no-sync-snapshot"], 50),
                                (["--no-sync-snapshot", "--fresh-quotas"], 15)):
            with patch.object(self.mod.sys, "argv", ["collector", "--json", *flags]):
                self.assertEqual(self.mod._desktop_quota_ttl(300), expected)

    def test_codex_and_antigravity_recheck_across_reset_and_clock_changes(self):
        now = 1_800_000_000
        for age, reset, used, valid in [
            (9, now + 90, 40, True), (9, now, 40, False),
            (51, now + 90, 40, False), (51, now + 90, 100, False),
            (-1, now + 90, 40, False),
        ]:
            codex = {"fetched_at": now - age, "limits": {"primary": {"resets_at": reset, "used_percent": used}}}
            ag = {"providers": {"antigravity": {"marker": "test", "fetched_at": now - age,
                  "quota": {"windows": [{"used_pct": used, "reset": reset}]}}}}
            with self.subTest(age=age, reset=reset, used=used), patch.object(self.mod, "_load_json", side_effect=[codex, ag]):
                self.assertEqual(bool(self.mod._cached_codex_live_limits(50, now_epoch=now)), valid)
                self.assertEqual(bool(self.mod._cached_provider_quota("antigravity", "test", 50, now_epoch=now)), valid)

    def test_newer_log_from_old_week_cannot_override_a_fresh_early_reset(self):
        now = 1800000000

        def limits(reset):
            return {"primary": {"window_minutes": 10080, "used_percent": 3, "resets_at": reset}}

        active = limits(now + 600000)
        old = limits(now + 460000)
        stamp = datetime.fromtimestamp(now - 1, timezone.utc).isoformat()
        prefer_live = self.mod._codex_prefer_live_limits
        self.assertTrue(prefer_live(active, now - 60, old, stamp, now))
        self.assertFalse(prefer_live(active, now - 301, old, stamp, now))
        self.assertFalse(prefer_live(active, now - 60, limits(now + 599999), stamp, now))
        self.assertFalse(prefer_live(old, now - 60, active, stamp, now))
        self.assertTrue(prefer_live(active, now, old, stamp, now))

    def test_history_peak_reconciliation_ignores_foreign_resets(self):
        now = 1800000000
        end = now + 7 * 86400 - 600
        anchors = {"codex": [{"reset": end, "max_used": 2, "last_seen": now - 180}]}
        samples = [
            {"timestamp": now - 540, "codexWeekRemaining": 57,
             "quotaResets": {"codex:codex-week": end - 86400}},
            {"timestamp": now - 60, "codexWeekRemaining": 97,
             "quotaResets": {"codex:codex-week": end + 1}},
        ]
        with patch.object(self.mod, "_load_quota_history_points", return_value=samples):
            self.assertTrue(self.mod._reconcile_quota_anchor_peaks(anchors, anchors, now))
            self.assertEqual(anchors["codex"][0]["max_used"], 3)
            samples.append({"timestamp": now, "codexWeekRemaining": 96})
            self.assertTrue(self.mod._reconcile_quota_anchor_peaks(anchors, anchors, now))
            self.assertEqual(anchors["codex"][0]["max_used"], 4)

    def test_current_cycle_uses_matching_reading_instead_of_a_polluted_historic_peak(self):
        now = int(time.time())
        end = now + 7 * 86400 - 600
        anchors = {"codex": [{"reset": end, "max_used": 43}]}
        payload = {"codex": {"pw": 3, "rw": end - 1}}
        with patch.object(self.mod, "_quota_detail_inputs", return_value=(payload, {})), \
             patch.object(self.mod, "_quota_device_ledgers", return_value=([], [])), \
             patch.object(self.mod, "_quota_cycle_specs", return_value=(["codex"], [], anchors)), \
             patch.object(self.mod, "_quota_codex_events", return_value=[]), \
             patch.object(self.mod, "_quota_antigravity_cycles", return_value=[]):
            self.assertEqual(self.mod.build_quota_detail()["cycles"][0]["used_pct"], 3)
            payload["codex"]["rw"] = end - 86400
            self.assertIsNone(self.mod.build_quota_detail()["cycles"][0]["used_pct"])
            self.assertEqual(anchors["codex"][0]["max_used"], 43)

    def test_detail_snapshot_is_single_use_and_skips_duplicate_compute(self):
        mod = self.mod
        payload = {"codex": {"pw": 18}}
        index = {"file": {"canonical": True}}
        with patch.object(mod, "_detail_snapshot", (time.monotonic(), mod._detail_context(), payload, index)), \
             patch.object(mod, "_read_scan_cache_file", return_value=({"v": mod._SCAN_CACHE_VERSION}, False)), \
             patch.object(mod, "compute", side_effect=AssertionError("duplicate scan")):
            result, cache = mod._quota_detail_inputs()
            self.assertEqual(result, payload)
            self.assertEqual(cache["codex"], index)
            self.assertIsNone(mod._detail_snapshot)

    def test_expiry_or_config_changes_invalidate_detail_snapshot(self):
        mod = self.mod
        for age, context in [(16, mod._detail_context()), (1, ("different",))]:
            with patch.object(mod, "_detail_snapshot", (time.monotonic() - age, context, {}, {})), \
                 patch.object(mod, "_recent_quota_detail_payload", return_value=None), \
                 patch.object(mod, "_read_scan_view", return_value={}), \
                 patch.object(mod, "_load_scan_cache", return_value={}), \
                 patch.object(mod, "compute", return_value={"new": True}) as scan:
                self.assertEqual(mod._quota_detail_inputs(), ({"new": True}, {}))
                scan.assert_called_once()
