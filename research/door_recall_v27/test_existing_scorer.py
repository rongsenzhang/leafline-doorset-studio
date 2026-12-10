"""Small authored regression cases for v2.7 existing-candidate rescue."""

from pathlib import Path
import sys
import unittest

try:
    import numpy as np
except ImportError:
    np = None


@unittest.skipIf(np is None, "Requires NumPy in the local recall environment")
class ExistingScorerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import scorer

        cls.impl = scorer

    def test_high_secondary_vote_cannot_replace_original(self):
        s = self.impl
        boxes = [(0, 0, 10, 1), (0.2, 0, 10.2, 1), (20, 0, 30, 1), (40, 0, 50, 1)]
        old = np.array([0.90, 0.62, 0.30, 0.30])
        rescue = np.array([0.3, 0.99, 0.55, 0.55])
        protected = s.keep(boxes, old, 0.90)
        self.assertEqual(protected, [(0.90, boxes[0])])
        self.assertEqual(
            s.keep(boxes, rescue, 0.55, protected), [(0.55, boxes[2]), (0.55, boxes[3])]
        )

    def test_unchanged_original_votes_and_stable_ties(self):
        s = self.impl
        boxes = [
            (10, 10, 14, 11),
            (10.1, 10, 14.1, 11),
            (30, 10, 34, 11),
            (50, 10, 54, 11),
        ]
        scores = np.array([0.98, 0.97, 0.90, 0.89])
        expected = [(score, c.box) for score, c in s.v26.sliders(boxes, scores, 0.90)]
        self.assertEqual(s.keep(boxes, scores, 0.90), expected)
        x = s.keep(list(reversed(boxes)), np.asarray([0.92] * 4), 0.90)
        y = s.keep(boxes, np.array([0.92] * 4), 0.90)
        self.assertEqual(x, y)

    def test_rule_can_disable_rescue(self):
        s = self.impl
        r = ([(0.0, 0, 10, 2)], np.array([0.8]), [], [], True)
        _, selected = s.curve([r], (0.5, 0.9))
        self.assertIsNone(selected)


if __name__ == "__main__":
    unittest.main()
