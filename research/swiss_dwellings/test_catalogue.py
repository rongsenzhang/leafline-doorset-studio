import csv
import io
import json
import unittest
from collections import Counter

from catalogue import COLUMNS, OUTPUT, build
from export_floor import export
from extract import OUTPUT as EXHIBIT


class FullCatalogueTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.catalogue = json.loads(OUTPUT.read_text(encoding="utf-8"))
        cls.floors = [dict(zip(COLUMNS, row)) for row in cls.catalogue["floors"]]

    def test_source_and_full_release_counts(self):
        source = self.catalogue["source"]
        self.assertEqual(source["doi"], "10.5281/zenodo.7788422")
        self.assertEqual(source["archiveMd5"], "3b7915ecd5bf8e492a3e78c598b74123")
        self.assertEqual(source["license"], "CC BY 4.0")
        self.assertEqual(self.catalogue["columns"], COLUMNS)
        self.assertEqual(self.catalogue["totals"], {
            "sites": 1466, "buildings": 3184, "plans": 8941, "floors": 13905,
            "geometryRows": 3255905, "areas": 522183, "separators": 1700813, "walls": 1519546,
            "features": 317973, "openings": 714936, "doors": 346079, "entranceDoors": 108776,
            "windows": 260081,
        })
        entity_totals = self.catalogue["sourceSubtypes"]
        self.assertEqual(sum(sum(v.values()) for v in entity_totals.values()), 3255905)
        self.assertEqual(entity_totals["opening"], {"DOOR": 346079, "ENTRANCE_DOOR": 108776, "WINDOW": 260081})

    def test_all_floor_keys_entity_partitions_and_source_rows(self):
        source_rows = set()
        keys = set()
        counts = Counter()
        for floor in self.floors:
            key = tuple(floor[name] for name in COLUMNS[:4])
            keys.add(key)
            source_rows.add(floor["firstSourceRow"])
            self.assertTrue(2 <= floor["firstSourceRow"] <= 3255906)
            self.assertEqual(floor["geometryRows"], sum(floor[n] for n in ["areas", "separators", "features", "openings"]))
            self.assertEqual(floor["openings"], floor["doors"] + floor["entranceDoors"] + floor["windows"])
            self.assertLessEqual(floor["walls"], floor["separators"])
            counts.update({name: floor[name] for name in COLUMNS[5:]})
        self.assertEqual(len(self.floors), len(keys))
        self.assertEqual(len(keys), len(source_rows))
        for name, total in counts.items():
            self.assertEqual(total, self.catalogue["totals"][name])
        for col_count, metric in ((1, "sites"), (2, "buildings"), (3, "plans"), (4, "floors")):
            self.assertEqual(len({k[:col_count] for k in keys}), self.catalogue["totals"][metric])

    def test_geometry_exhibit_agrees_with_aggregate_for_each_preview_floor(self):
        samples = json.loads(EXHIBIT.read_text(encoding="utf-8"))["floors"]
        indexed = {f["floorId"]: f for f in self.floors}
        for sample in samples:
            record = indexed[sample["floorId"]]
            for field in COLUMNS[:4]:
                self.assertEqual(sample[field], record[field])
            for field in ("walls", "doors", "entranceDoors", "windows"):
                self.assertEqual(sample["counts"][field], record[field])
            self.assertEqual(sample["counts"]["rooms"], record["areas"])
            self.assertEqual(sum(sample["sourceEntityCounts"].values()), record["geometryRows"])

    def test_streaming_export_preserves_original_wkt_and_intermixed_floor_rows(self):
        raw = io.StringIO()
        writer = csv.writer(raw)
        writer.writerow(["apartment_id", "site_id", "building_id", "plan_id", "floor_id", "unit_id",
                         "area_id", "unit_usage", "entity_type", "entity_subtype", "geometry", "elevation", "height"])
        wkt = "POLYGON ((0.000000010 2, 3 2, 0 3, 0.000000010 2))"
        for floor, kind, label in ((12, "area", "ROOM"), (13, "opening", "WINDOW"), (12, "opening", "DOOR")):
            writer.writerow(["sample", 1, 2, 3, floor, "", "", "", kind, label, wkt, "0.0", "2.00"])
        result = build(io.StringIO(raw.getvalue()))
        self.assertEqual(result["floors"][0][4:7], [2, 2, 1])
        destination = io.StringIO()
        self.assertEqual(export(io.StringIO(raw.getvalue()), destination, (1, 2, 3, 12)), 2)
        records = list(csv.DictReader(io.StringIO(destination.getvalue())))
        self.assertEqual([r["source_row"] for r in records], ["2", "4"])
        self.assertTrue(all(r["geometry"] == wkt and r["height"] == "2.00" for r in records))
        self.assertEqual([r["entity_subtype"] for r in records], ["ROOM", "DOOR"])
        self.assertEqual(export(io.StringIO(raw.getvalue()), io.StringIO(), (1, 2, 3, 99)), 0)
