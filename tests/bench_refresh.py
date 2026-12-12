"""Compare a panel JSON + quota-detail refresh pair with identical synthetic logs.

python3 -m tests.bench_refresh /tmp/before.py --files 2000 --rounds 9
"""
import argparse
import contextlib
import io
import json
import statistics
import sys
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

from tests.bench_codex_scan import COLLECTOR, isolated_env, load_collector, make_fixture, record, token_record


def run(mod):
    start = time.perf_counter()
    with contextlib.redirect_stdout(io.StringIO()) as out:
        mod.main_json()
    mid = time.perf_counter()
    details = mod.build_quota_detail()
    end = time.perf_counter()
    payload = json.loads(out.getvalue())
    assert not payload.get("_errors"), list(payload.get("_errors", {}))
    details.pop("now")
    assert any(row["tool"] == "codex" and row["current"] and row["tokens"] > 0
               for row in details["cycles"]), "Missing benchmark cycle"
    return (mid - start, end - mid, end - start), (payload["codex"], details)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("baseline", type=Path)
    parser.add_argument("--files", type=int, default=2000)
    parser.add_argument("--rounds", type=int, default=9)
    parser.add_argument("--append", action="store_true", help="Append one usage event before each timed pair")
    args = parser.parse_args()
    if min(args.files, args.rounds) < 1:
        parser.error("--files and --rounds must be positive")
    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp).resolve()
        state = home / ".tokei"
        state.mkdir()
        for name in ("pricing.json", "pricing_overrides.json"):
            (state / name).write_text("{}", encoding="utf-8")
        make_fixture(home, args.files)
        now = datetime.now(timezone.utc).replace(microsecond=0) - timedelta(minutes=1)
        latest = home / ".codex" / "sessions" / "rollout-current.jsonl"
        event = json.loads(token_record(now, 120))
        event["payload"]["rate_limits"]["secondary"] = {
            "used_percent": 44, "window_minutes": 10080, "resets_at": int(now.timestamp()) + 86400,
        }
        latest.write_text(record(now, "session_meta", id="current", model="gpt-5.6-terra")
                          + json.dumps(event) + "\n", encoding="utf-8")
        with isolated_env(home), patch.object(sys, "argv", ["bench", "--json", "--no-sync-snapshot"]):
            modules = [load_collector(path.resolve(), name)
                       for path, name in ((args.baseline, "before"), (COLLECTOR, "after"))]
            for mod in modules:
                mod._SCAN_CACHE_FILE = str(home / mod.__name__ / "scan.json")
                mod._LEDGER_FILE = str(home / mod.__name__ / "ledger.json")
                mod._QUOTA_ANCHOR_FILE = str(home / mod.__name__ / "anchors.json")
                mod._schedule_pricing_refresh = lambda *_: None
                mod._provider_quota_enabled = lambda *_: False
                mod.fetch_codex_live_limits = lambda: None
                mod.fetch_codex_reset_cards = lambda: {}
                mod.fetch_kimi_live_limits = lambda: None
                mod.scan_claude_plan = mod.scan_grok_quota = mod.scan_qwenwork_quota = lambda: {}
            samples = [[], []]
            # Allow both implementations to finish their bounded project backfill.
            for mod in modules:
                for _ in range(args.files // mod._CODEX_PROJECT_BACKFILL_PER_SCAN + 3):
                    run(mod)
                    cache = mod._load_scan_cache()
                    if all("proj" in item for item in cache["codex"].values()):
                        break
                else:
                    raise AssertionError("incomplete project backfill")
            for i in range(args.rounds + 2):
                if args.append:
                    extra = json.loads(token_record(now + timedelta(seconds=i + 1), 20, total=140 + 20 * i))
                    extra["payload"]["rate_limits"]["secondary"] = event["payload"]["rate_limits"]["secondary"]
                    with latest.open("a", encoding="utf-8") as stream:
                        stream.write(json.dumps(extra) + "\n")
                values = [None, None]
                for j in ((0, 1) if i % 2 == 0 else (1, 0)):
                    elapsed, values[j] = run(modules[j])
                    if i >= 2:
                        samples[j].append(elapsed)
                assert values[0] == values[1], "Codex or cycle data mismatch"
            for idx, label in enumerate(("panel", "details", "pair")):
                a, b = [statistics.median(row[idx] for row in series) * 1000 for series in samples]
                print(f"{label} median: {a:.1f} ms -> {b:.1f} ms ({a / b:.2f}x)")


if __name__ == "__main__":
    main()
