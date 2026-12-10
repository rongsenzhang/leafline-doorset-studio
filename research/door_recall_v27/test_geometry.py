"""Only independently authored geometry is used in these tests."""

import json
from pathlib import Path
import unittest
import numpy as np
from geometry import (
    SCHEMA,
    load_model,
    normalise_shape,
    raw_candidates,
    selects,
    select_candidates,
)

# Asymmetry makes the mirrored and rotated branches observable.
SHAPE = [
    (0, 0, 10, 0),
    (0, 0.4, 4.8, 0.4),
    (0, 0.9, 4.8, 0.9),
    (0, 0.4, 0, 0.9),
    (4.8, 0.4, 4.8, 0.9),
    (4.8, -0.8, 10, -0.8),
    (4.8, -0.45, 10, -0.45),
    (4.8, -0.8, 4.8, -0.45),
    (10, -0.8, 10, -0.45),
]


def example():
    _, shape, length = normalise_shape(SHAPE)
    return load_model(
        {
            "schema": SCHEMA,
            "templates": [
                {
                    "shape": shape,
                    "shortest": length,
                    "longest": length,
                    "observations": 3,
                    "absent": 1,
                }
            ],
            "cutoff": 0.96,
        }
    )


class GeometryTest(unittest.TestCase):
    def test_reversing_endpoints_and_order_preserves_the_match(self):
        edges = np.asarray(SHAPE).reshape((-1, 2, 2))
        raw = raw_candidates(edges[::-1, ::-1], example())
        accepted = selects(raw, example())
        self.assertEqual(len(accepted), 1)
        self.assertTrue(np.allclose(accepted[0][0], (0, -0.8, 10, 0.9)))
        self.assertEqual(accepted[0][1], 1)
        self.assertEqual(select_candidates(raw, example()), [(1.0, accepted[0][0])])

    def test_transform_from_source_geometry(self):
        edges = np.asarray(SHAPE).reshape((-1, 2, 2))
        angle = 0.59
        matrix = (
            np.array([[np.cos(angle), np.sin(angle)], [np.sin(angle), -np.cos(angle)]])
            * 1.21
        )
        edges = edges @ matrix + [52.0, 31.0]
        expected = np.r_[
            edges.reshape(-1, 2).min(axis=0), edges.reshape(-1, 2).max(axis=0)
        ]
        matches = selects(raw_candidates(edges, example()), example())
        self.assertEqual(len(matches), 1)
        self.assertTrue(np.allclose(matches[0][0], expected))

    def test_no_annotated_graph_or_geometry_required_at_inference(self):
        self.assertEqual(raw_candidates([], example()), [])
        self.assertEqual(
            raw_candidates(
                [((0, 0), (10, 0)), ((0, 1), (10, 1)), ((0, 2), (10, 2))], example()
            ),
            [],
        )
        self.assertEqual(selects([((0, 0, 1, 1), 0.959)], example()), [])
        self.assertEqual(
            selects([((0, 0, 1, 1), 0.96)], example()), [((0, 0, 1, 1), 0.96)]
        )

    def test_integrated_calibration_report_contains_aggregate_results_only(self):
        root = Path(__file__).resolve().parents[2]
        data = json.loads(
            (root / "site/data/sliding-geometry-calibration-v27.json").read_text()
        )
        self.assertEqual(data["partition"], "calibration")
        self.assertEqual((data["crops"], data["doorNegativeCrops"]), (134, 26))
        registered = [(53, 11, 52), (71, 18, 34), (87, 20, 18)]
        for stage, expected in zip(
            ["v26", "rescored", "geometry"], registered, strict=True
        ):
            row = data["integratedStages"][stage]
            self.assertEqual(
                tuple(row["sliding"][k] for k in ["tp", "fp", "fn"]), expected
            )
            self.assertEqual(
                (row["doorNegativeCropsFlagged"], row["proposalsOnDoorNegative"]),
                (1, 3),
            )
            self.assertEqual(row["slidingProposalsOnDoorNegative"], 0)
        for private in [
            '"templates"',
            '"shape"',
            '"truth"',
            '"crop"',
            ".svg",
            '"trees"',
        ]:
            self.assertNotIn(private, json.dumps(data))
        self.assertEqual(len(data["modelSha256"]["geometry"]), 64)

    def test_reference_extraction_is_fit_only(self):
        from geometry_fit import annotated_lines
        from xml.etree import ElementTree as ET
        import sys

        sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
        from public_geometry.vector import parse

        root = ET.Element("svg", viewBox="0 0 140 140")
        for x1, y1, x2, y2 in SHAPE:
            ET.SubElement(
                root, "path", d=f"M{x1} {y1} L{x2} {y2}", semanticId="3", instanceId="8"
            )
        source = ET.tostring(root)
        self.assertEqual(len(annotated_lines(source)[0]), len(SHAPE))
        labelled, _, _ = parse(source)
        for edge in list(root):
            edge.set("semanticId", "4")
            edge.set("instanceId", "6")
        changed, _, _ = parse(ET.tostring(root))
        self.assertEqual(
            raw_candidates(labelled.lines, example()),
            raw_candidates(changed.lines, example()),
        )
        self.assertEqual(annotated_lines(ET.tostring(root)), [])


if __name__ == "__main__":
    unittest.main()
