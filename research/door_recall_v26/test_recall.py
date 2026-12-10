"""Offline regressions for label masking, proposal geometry, support and paired metrics."""

import hashlib
import json
from pathlib import Path
import sys
import unittest
from xml.etree import ElementTree as ET

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))
from public_geometry import vector  # noqa: E402
from slider import propose  # noqa: E402
from bounds import VoteBound  # noqa: E402

ROOT = HERE.parents[1]
SAMPLE = ROOT / "site/sample/v26/reviewer-plan.svg"
REPORT = ROOT / "site/data/door-recall-v26.json"


def observations(source):
    geometry, _, _ = vector.parse(source)
    return sorted((tuple(c.box), c.features) for c in propose(geometry.lines))


class SlidingRegression(unittest.TestCase):
    def test_vote_bounds_never_drop_a_passing_completion(self):
        # The first tree splits on two measurements and the second only on the first.
        trees = [
            {
                "left": [1, -1, 3, -1, -1],
                "right": [2, -1, 4, -1, -1],
                "threshold": [1, 0, 2, 0, 0],
                "feature": [0, -2, 1, -2, -2],
                "probability": [0, 0.06, 0, 0.93, 1],
            },
            {
                "left": [1, -1, -1],
                "right": [2, -1, -1],
                "threshold": [2, 0, 0],
                "feature": [0, -2, -2],
                "probability": [0, 0.08, 0.98],
            },
        ]
        bound = VoteBound(trees, 0.90)

        def vote(t, x, y):
            i = 0
            while t["left"][i] >= 0:
                go = (x, y)[t["feature"][i]] <= t["threshold"][i]
                i = t["left"][i] if go else t["right"][i]
            return t["probability"][i]

        self.assertFalse(bound.possible(bound.mask(0, 0)))
        for x in (0, 1, 1.5, 2, 2.5):
            for y in (1, 2, 3):
                if sum(vote(t, x, y) for t in trees) / 2 >= 0.90:
                    self.assertTrue(bound.possible(bound.mask(0, x)))
                    self.assertTrue(bound.possible(bound.mask(1, y)))
                    self.assertTrue(bound.possible(bound.mask(0, x) & bound.mask(1, y)))

    def test_bound_preserves_score_and_split_equality(self):
        # x == 1 must take the left branch, with a mean vote exactly at the cutoff.
        trees = [
            {
                "left": [1, -1, -1],
                "right": [2, -1, -1],
                "threshold": [1, 0, 0],
                "feature": [0, -2, -2],
                "probability": [0, 0.9, 0],
            }
        ]
        bound = VoteBound(trees, 0.9)
        self.assertTrue(bound.possible(bound.mask(0, 1)))
        self.assertTrue(bound.possible(bound.mask(0, 1 + 1e-10)))  # same float32 as 1.0
        self.assertFalse(bound.possible(bound.mask(0, 1.01)))

    def test_dense_index_keeps_successors_in_original_order(self):
        from slider import Panel, PanelIndex

        index = PanelIndex()
        p = Panel(0, 0, 10, 0, 0.2, 1, (0, 0, 10, 0.2))
        panels = [
            Panel(0, (i % 103) * 0.04, 6 + (i % 103) * 0.04, 0, 0.2, 1, (0, 0, 1, 1))
            for i in range(309)
        ]
        for item in panels:
            index.add(0, (item.start + item.end) / 2, 0.1, item)
        index.finish()
        raw = [q for q in index.near(0, 5, 32, -2.1, 2.3) if q.start > 1.2]
        self.assertEqual(
            [q for q in index.successors(p, 10, 5, 0.1) if q.start > 1.2], raw
        )

    def test_labels_and_style_are_unavailable_to_proposals(self):
        blob = SAMPLE.read_bytes()
        root = ET.fromstring(blob)
        for i, p in enumerate(root.iter()):
            if p.tag.endswith("path"):
                p.set("semanticId", "6")
                p.set("instanceId", str(i))
                p.set("stroke", "#0088ff")
        expected = observations(blob)
        self.assertEqual(expected, observations(ET.tostring(root)))
        intent = json.loads(SAMPLE.with_suffix(".intent.json").read_text())
        ref = next(o["box"] for o in intent["openings"] if o["type"] == "sliding")
        self.assertTrue(any(vector.iou(c, ref) > 0.99 for c, _ in expected))
        self.assertEqual(propose([((0, 0), (5, 0))]), [])

    def test_source_receipt_and_designed_negative(self):
        intent = json.loads(SAMPLE.with_suffix(".intent.json").read_text())
        receipt = json.loads(SAMPLE.with_suffix(".observations.json").read_text())
        sha = hashlib.sha256(SAMPLE.read_bytes()).hexdigest()
        self.assertEqual(receipt["source"], intent["source"])
        self.assertEqual(receipt["source"]["sha256"], sha)
        self.assertEqual(
            [x["type"] for x in intent["openings"]], ["single", "double", "sliding"]
        )
        self.assertEqual(len(receipt["detections"]), 3)
        for truth in intent["openings"]:
            self.assertTrue(
                any(
                    d["type"] == truth["type"]
                    and vector.iou(d["box"], truth["box"]) >= 0.5
                    for d in receipt["detections"]
                )
            )
        for d in receipt["detections"]:
            self.assertEqual(d["status"], "review-required")
            self.assertFalse(
                any(vector.iou(d["box"], n["box"]) >= 0.5 for n in intent["negatives"])
            )

    def test_frozen_replay_and_paired_denominators(self):
        d = json.loads(REPORT.read_text())
        old, new, paired = d["baseline"], d["enhanced"], d["paired"]
        previous = json.loads(
            (ROOT / "site/data/public-geometry/cad.json").read_text()
        )["fitted"]
        for field, value in old.items():
            self.assertEqual(value, previous[field])
        self.assertEqual(old["micro"]["tp"], paired["retained"] + paired["lost"])
        self.assertEqual(new["micro"]["tp"], paired["retained"] + paired["gained"])
        self.assertEqual(old["micro"]["fn"], paired["stillMissed"] + paired["gained"])
        self.assertEqual(new["micro"]["fn"], paired["stillMissed"] + paired["lost"])
        self.assertEqual(paired["lost"], 0)
        for name in old["perClass"]:
            a, b = old["perClass"][name], new["perClass"][name]
            self.assertEqual(a["tp"] + a["fn"], b["tp"] + b["fn"])
            if name != "sliding":
                self.assertEqual(a, b)
        self.assertEqual(
            new["negativeCrops"]["withFalseAlarm"]
            - old["negativeCrops"]["withFalseAlarm"],
            paired["newlyAlarmedNegativeCrops"],
        )
        self.assertEqual(
            new["negativeCrops"]["falseAlarmCandidates"]
            - old["negativeCrops"]["falseAlarmCandidates"],
            paired["additionalFalseOnNegativeCrops"],
        )
        self.assertEqual(
            new["micro"]["fp"] - old["micro"]["fp"], paired["extraFalsePredictions"]
        )
        cal = d["calibration"]
        best = max(
            (p for p in cal["points"] if (p["precision"] or 0) >= 0.8),
            key=lambda p: (p["f1"], p["precision"], p["threshold"]),
        )
        self.assertEqual(cal["selectedThreshold"], best["threshold"])


if __name__ == "__main__":
    unittest.main()
