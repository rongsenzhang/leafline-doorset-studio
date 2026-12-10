"""Run with the pinned recall environment: python research/door_recall_v27/diagnose_tests.py."""

import json
import unittest
from pathlib import Path

from diagnose_v26 import IOU, MODEL_SHA, STAGES, replay_passes, stages, v26
from diagnose_scores import describe

ROOT = Path(__file__).resolve().parents[2]


class ReproductionChecks(unittest.TestCase):
    def test_nms_can_remove_only_valid_localization(self):
        target = v26.vector.Target(2, (0, 0, 10, 10))
        chosen, kept = replay_passes(
            [(5, 0, 15, 10), (2, 0, 12, 10)], [0.98, 0.91], {7: target}
        )
        self.assertEqual(kept, [0])
        self.assertEqual(chosen[1]["suppressedByRank"], 0)
        self.assertGreater(IOU(chosen[0]["box"], chosen[1]["box"]), 0.4)
        self.assertNotIn(7, chosen[0]["overlaps"])
        self.assertIn(7, chosen[1]["overlaps"])
        self.assertEqual(stages(True, [1], [], None), "suppressed_nms")

    def test_one_box_covers_two_targets_but_is_credited_once_with_original_index_tiebreak(
        self,
    ):
        targets = {
            8: v26.vector.Target(2, (2, 0, 12, 10)),
            3: v26.vector.Target(2, (0, 0, 10, 10)),
        }
        candidates, kept = replay_passes([(1, 0, 11, 10)], [0.94], targets)
        self.assertEqual(kept, [0])
        self.assertEqual(set(candidates[0]["overlaps"]), {3, 8})
        self.assertEqual(candidates[0]["assignedTargetIndex"], 3)
        self.assertEqual(stages(True, [0], [0], None), "assignment_competition")
        self.assertEqual(stages(True, [0], [0], 0), "matched")

    def test_strict_nms_and_inclusive_matching_edges(self):
        candidates, kept = replay_passes(
            [(0, 0, 7, 1), (3, 0, 10, 1)], [0.98, 0.90], {}
        )
        self.assertEqual(IOU(candidates[0]["box"], candidates[1]["box"]), 0.40)
        self.assertEqual(kept, [0, 1])
        pair, _ = replay_passes(
            [(0, 0, 3, 1)], [0.90], {50: v26.vector.Target(2, (1, 0, 4, 1))}
        )
        self.assertEqual(pair[0]["overlaps"][50], 0.50)
        self.assertEqual(pair[0]["assignedTargetIndex"], 50)
        self.assertEqual(stages(None, [], [], None), "no_raw")
        self.assertEqual(stages({"score": 0.0}, [], [], None), "below_score")

    def test_released_counts_reconcile_to_previous_benchmark(self):
        d = json.loads((ROOT / "site/data/door-diagnostics-v26.json").read_bytes())
        v = json.loads((ROOT / "site/data/door-recall-v26.json").read_bytes())
        counts = d["exclusiveOutcomes"]
        self.assertEqual(set(counts), set(STAGES))
        self.assertEqual(d["frozenModelSha256"], MODEL_SHA)
        self.assertEqual(sum(counts.values()), v["proposalAudit"]["sourceSliding"])
        self.assertEqual(counts["no_raw"], v["proposalAudit"]["withoutCandidate"])
        self.assertEqual(counts["matched"], v["enhanced"]["perClass"]["sliding"]["tp"])
        self.assertEqual(
            counts["below_score"]
            + counts["suppressed_nms"]
            + counts["assignment_competition"],
            v["proposalAudit"]["coveredButUnmatched"],
        )
        bins = d["belowCutoffBestVote"]["intervals"]
        self.assertEqual(sum(v["instances"] for v in bins), counts["below_score"])
        self.assertEqual(
            [(b["lowerInclusive"], b["upperExclusive"]) for b in bins],
            [(0, 0.25), (0.25, 0.50), (0.50, 0.75), (0.75, 0.90)],
        )
        for key, r in d["nmsReview"]["ranges"].items():
            self.assertLessEqual(r["min"], r["max"])
        self.assertLess(d["nmsReview"]["ranges"]["retainedToTargetIoU"]["max"], 0.50)
        self.assertEqual(describe([0.0, 1.0])["median"], 0.5)


if __name__ == "__main__":
    unittest.main()
