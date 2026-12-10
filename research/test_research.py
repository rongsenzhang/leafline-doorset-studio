"""Offline regression tests. Run with python3 -m unittest discover -s research."""
import copy
import csv
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import handover
import triage


class RoutingTests(unittest.TestCase):
    def test_export_matches_typed_examples(self):
        model = triage.build()
        self.assertEqual(json.loads(triage.EXPORT.read_text()), model)
        metrics = model["metrics"]
        self.assertEqual(metrics["trainCount"] + metrics["testCount"], 72)
        self.assertEqual(len(metrics["errors"]), metrics["testCount"] - metrics["correct"])
        self.assertEqual(sum(s["support"] for s in metrics["perClass"].values()), metrics["testCount"])
        self.assertEqual(metrics["baseline"]["correct"], 6)

    def test_unrecognised_enquiry_and_tie(self):
        model = triage.build()
        self.assertEqual(triage.predict(model, "xyzzy 9861"), triage.MANUAL)
        tied = {"classes": ["A", "B"], "logPrior": {"A": -1, "B": -1},
                "tokenLogProb": {"A": {"word": -2}, "B": {"word": -2}}}
        self.assertEqual(triage.predict(tied, "word"), triage.MANUAL)

    def test_duplicate_family_rejected(self):
        rows = triage.load_examples(triage.DATA)
        train_family = rows[0]["family"]
        next(row for row in rows if row["split"] == "test")["family"] = train_family
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "leak.csv"
            with path.open("w", newline="", encoding="utf-8") as stream:
                writer = csv.DictWriter(stream, rows[0].keys())
                writer.writeheader()
                writer.writerows(rows)
            with self.assertRaisesRegex(ValueError, "both splits"):
                triage.load_examples(path)


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.path = Path(self.directory.name) / "archive.json"
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.row = dict(id="D12", location="Office", quantity=1, width=926, height=2040, fire="FD30",
                        acoustic=35, finish="Oak", sourceLine=2, specs=[{"line": 4, "text": "D12: fire FD30"}],
                        issues=[{"code": "SOURCE_CONFLICT", "owner": "Compliance", "field": "fire",
                                 "message": "Second source differs."}])
        self.pack = {
            "schema": "leafline.handover.v1", "createdAt": "2026-12-10T09:00:01.000Z",
            "source": {"schedule": "A schedule", "specification": "A specification", "plan": {"name": "plan.png"}},
            "rows": [self.row], "events": [{"at": "2026-12-10T09:00:01Z", "role": "Sales", "door": "D12",
                                          "action": "Clarification", "note": "Bob's note; SELECT 1;"}],
            "rates": {}, "unmatched": [{"line": 5, "text": "orphan"}],
        }

    def load(self, pack):
        self.path.write_text(json.dumps(pack), encoding="utf-8")
        return handover.import_pack(self.db, self.path)

    def test_duplicate_door_and_untrusted_content_preserved(self):
        second = copy.deepcopy(self.row)
        second["sourceLine"] = 3
        second["issues"] = [{"message": "Reviewed separately", "status": "closed"}]
        self.pack["rows"].append(second)
        self.assertEqual(self.load(self.pack), (1, True))
        self.assertEqual(self.load(self.pack), (1, False))
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM openings").fetchone()[0], 2)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM spec_evidence").fetchone()[0], 2)
        self.assertEqual(self.db.execute("SELECT note FROM events").fetchone()[0], self.pack["events"][0]["note"])
        original_json, = self.db.execute("SELECT payload_json FROM handovers").fetchone()
        self.assertEqual(json.loads(original_json), self.pack)
        self.assertEqual(handover.inspect_issues(self.db, 1)["openRowIssues"][0]["door_id"], "D12")
        self.assertEqual(len(handover.inspect_issues(self.db, 1)["openRowIssues"]), 1)

    def test_invalid_event_rolls_back_new_snapshot(self):
        self.load(self.pack)
        self.pack["createdAt"] = "2026-12-10T10:00:00Z"
        self.pack["events"].append({"at": "not a time"})
        with self.assertRaisesRegex(ValueError, "timestamp"):
            self.load(self.pack)
        for table in ("handovers", "openings", "events", "issues"):
            self.assertEqual(self.db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0], 1)

    def test_unresolved_id_and_empty_numeric_field(self):
        self.row.update(id="", quantity=None)
        self.load(self.pack)
        actual = self.db.execute("SELECT door_id, quantity FROM openings").fetchone()
        self.assertEqual(actual, ("", None))

    def test_duplicate_json_key_and_large_input(self):
        self.path.write_text('{"schema":1,"schema":2}', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Duplicate JSON"):
            handover.read_pack(self.path)
        with mock.patch.object(handover, "MAX_BYTES", 2):
            with self.assertRaisesRegex(ValueError, "limit"):
                handover.read_pack(self.path)

    def test_pack_hold_without_row_issues(self):
        self.row["issues"] = []
        self.pack["packHolds"] = ["Unmatched specification line 15"]
        self.load(self.pack)
        self.assertEqual(handover.inspect_issues(self.db, 1), {
            "snapshot": 1, "openPackHolds": ["Unmatched specification line 15"], "openRowIssues": [],
        })
        del self.pack["packHolds"]
        self.load(self.pack)
        self.assertIsNone(handover.inspect_issues(self.db, 2)["openPackHolds"])

    def test_different_snapshot_remains_queryable(self):
        self.load(self.pack)
        self.row["issues"] = []
        self.assertEqual(self.load(self.pack), (2, True))
        self.assertEqual(handover.inspect_issues(self.db, None)["openRowIssues"], [])
        self.assertEqual(len(handover.inspect_issues(self.db, 1)["openRowIssues"]), 1)


if __name__ == "__main__":
    unittest.main()
