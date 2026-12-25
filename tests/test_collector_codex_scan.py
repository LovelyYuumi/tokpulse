import json
import os
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from tests.bench_codex_scan import COLLECTOR, isolated_env, load_collector, record, token_record


class CodexScanTests(unittest.TestCase):
    def test_elapsed_quota_reset_does_not_imply_full_account_quota(self):
        limits = {"primary": {"window_minutes": 300, "used_percent": 27, "resets_at": 1000}}
        before = self.mod._codex_quota_values(limits, now_epoch=999)
        after = self.mod._codex_quota_values(limits, now_epoch=1000)
        self.assertFalse(before["p5_stale"])
        self.assertTrue(after["p5_stale"])
        self.assertEqual(after["p5"], 27)
        self.assertEqual(after["r5"], 1000)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.enterContext(isolated_env(self.home))
        self.mod = load_collector(COLLECTOR, "codex_scan_test")
        self.cache = {}
        self.stamp = datetime.now(timezone.utc).replace(second=0, microsecond=0) - timedelta(minutes=5)
        self.bounds = self.mod.range_bounds()
        self.active = Path(self.mod.CODEX_DIR)
        self.active.mkdir(parents=True)
        self.live_limits = self.enterContext(patch.object(self.mod, "fetch_codex_live_limits"))

    def write_rollout(self, path, *events, session="session", ordinal=None):
        path.parent.mkdir(parents=True, exist_ok=True)
        page = {"history_base": {"ordinal": ordinal}} if ordinal is not None else {}
        path.write_text(record(self.stamp, "session_meta", id=session, model="gpt-5.6-terra",
                               cwd=str(self.home / "synthetic-project"), **page) + "".join(events),
                        encoding="utf-8")

    def response(self, stamp, response_id, amount, total=None):
        legacy = json.loads(token_record(stamp, amount, total=total))["payload"]["info"]
        return record(stamp, "token_usage_record", thread_id="session", response_id=response_id,
                      usage=legacy["last_token_usage"], thread_token_usage=legacy["total_token_usage"])

    def reload_scan(self):
        self.mod = load_collector(COLLECTOR, "codex_scan_restart")
        self.cache = self.mod._load_scan_cache()

    def scan(self):
        result = self.mod.scan_codex(self.bounds, self.cache, local_only=True)
        self.live_limits.assert_not_called()
        return result

    def main_totals(self, result):
        day = result["ranges"]["all"]
        return day["in"], day["cached"], day["out"], day["reason"]

    def test_warm_scan_keeps_main_reserve_quota_and_timing_samples(self):
        path = self.active / "nested" / "rollout-main.jsonl"
        trigger = record(self.stamp, "event_msg", type="task_started")
        item = record(self.stamp + timedelta(seconds=2), "event_msg", type="item_completed",
                      item={"type": "AgentMessage"},
                      started_at_ms=int(self.stamp.timestamp() * 1000) + 500)
        main_ts = self.stamp + timedelta(seconds=2)
        reserve_ts = self.stamp + timedelta(seconds=3)
        self.write_rollout(path, trigger, item, token_record(main_ts, 15, used=42),
                           token_record(reserve_ts, 7, used=31, total=22, reserve=True))
        # A second historical source exercises per-day and per-source aggregation.
        other = Path(self.mod.CODEX_ARCHIVED_DIR) / "rollout-other.jsonl"
        self.write_rollout(other, token_record(self.stamp, 10), session="archived")
        cold = self.scan()
        self.assertEqual(self.main_totals(cold), (25, 4, 60, 2))
        self.assertEqual(cold["reserve_ranges"]["all"]["in"], 7)
        self.assertEqual(cold["limits"]["primary"]["used_percent"], 42)
        self.assertEqual(cold["reserve_quota"]["used_percent"], 31)
        stats, = cold["ranges"]["all"]["perf"].values()
        self.assertEqual((stats["o"], stats["g"], stats["n"], sum(stats["th"].values())), (30, 1.5, 1, 1))
        spans = [(int(self.stamp.timestamp()), int(reserve_ts.timestamp()))]
        self.assertEqual(sorted(event[2] for event in self.mod._quota_codex_events(spans, self.cache)), [40, 45])

        self.cache = json.loads(json.dumps(self.cache))
        self.cache["_dirty"] = False
        with patch.object(self.mod, "_iter_codex_usage_records", side_effect=AssertionError("unexpected reparse")):
            self.assertEqual(self.scan(), cold)
        self.assertFalse(self.cache["_dirty"])

    def test_warm_accounting_normalizes_each_source_day_once(self):
        self.write_rollout(self.active / "rollout-single.jsonl", token_record(self.stamp, 10))
        expected = self.scan()
        with patch.object(self.mod, "_ledger_values", wraps=self.mod._ledger_values) as merge:
            self.assertEqual(self.scan(), expected)
        # Count day-level calls, excluding the recursion for model counters.
        day_merges = [call for call in merge.call_args_list if "hours" in call.args[1]]
        self.assertLessEqual(len(day_merges), 1)

    def test_same_session_pages_merge_into_one_ledger_source(self):
        self.write_rollout(self.active / "rollout-first.jsonl", token_record(self.stamp, 10))
        next_ts = self.stamp + timedelta(seconds=1)
        (self.active / "rollout-next.jsonl").write_text(
            record(next_ts, "session_meta", id="session", model="gpt-5.6-terra",
                   history_base={"ordinal": 1}) + token_record(next_ts, 13, total=23),
            encoding="utf-8")
        cold = self.scan()
        self.assertEqual(self.main_totals(cold), (23, 4, 60, 2))
        self.assertEqual(cold["ranges"]["all"]["sessions"], {"session"})
        day, = self.mod._load_ledger()["tools"]["codex"].values()
        source, = day["_sources"].values()
        self.assertEqual(source["in"], 23)
        self.assertEqual(sum(source["hours"]), 83)
        self.mod.ledger_flush()
        self.assertEqual(self.scan(), cold)

    def test_pruned_split_day_does_not_subtract_reserve_from_main_again(self):
        self.stamp -= timedelta(days=self.mod._LEDGER_SOURCES_RETAIN_DAYS + 1)
        removed = self.active / "rollout-removed.jsonl"
        self.write_rollout(removed, token_record(self.stamp, 100), session="removed")
        self.write_rollout(self.active / "rollout-mixed.jsonl", token_record(self.stamp, 40),
                           token_record(self.stamp + timedelta(seconds=1), 70, total=110, reserve=True))
        cold = self.scan()
        self.mod.ledger_flush()
        kept, = self.mod._load_ledger()["tools"]["codex"].values()
        self.assertNotIn("_sources", kept)
        self.assertEqual(kept["in"], 140)
        removed.unlink()
        for _ in range(2):
            warm = self.scan()
            self.assertEqual(self.main_totals(warm), self.main_totals(cold))
            self.assertEqual(warm["reserve_ranges"]["all"]["in"], 70)
            self.mod.ledger_flush()
            self.mod._LEDGER_CACHE["data"] = None

    def test_legacy_unsplit_aggregate_still_moves_reserve_once(self):
        path = self.active / "rollout-mixed.jsonl"
        second = self.stamp + timedelta(seconds=1)
        self.write_rollout(path, token_record(self.stamp, 40),
                           token_record(second, 70, total=110, reserve=True))
        self.scan()
        tools = self.mod._load_ledger()["tools"]
        day, = tools["codex"]
        mixed = self.mod._ledger_values(tools["codex"][day], tools.pop("codex_reserve")[day])
        for key in ("_accounting_version", "_ledger_version"):
            mixed.pop(key, None)
        tools["codex"][day] = mixed
        self.mod.ledger_flush()
        self.mod._LEDGER_CACHE["data"] = None
        for _ in range(2):
            result = self.scan()
            self.assertEqual(self.main_totals(result), (40, 2, 30, 1))
            self.assertEqual(result["reserve_ranges"]["all"]["in"], 70)
            self.mod.ledger_flush()
            self.mod._LEDGER_CACHE["data"] = None

    def test_partial_page_deletion_preserves_main_and_reserve_source_high_water(self):
        next_page = self.active / "rollout-next.jsonl"
        second = self.stamp + timedelta(seconds=1)
        self.write_rollout(self.active / "rollout-first.jsonl", token_record(self.stamp, 10),
                           token_record(second, 20, total=30, reserve=True))
        self.write_rollout(next_page, token_record(second, 13, total=43),
                           token_record(second, 25, total=68, reserve=True), ordinal=1)
        cold = self.scan()
        self.mod.ledger_flush()
        next_page.unlink()
        warm = self.scan()
        self.assertEqual(warm["ranges"], cold["ranges"])
        self.assertEqual(warm["reserve_ranges"], cold["reserve_ranges"])
        self.mod.ledger_flush()
        self.mod._LEDGER_CACHE["data"] = None
        self.assertEqual(self.scan()["ranges"], cold["ranges"])
        self.assertEqual(self.scan()["reserve_ranges"], cold["reserve_ranges"])

    def test_checkpoint_replays_pending_reserve_dedupe_after_restart(self):
        path = self.active / "rollout-interrupted.jsonl"
        second = self.stamp + timedelta(seconds=1)
        self.write_rollout(path, self.response(self.stamp, "first", 10),
                           self.response(second, "second", 19, total=29))
        self.assertEqual(self.main_totals(self.scan()), (29, 4, 60, 2))
        self.assertFalse(self.cache["codex"][str(path)]["dedupe_open"])
        self.mod._save_scan_cache(self.cache)
        self.mod.ledger_flush()
        with path.open("a", encoding="utf-8") as handle:
            handle.write(token_record(second, 19, total=29, reserve=True))

        save_cache = self.mod._save_scan_cache

        def interrupt_after_checkpoint(cache):
            save_cache(cache)
            raise InterruptedError("synthetic worker restart after checkpoint")

        with patch.object(self.mod, "_CODEX_SCAN_CHECKPOINT_INTERVAL", 0), patch.object(
                self.mod, "_save_scan_cache", side_effect=interrupt_after_checkpoint):
            with self.assertRaises(InterruptedError):
                self.scan()
        self.reload_scan()
        with patch.object(self.mod, "_iter_codex_usage_records", side_effect=AssertionError("unexpected reparse")):
            recovered = self.scan()
        self.assertEqual(self.main_totals(recovered), (10, 2, 30, 1))
        self.assertEqual(recovered["reserve_ranges"]["all"]["in"], 19)
        self.mod._save_scan_cache(self.cache)
        self.mod.ledger_flush()
        self.reload_scan()
        self.assertEqual(self.scan(), recovered)
        path.unlink()
        retained = self.scan()
        self.assertEqual(self.main_totals(retained), (10, 2, 30, 1))
        self.assertEqual(retained["reserve_ranges"]["all"]["in"], 19)

    def test_checkpoint_does_not_treat_an_uncommitted_tail_as_a_mirror(self):
        path = self.active / "rollout-interrupted.jsonl"
        key = str(path)
        second = self.stamp + timedelta(seconds=1)
        third = self.stamp + timedelta(seconds=2)
        self.write_rollout(path, self.response(self.stamp, "first", 10),
                           self.response(second, "second", 19, total=29))
        self.scan()
        self.mod.ledger_flush()
        self.mod._save_scan_cache(self.cache)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(token_record(second, 19, total=29, reserve=True))
            handle.write(self.response(third, "third", 19, total=48))

        append_events = self.mod._codex_append_event_cache

        def interrupt_after_sidecar_append(*args, **kwargs):
            append_events(*args, **kwargs)
            raise InterruptedError("synthetic worker restart before checkpoint")

        with patch.object(self.mod, "_codex_append_event_cache", side_effect=interrupt_after_sidecar_append):
            with self.assertRaises(InterruptedError):
                self.scan()
        self.reload_scan()
        recovered = self.scan()
        self.assertEqual(self.main_totals(recovered), (29, 4, 60, 2))
        self.assertEqual(recovered["reserve_ranges"]["all"]["in"], 19)
        events = list(self.mod._iter_codex_cached_events(key))
        self.assertEqual(len(events), 3)
        self.assertEqual([self.mod._codex_is_reserve_model(e[11]) for e in events], [False, True, False])

    def test_entire_session_day_can_move_to_reserve_with_complete_response_coverage(self):
        path = self.active / "rollout-reserve.jsonl"
        self.write_rollout(path, self.response(self.stamp, "only", 19))
        self.assertEqual(self.main_totals(self.scan()), (19, 2, 30, 1))
        self.mod.ledger_flush()
        with path.open("a", encoding="utf-8") as handle:
            handle.write(token_record(self.stamp, 19, reserve=True))
        for _ in range(2):
            result = self.scan()
            self.assertEqual(self.main_totals(result), (0, 0, 0, 0))
            self.assertEqual(result["reserve_ranges"]["all"]["in"], 19)
            self.mod.ledger_flush()
            self.mod._LEDGER_CACHE["data"] = None
        path.unlink()
        result = self.scan()
        self.assertEqual(self.main_totals(result), (0, 0, 0, 0))
        self.assertEqual(result["reserve_ranges"]["all"]["in"], 19)

    def test_response_coverage_does_not_drop_legacy_rows_on_a_distinct_page(self):
        second = self.stamp + timedelta(seconds=1)
        overlap = self.response(self.stamp, "overlap", 10)
        old_copy = Path(self.mod.CODEX_ARCHIVED_DIR) / "rollout-first-copy.jsonl"
        self.write_rollout(self.active / "rollout-first.jsonl", overlap,
                           self.response(second, "own", 30, total=40), token_record(second, 15, total=55))
        self.write_rollout(old_copy, overlap, token_record(second, 15, total=55))
        self.write_rollout(self.active / "rollout-next.jsonl", overlap,
                           token_record(second, 21, total=76), ordinal=3)
        result = self.scan()
        self.assertEqual(self.main_totals(result), (76, 8, 120, 4))
        self.assertFalse(self.cache["codex"][str(old_copy)]["canonical"])
        spans = [(int(self.stamp.timestamp()), int(second.timestamp()))]
        self.assertEqual(sorted(event[2] for event in self.mod._quota_codex_events(spans, self.cache)),
                         [40, 45, 51, 60])
        self.assertEqual(self.scan(), result)

    def test_append_new_delete_and_same_size_rewrite(self):
        path = self.active / "rollout-main.jsonl"
        self.write_rollout(path, token_record(self.stamp, 10))
        self.assertEqual(self.main_totals(self.scan()), (10, 2, 30, 1))
        original_size = path.stat().st_size
        next_ts = self.stamp + timedelta(seconds=1)
        with path.open("a", encoding="utf-8") as handle:
            handle.write(token_record(next_ts, 12, used=26, total=22))
        with patch.object(self.mod, "_iter_codex_usage_records", wraps=self.mod._iter_codex_usage_records) as parse:
            appended = self.scan()
        self.assertEqual(parse.call_args.kwargs["start_offset"], original_size)
        self.assertEqual(self.main_totals(appended), (22, 4, 60, 2))

        previous = path.stat()
        self.write_rollout(path, token_record(self.stamp, 11), token_record(next_ts, 14, used=29, total=25))
        self.assertEqual(path.stat().st_size, previous.st_size)
        os.utime(path, ns=(previous.st_atime_ns, previous.st_mtime_ns + 2_000_000_000))
        rewritten = self.scan()
        self.assertEqual(self.main_totals(rewritten), (25, 4, 60, 2))
        self.assertEqual(rewritten["limits"]["primary"]["used_percent"], 29)
        self.assertEqual(rewritten["cur_total"]["input_tokens"], 25)

        other = self.active / "nested" / "rollout-new.jsonl"
        self.write_rollout(other, token_record(next_ts + timedelta(seconds=1), 30, used=45), session="new")
        self.assertEqual(self.main_totals(self.scan()), (55, 6, 90, 3))
        key = str(other.resolve())
        sidecar = Path(self.mod._codex_event_cache_path(key))
        self.assertTrue(sidecar.is_file())
        other.unlink()
        deleted = self.scan()
        self.assertNotIn(key, self.cache["codex"])
        self.assertFalse(sidecar.exists())
        # History is retained in the ledger, but deleted log quotas/samples are not.
        self.assertEqual(self.main_totals(deleted), (55, 6, 90, 3))
        self.assertEqual(deleted["limits"]["primary"]["used_percent"], 29)
        spans = [(int(self.stamp.timestamp()), int(next_ts.timestamp()) + 1)]
        self.assertEqual(sorted(event[2] for event in self.mod._quota_codex_events(spans, self.cache)), [41, 44])


    def test_corrupt_sidecar_is_rebuilt_without_losing_another_session_or_its_quota(self):
        first = self.active / "rollout-good.jsonl"
        second = self.active / "rollout-bad.jsonl"
        self.write_rollout(first, token_record(self.stamp, 25), session="good")
        self.write_rollout(second, token_record(self.stamp + timedelta(seconds=1), 50, used=48), session="bad")
        self.scan()
        key = str(second.resolve())
        path = Path(self.mod._codex_event_cache_path(key))
        path.write_bytes(b"!" * (path.stat().st_size - 1) + b"\n")
        self.cache["codex"][key]["dedupe_pending"] = True
        with patch.object(self.mod, "_iter_codex_usage_records", wraps=self.mod._iter_codex_usage_records) as parse:
            refreshed = self.scan()
        self.assertEqual([c.args[0] for c in parse.call_args_list], [key])
        self.assertEqual(self.main_totals(refreshed), (75, 4, 60, 2))
        self.assertEqual(refreshed["limits"]["primary"]["used_percent"], 48)
        self.assertEqual(self.main_totals(self.scan()), (75, 4, 60, 2))

    def test_cached_ranges_are_isolated_and_new_usage_invalidates_them(self):
        path = self.active / "rollout-warm.jsonl"
        self.write_rollout(path, token_record(self.stamp, 50))
        self.scan()
        self.cache["_dirty"] = False
        warm = self.scan()
        warm["ranges"]["all"]["in"] = 99
        with patch.object(self.mod, "_codex_split_sources", side_effect=AssertionError("duplicate aggregation")):
            self.assertEqual(self.main_totals(self.scan())[0], 50)
        with path.open("a", encoding="utf-8") as f:
            f.write(token_record(self.stamp + timedelta(seconds=1), 10, total=60))
        self.assertEqual(self.main_totals(self.scan())[0], 60)

    def test_discovery_handles_aliases_hidden_files_and_directory_cycles(self):
        path = self.active / "nested" / "rollout-main.jsonl"
        self.write_rollout(path, token_record(self.stamp, 15))
        self.write_rollout(self.active / ".hidden" / "rollout-test.jsonl", token_record(self.stamp, 20))
        try:
            (self.active / "rollout-alias.jsonl").symlink_to(path)
            (path.parent / "loop").symlink_to(self.active, target_is_directory=True)
        except OSError:
            self.skipTest("no symlinks")
        self.assertEqual(list(self.mod._codex_rollout_files()), [str(path)])


class CodexRefreshTests(unittest.TestCase):
    def test_second_save_skips_unchanged_shards_and_retries_failed_writes(self):
        mod = load_collector(COLLECTOR, "save_test")
        cache = {"v": mod._SCAN_CACHE_VERSION, "codex": {}, "_dirty": True}
        with patch.object(mod, "_write_sharded_scan_cache") as write:
            mod._save_scan_cache(cache)
            mod._save_scan_cache(cache)
            write.assert_called_once()
            cache["extra"] = {}
            write.side_effect = OSError()
            mod._save_scan_cache(cache)
            self.assertTrue(cache["_dirty"])
            write.side_effect = None
            mod._save_scan_cache(cache)
            self.assertEqual(write.call_count, 3)


if __name__ == "__main__":
    unittest.main()
