"""Regressions for the public geometry benchmark. Fixtures are original geometric toy shapes."""

import json
import math
from pathlib import Path
import unittest

if __package__:
    from .public_geometry import cad, swiss, vector
else:
    from public_geometry import cad, swiss, vector

RESEARCH = Path(__file__).resolve().parent

DATA = RESEARCH.parent / "site/data/public-geometry"
PATHS = [
    ("M 10,0 A 10,10 0 0,1 0,10", "1", "9"),
    ("M 0,0 L 0,10", "1", "9"),
    ("M 10,0 A 10,10 0 0,0 20,10", "2", "10"),
    ("M 20,0 L 20,10", "2", "10"),
]


def svg(paths, labelled=True):
    nodes = []
    for shape, kind, ident in paths:
        labels = f' semanticId="{kind}" instanceId="{ident}"' if labelled else ""
        nodes.append(
            f'<path d="{shape}" stroke="{"blue" if labelled else "red"}"{labels}/>'
        )
    return (
        '<svg viewBox="0 0 140 140" xmlns="http://www.w3.org/2000/svg"><g>'
        + "".join(nodes)
        + "</g></svg>"
    ).encode()


def polygons(xy):
    return "POLYGON ((" + ", ".join(f"{x:.12f} {y:.12f}" for x, y in xy + xy[:1]) + "))"


class GeometryChecks(unittest.TestCase):
    def test_hidden_labels_and_styles_leave_candidate_geometry_unchanged(self):
        original, targets, labelled = vector.parse(svg(PATHS))
        self.assertTrue(labelled)
        self.assertEqual([t.kind for t in targets], [0, 1])
        hidden, no_targets, labelled = vector.parse(svg(list(reversed(PATHS)), False))
        self.assertFalse(labelled)
        self.assertEqual(no_targets, [])
        self.assertEqual(hidden.fingerprint, original.fingerprint)

        def observations(geom):
            return sorted(
                (c.kind, c.box, c.features)
                for c in vector.propose(geom.lines, geom.arcs)
            )

        result = observations(original)
        self.assertEqual(observations(hidden), result)
        self.assertEqual([row[0] for row in result], [0, 0, 1])
        relabelled = [(shape, "5", ident) for shape, _, ident in PATHS]
        geometry, targets, _ = vector.parse(svg(relabelled))
        self.assertEqual([t.kind for t in targets], [4, 4])
        self.assertEqual(observations(geometry), result)

    def test_svg_arc_geometry_and_unsupported_elements(self):
        arc = vector.arc_geometry((10, 0), (0, 10), 10, 10, 0, 0, 1)
        self.assertAlmostEqual(arc.sweep, 90)
        for actual, expected in zip(arc.bounds, (0, 0, 10, 10)):
            self.assertAlmostEqual(actual, expected)
        large = vector.arc_geometry((10, 0), (0, 10), 10, 10, 0, 1, 0)
        self.assertAlmostEqual(large.sweep, 270)
        for actual, expected in zip(large.bounds, (-10, -10, 10, 10)):
            self.assertAlmostEqual(actual, expected)
        with self.assertRaisesRegex(ValueError, "group transform"):
            vector.parse(svg(PATHS).replace(b"<g>", b'<g transform="rotate(20)">'))

    def test_matching_type_duplicates_and_misses(self):
        box, far = (0, 0, 10, 10), (20, 0, 30, 10)
        targets = [vector.Target(0, box), vector.Target(2, far)]
        predicted = [
            vector.Candidate(0, box, (), ()),
            vector.Candidate(0, box, (), ()),
            vector.Candidate(1, far, (), ()),
        ]
        typed = cad.score_one(targets, predicted, typed=True)
        self.assertEqual(typed[:3], [[1, 1, 0], [0, 1, 0], [0, 0, 1]])
        location = cad.score_one(targets, predicted, typed=False)
        self.assertEqual(list(map(sum, zip(*location))), [2, 1, 0])
        self.assertEqual(vector.iou(box, far), 0)

    def test_duplicate_and_contradictory_crops_and_missing_labels(self):
        target = vector.Target(1, (0, 0, 1, 1))

        def row(name, digest, targets, labelled=True):
            return cad.Row(name, "grp", digest, targets, labelled, [])

        rows = [
            row("a", "a", [target]),
            row("b", "a", [target]),
            row("c", "c", []),
            row("d", "c", [target]),
            row("e", "e", []),
            row("f", "f", [], False),
            row("g", "g", [target]),
        ]
        kept, reasons, _ = cad.prepare(rows, {"g"})
        self.assertEqual([r.name for r in kept], ["a", "e"])
        self.assertEqual(
            dict(reasons),
            {
                "geometrySeenInDevelopment": 1,
                "exactGeometryCopies": 1,
                "noSuppliedLabels": 1,
                "conflictingCopies": 2,
            },
        )

    def test_swiss_orientation_translation_and_holes(self):
        points = [(0, 0), (1.36, 0), (1.36, 0.13), (0, 0.13)]
        angle = math.pi / 5
        moved = [
            (
                8 + x * math.cos(angle) - y * math.sin(angle),
                102 + x * math.sin(angle) + y * math.cos(angle),
            )
            for x, y in points
        ]
        self.assertEqual(swiss.bins(polygons(points)), swiss.bins(polygons(moved)))
        a, b, fill = swiss.shape(
            "POLYGON ((0 0, 2 0, 2 1, 0 1, 0 0), (0.5 0.25, 1.5 0.25, 1.5 0.75, 0.5 0.75, 0.5 0.25))"
        )
        self.assertEqual((a, b, fill), (2, 1, 0.75))
        self.assertEqual(
            [swiss.fold(site) for site in ("210", "127", "1042")], [4, 2, 4]
        )
        with self.assertRaises(ValueError):
            swiss.shape("POINT (1 2)")

    def test_published_denominators_and_negative_crops(self):
        c = json.loads((DATA / "cad.json").read_text())
        audit = c["groundTruthAudit"]
        self.assertEqual(
            (audit["verifiedCrops"], audit["verifiedNegativeCrops"]), (3283, 1034)
        )
        for method in ("baseline", "fitted"):
            values = c[method]
            for k in ("tp", "fp", "fn"):
                self.assertEqual(
                    values["micro"][k], sum(m[k] for m in values["perClass"].values())
                )
            self.assertEqual(
                audit["classSupport"],
                {k: m["tp"] + m["fn"] for k, m in values["perClass"].items()},
            )
            self.assertEqual(
                values["negativeCrops"]["crops"], audit["verifiedNegativeCrops"]
            )
        self.assertEqual(
            c["split"]["test"]["annotatedDoors"], sum(audit["classSupport"].values())
        )
        self.assertEqual(c["split"]["overlappingFitTestPrefixes"], 0)
        self.assertEqual(
            [c["fitted"]["perClass"][k]["tp"] for k in vector.NAMES[2:]], [0] * 4
        )

        s = json.loads((DATA / "swiss.json").read_text())
        self.assertEqual(
            s["split"]["trainingOpenings"] + s["split"]["testOpenings"], 714936
        )
        self.assertEqual(s["split"]["sharedSites"], 0)
        for method in ("geometryModel", "baseline"):
            report = s[method]
            self.assertEqual(report, swiss.report(report["matrix"]))
            self.assertEqual(
                sum(map(sum, report["matrix"])), s["split"]["testOpenings"]
            )


if __name__ == "__main__":
    unittest.main()
