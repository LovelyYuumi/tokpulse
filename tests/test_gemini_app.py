import hashlib
import json
import os
import plistlib
import sqlite3
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

from tests.test_daemon import _load_collector_module


class GeminiAppTests(unittest.TestCase):
    def setUp(self):
        self.m = _load_collector_module()
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(self.m, "_GEMINI_APP_CACHE", self.root))
        self.prefs = self.root / "Gemini.plist"
        self.enterContext(patch.object(self.m, "_GEMINI_APP_PREFS", self.prefs))
        self.enterContext(patch.object(self.m, "_tokei_config", return_value={}))
        self.enterContext(patch.object(self.m.sys, "platform", "darwin"))
        self.bounds = self.m.range_bounds()
        self.now = int(self.bounds["today"].timestamp()) + 14 * 3600
        self.enterContext(patch.object(self.m._time, "time", return_value=self.now))
        self.store = self.root / "Gemini/user1/ChatInfo2.store"
        self.store.parent.mkdir(parents=True)
        self.db = sqlite3.connect(self.store)
        self.addCleanup(self.db.close)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("CREATE TABLE ZCHATMESSAGESTOREDMODEL (ZCHATUUID, ZMESSAGEUUID, ZISUSERTURN, ZCREATEDTIME)")

    def add(self, message, role, stamp, chat="private-chat"):
        self.db.execute("INSERT INTO ZCHATMESSAGESTOREDMODEL VALUES (?,?,?,?)",
                        (chat, message, role, stamp - 978307200))
        self.db.commit()

    def scan(self):
        return self.m.scan_gemini_app(self.bounds)

    def test_source_follows_parser_even_for_custom_project_folders(self):
        cli = self.root / "antigravity-demo" / "session-test.json"
        cli.parent.mkdir()
        cli.touch()
        db = self.root / "custom.db"
        db.touch()
        stamp = datetime.fromtimestamp(self.now).astimezone().isoformat()
        event = {"timestamp": stamp, "tokens": {"input": 1}}
        with patch.object(self.m, "_reprice_antigravity_ledger"), \
             patch.object(self.m, "_remember_antigravity_quota_usage"), \
             patch.object(self.m, "ledger_touch"), \
             patch.object(self.m, "ledger_reconcile", return_value={}), \
             patch.object(self.m, "_load_gemini_usage_file", side_effect=lambda _: {"events": [event]}), \
             patch.object(self.m, "_gemini_session_files") as files:
            for path, source in [(cli, "cli"), (db, "antigravity")]:
                files.return_value = [str(path)]
                ranges = self.m.scan_gemini(self.bounds, {})["ranges"]
                self.assertEqual(ranges["today"]["origins"], {source})

    def test_metadata_only_duplicate_and_date_boundaries(self):
        self.add("prev", 1, self.now - 86400)
        self.add("a", 1, self.now - 360)
        self.add("a", 1, self.now - 360)
        self.add("b", 0, self.now - 20)
        self.add("c", 1, self.now - 5, "other-chat")
        self.add("future", 1, self.now + 2)
        self.add("unknown", 3, self.now)
        data = self.scan()
        self.assertEqual(data["ranges"]["today"], dict(sent=2, replies=1, sessions=2, last=self.now - 5))
        self.assertEqual(data["ranges"]["yesterday"]["sent"], 1)
        self.assertEqual(data["ranges"]["all"]["sessions"], 2)
        self.assertNotIn("private-chat", json.dumps(data))
        self.assertNotIn("gemini_app", self.m._sync_safe_usage_payload({"gemini_app": data}))

    def test_memo_and_wal_refresh(self):
        self.add("a", 1, self.now - 10)
        self.assertEqual(self.scan()["ranges"]["today"]["sent"], 1)
        with patch.object(self.m, "_gemini_app_messages", side_effect=AssertionError("unexpected query")):
            self.assertEqual(self.scan()["ranges"]["today"]["sent"], 1)
        self.add("b", 0, self.now)
        self.assertEqual(self.scan()["ranges"]["today"]["replies"], 1)

    def test_preferences_refresh_independently_and_require_matching_selectors(self):
        fake_id = "1234567890abcdef"
        digest = hashlib.sha256(fake_id.encode()).hexdigest()[:16]
        self.enterContext(patch.object(self.m, "_GEMINI_APP_MODELS", {(8, digest): "Carbon"}))
        prefs = {"user1_enable_smart_model_selection": True}
        def read():
            self.prefs.write_bytes(plistlib.dumps(prefs, fmt=plistlib.FMT_BINARY))
            return self.scan().get("preferences")

        for prefix in ("user1_", "user1_remy_"):
            prefs[prefix + "com.google.Gemini.selectedBardModeID"] = fake_id
            prefs[prefix + "com.google.Gemini.selectedModeCategory"] = 8
        self.assertEqual(read(), {"model": "Carbon", "automatic": True})
        prefs["user1_enable_smart_model_selection"] = False
        self.assertEqual(read(), {"model": "Carbon", "automatic": False})
        prefs["user1_enable_smart_model_selection"] = 1
        self.assertEqual(read(), {"model": "Carbon"})
        prefs["user1_remy_com.google.Gemini.selectedModeCategory"] = 3
        self.assertIsNone(read())
        prefs["user1_remy_com.google.Gemini.selectedModeCategory"] = 8
        prefs["user1_com.google.Gemini.selectedBardModeID"] = "0" * 16
        self.assertIsNone(read())
        prefs["user1_com.google.Gemini.selectedBardModeID"] = fake_id
        other = self.root / "Gemini/user2/ChatInfo2.store"
        other.parent.mkdir()
        other.touch()
        self.assertIsNone(read())

    def test_malformed_or_unrelated_preferences_do_not_break_message_counts(self):
        self.add("hello", 1, self.now)
        for data in (b"bplist00broken", b"bplist00" + bytes(1048576),
                     plistlib.dumps({"user2_enable_smart_model_selection": True}, fmt=plistlib.FMT_BINARY)):
            self.prefs.write_bytes(data)
            result = self.scan()
            self.assertNotIn("preferences", result)
            self.assertEqual(result["ranges"]["today"]["sent"], 1)

    def test_quota_log_is_limited_to_fresh_mode_count(self):
        logs = self.root / "Logs"
        logs.mkdir()
        log = logs / "diagnostic-example.log"
        def record(stamp):
            return (datetime.fromtimestamp(stamp).strftime("%Y%m%d-%H%M%S") +
                    ".001 [com.apple.main-thread] [QuotaEnforcementServiceImpl.swift fetchQuotaInfo():791] "
                    "Quota info updated, 0 modes over quota\n")
        log.write_text(record(self.now - 901))
        os.utime(log, (self.now, self.now))
        self.assertIsNone(self.scan()["limit_status"])
        log.write_text(record(self.now - 2) + "message: Quota info updated, 5 modes over quota\n")
        os.utime(log, (self.now, self.now))
        self.assertEqual(self.scan()["limit_status"], {"at": self.now - 2, "limited_modes": 0})
        self.assertNotIn("quota", self.scan())

    def test_multiple_users_partial_store_and_disabled(self):
        self.add("a", 0, self.now)
        bad = self.root / "Gemini/user2/ChatInfo2.store"
        bad.parent.mkdir()
        bad.write_bytes(b"broken")
        result = self.scan()
        self.assertTrue(result["partial"])
        self.assertEqual(result["ranges"]["today"]["replies"], 1)
        self.assertNotIn("limit_status", result)
        with patch.object(self.m, "_tokei_config", return_value={"gemini_app_enabled": False}):
            self.assertEqual(self.scan(), {})
        with patch.object(self.m.sys, "platform", "win32"):
            self.assertEqual(self.scan(), {})
