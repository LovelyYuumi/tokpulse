import json
import unittest
from datetime import date, timedelta
from unittest import mock

from tests.test_daemon import _load_collector_module


class DashboardInsightsTests(unittest.TestCase):
    def test_cost_rank_keeps_both_currency_leaders_and_never_emits_paths(self):
        collector = _load_collector_module()
        records = [
            collector._project_contribution("pi", "Pi", f"/home/dev/work/{i}", "2026-12-10", 2, i, {}, None)
            for i in range(12)
        ]
        records.append(collector._project_contribution(
            "opencode", "OpenCode", r"C:\private\editor", "2026-12-09", 2, 0, {}, None, 280))
        records.append(collector._project_contribution(
            "pi", "Pi", "/home/dev/old", "2026-11-10", 2, 600, {}, None))
        costs = {}
        with mock.patch.object(collector, "_project_contributions", return_value=records):
            collector._project_day_names({}, "2026-12-01", costs)
        leaders = collector._cost_leaders(costs)
        self.assertEqual(len(leaders), 9)
        self.assertEqual(leaders[0]["cost"], 11)
        self.assertEqual(leaders[-1]["name"], "editor")
        self.assertNotIn("private", json.dumps(leaders))
        self.assertNotIn("/home", json.dumps(leaders))

    def test_dashboard_respects_period_and_keeps_extras_out_of_wrapped_exports(self):
        collector = _load_collector_module()
        today = date.today().isoformat()
        previous = (date.today() - timedelta(days=1)).isoformat()
        cache = {"claude": {"session": {"proj": "/tmp/sample", "days": {
            today: {"in": 25, "out": 10, "cost": 3.0},
            previous: {"in": 34, "out": 10, "cost": 7.0},
        }}}}
        with mock.patch.object(collector, "_load_dashboard_cache", return_value=cache), \
             mock.patch.object(collector, "_load_ledger", return_value={"tools": {}}):
            report = collector.build_dashboard("all")["wrapped"]
            day = collector.build_dashboard("1d")["wrapped"]
            export = collector.build_wrapped("all", refresh=False, _cache=cache)
        self.assertEqual(report["daily_tokens"], {today: 35, previous: 44})
        self.assertEqual(report["cost_projects"][0]["cost"], 10)
        self.assertEqual(day["cost_projects"][0]["cost"], 3)
        self.assertNotIn("daily_tokens", day)
        self.assertNotIn("cost_projects", export)
        self.assertNotIn("daily_tokens", export)
