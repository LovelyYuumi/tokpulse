"""Compare warm local Codex scans on generated logs; no real home or network.

Usage: python3 tests/bench_codex_scan.py /tmp/baseline-usage.py [--files 3000]
Export a baseline with: git show HEAD:collector/usage.30s.py > /tmp/baseline-usage.py
"""

import argparse
import cProfile
import importlib.util
import json
import os
import pstats
import statistics
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

COLLECTOR = Path(__file__).resolve().parents[1] / "collector" / "usage.30s.py"


def isolated_env(home):
    return patch.dict(os.environ, {
        "HOME": str(home), "USERPROFILE": str(home),
        "APPDATA": str(home / "AppData" / "Roaming"),
        "LOCALAPPDATA": str(home / "AppData" / "Local"),
        "TOKEI_CACHE_DIR": str(home / "cache"),
        "TOKEI_WINDOWS_STATE_DIR": str(home / ".tokei"),
    }, clear=True)


def load_collector(path, name):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def record(stamp, kind, **payload):
    return json.dumps({"timestamp": stamp.isoformat(), "type": kind, "payload": payload},
                      separators=(",", ":")) + "\n"


def token_record(stamp, amount, used=25, total=None, reserve=False, reset=None):
    def usage(n):
        return {"input_tokens": n, "cached_input_tokens": 2,
                "output_tokens": 30, "reasoning_output_tokens": 1}

    return record(stamp, "event_msg", type="token_count",
                  info={"last_token_usage": usage(amount), "total_token_usage": usage(total or amount)},
                  rate_limits={"limit_id": "base_model_inference" if reserve else "codex",
                               "plan_type": "plus",
                               "primary": {"used_percent": used, "window_minutes": 300,
                                           "resets_at": reset if reset is not None else int(stamp.timestamp()) + 3600}})


def make_fixture(home, count):
    active = home / ".codex" / "sessions"
    archive = home / ".codex" / "archived_sessions"
    now = datetime.now(timezone.utc).replace(microsecond=0)
    for i in range(count):
        age = (i % 120) + 1
        stamp = now - timedelta(days=age if age < 60 else age + 1)
        directory = archive if i % 4 == 0 else active / stamp.strftime("%Y/%m/%d")
        directory.mkdir(parents=True, exist_ok=True)
        contents = record(stamp, "session_meta", id=f"synthetic-{i}", model="gpt-5.6-terra",
                          cwd=str(home / "synthetic-project"))
        contents += record(stamp, "event_msg", type="task_started")
        # Keep quotas unexpired so the benchmark compares unchanged accounting,
        # not the intentional change to how out-of-date quota is reported.
        contents += token_record(stamp + timedelta(seconds=2), 10 + i, reserve=i % 5 == 0,
                                 reset=int(now.timestamp()) + 3600)
        (directory / f"rollout-{i:06}.jsonl").write_text(contents, encoding="utf-8")


def without_coverage_metadata(value):
    if isinstance(value, dict):
        return {key: without_coverage_metadata(item) for key, item in value.items()
                if key not in ("_codex_response_coverage", "limits_consumed")}
    if isinstance(value, list):
        return [without_coverage_metadata(item) for item in value]
    return value


def assert_equivalent(left, right):
    assert without_coverage_metadata(left) == without_coverage_metadata(right)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("--files", type=int, default=3000)
    parser.add_argument("--rounds", type=int, default=9)
    parser.add_argument("--profile", action="store_true")
    args = parser.parse_args()
    if min(args.files, args.rounds) < 1:
        parser.error("--files and --rounds must be positive")
    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp).resolve()
        state = home / ".tokei"
        state.mkdir()
        # Both scripts get identical synthetic price inputs even if the baseline
        # is exported outside the repository and has no sibling price files.
        for name in ("pricing.json", "pricing_overrides.json"):
            (state / name).write_text("{}", encoding="utf-8")
        make_fixture(home, args.files)
        with isolated_env(home):
            modules = [load_collector(path, name) for path, name in (
                (args.baseline.resolve(), "baseline"), (COLLECTOR, "changed"))]
            bounds = modules[0].range_bounds()
            caches = [{}, {}]
            for mod, name in zip(modules, ("baseline", "changed")):
                mod._SCAN_CACHE_FILE = str(home / name / "scan.json")
                mod._LEDGER_FILE = str(home / name / "ledger.json")
            # Let the real bounded project backfill converge before timing.
            while True:
                results = [mod.scan_codex(bounds, cache, local_only=True)
                           for mod, cache in zip(modules, caches)]
                assert_equivalent(results[0], results[1])
                assert_equivalent(caches[0], caches[1])
                if all("proj" in entry for entry in caches[0]["codex"].values()):
                    break
            for mod in modules:
                mod.ledger_flush()  # Apply normal retention before measuring reconciliation.
            times = [[], []]
            for round_index in range(args.rounds):
                results = [None, None]
                for i in (range(2) if round_index % 2 == 0 else (1, 0)):
                    start = time.perf_counter()
                    results[i] = modules[i].scan_codex(bounds, caches[i], local_only=True)
                    times[i].append(time.perf_counter() - start)
                assert_equivalent(results[0], results[1])
                assert_equivalent(caches[0], caches[1])
            assert_equivalent(modules[0]._load_ledger(), modules[1]._load_ledger())
            end = int(time.time())
            span = [(end - 122 * 86400, end)]
            assert (modules[0]._quota_codex_events(span, caches[0]) ==
                    modules[1]._quota_codex_events(span, caches[1]))
            medians = [statistics.median(samples) for samples in times]
            print(f"{args.files} files, {args.rounds} warm rounds (median): "
                  f"{medians[0] * 1000:.1f} ms → {medians[1] * 1000:.1f} ms "
                  f"({medians[0] / medians[1]:.2f}x)")
            if args.profile:
                for mod, cache in zip(modules, caches):
                    with cProfile.Profile() as profile:
                        mod.scan_codex(bounds, cache, local_only=True)
                    print(mod.__name__)
                    pstats.Stats(profile).strip_dirs().sort_stats("cumtime").print_stats(22)


if __name__ == "__main__":
    main()
