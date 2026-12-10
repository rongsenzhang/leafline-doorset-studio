import json
import unittest
from collections import Counter

from extract import COUNT_FIELDS, OUTPUT, PUBLISHED_KINDS, rings_from_wkt


class GeometryExhibitTests(unittest.TestCase):
    def test_selected_floors_and_source_rows(self):
        doc = json.loads(OUTPUT.read_text(encoding="utf-8"))
        self.assertEqual(doc["source"]["doi"], "10.5281/zenodo.7788422")
        self.assertEqual(doc["source"]["license"], "CC BY 4.0")
        self.assertEqual(doc["units"], "metres")
        self.assertEqual([(f["siteId"], f["buildingId"], f["planId"], f["floorId"])
                          for f in doc["floors"]],
                         [(210, 399, 1054, 1588), (127, 164, 42759, 49464),
                          (1042, 2144, 5945, 9706)])
        seen_rows = set()
        for floor in doc["floors"]:
            count = Counter(item["kind"] for item in floor["features"])
            self.assertEqual(floor["counts"],
                             {v: count[k] for k, v in COUNT_FIELDS.items()})
            self.assertEqual(count["room"], floor["sourceEntityCounts"]["area"])
            self.assertEqual(count["door"] + count["entranceDoor"] + count["window"],
                             floor["sourceEntityCounts"]["opening"])
            x0, y0, x1, y1 = floor["bounds"]
            for entity in floor["features"]:
                self.assertNotIn(entity["sourceRow"], seen_rows)
                seen_rows.add(entity["sourceRow"])
                if entity["kind"] != "room":
                    self.assertIn((entity["subtype"], entity["kind"]),
                                  [(key[1], val) for key, val in PUBLISHED_KINDS.items()])
                for ring in entity["polygon"]:
                    self.assertGreaterEqual(len(ring), 4)
                    self.assertEqual(ring[0], ring[-1])
                    for x, y in ring:
                        self.assertTrue(x0 <= x <= x1 and y0 <= y <= y1)

    def test_rounding_and_polygon_interiors(self):
        poly = "POLYGON ((0 0, 10 0, 0 10, 0 0), (2 3, 3.12561 3, 2 4, 2 3))"
        exterior, interior = rings_from_wkt(poly)
        self.assertEqual(len(exterior), 4)
        self.assertEqual(interior[1], [3.126, 3.0])
        with self.assertRaises(ValueError):
            rings_from_wkt("POINT (1 2)")


if __name__ == "__main__":
    unittest.main()
