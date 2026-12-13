"""Exercise stage boundaries and conflicting swing labels on authored boxes."""

import unittest

from diagnose_swing import partition, summary, vector


def candidate(kind, box, score, *arcs):
    return vector.Candidate(kind, box, (score,), arcs)


def label(kind, box):
    return vector.Target(kind, box)


def diagnose(targets, raw):
    return [summary(row) for row in partition(targets, raw, lambda c: c.features[0])]


class SwingTraceTests(unittest.TestCase):
    def test_missing_type_and_false_box_use_separate_denominators(self):
        box = (0, 0, 10, 10)
        single, double = diagnose([label(1, box)], [candidate(0, box, -2, 1)])
        self.assertEqual(double["misses"]["noTypedProposal"], 1)
        self.assertEqual(double["otherTypeRawOnlyWithinNoTypedProposal"], 1)
        self.assertEqual(single["falseBoxes"]["otherSwing"], 1)

    def test_score_suppression_and_assignment_each_charge_once(self):
        left = (0, 0, 5, 10)
        right = (5, 0, 10, 10)
        full = (0, 0, 10, 10)
        labels = [label(0, left), label(0, left), label(0, right), label(1, full)]
        raw = [candidate(0, left, -2, 1), candidate(0, right, -2.1, 2),
               candidate(1, full, -2, 1, 2)]
        single, double = diagnose(labels, raw)
        self.assertEqual(single["misses"]["belowScore"], 1)
        self.assertEqual(single["misses"]["lostAssignment"], 1)
        self.assertEqual(double["misses"]["suppressed"], 1)
        self.assertEqual(double["topCandidateBlockerWithinSuppressed"]["sharedArcOtherType"], 1)
        self.assertEqual(single["tp"], 1)

    def test_low_overlap_is_not_a_type_error(self):
        labels = [label(1, (0, 0, 10, 10))]
        raw = [candidate(0, (0, 0, 4.99, 10), 1, 1)]
        single, double = diagnose(labels, raw)
        self.assertEqual(single["falseBoxes"]["noDoorOverlap"], 1)
        self.assertEqual(double["otherTypeRawOnlyWithinNoTypedProposal"], 0)
