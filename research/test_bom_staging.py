"""Run with python3 -m unittest discover -s research -p test_bom_staging.py."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from copy import deepcopy
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import unittest

import bom_staging as staging

ROOT = Path(__file__).resolve().parents[1]


def receipt(rev="A", digest="a" * 64):
    rows = []
    for pos, level in enumerate(("Lower", "Upper"), 1):
        rows.append({
            "traceId": f"DEMO-{digest[:16].upper()}-{pos:03d}", "project": "Rook", "level": level,
            "opening": "D07", "category": "Hardware pack", "openingQuantity": 1,
            "nominalWidthMm": None, "nominalHeightMm": None, "dimensionBasis": "Source measurements only",
            "sourceWidthAsRecorded": "926 mm", "sourceHeightAsRecorded": 2040, "componentSKU": None,
            "componentQuantity": None, "manufacturingDimensions": None, "budgetUnitAllowanceGBP": None,
            "rateId": None, "sourceRefs": [{"id": f"row-{pos}", "title": "schedule.xlsx",
                "locator": f"Rev {rev}!B{pos + 1}", "quote": "width = 926 mm", "documentId": "workbook",
                "sha256": digest}], "unresolved": ["Machining detail missing."], "productionReleased": False,
        })
    return {"schema": staging.FORMAT, "caseDigest": digest, "scope": "Visitor review", "revision": f"Rev {rev}",
            "productionReleased": False, "lines": rows}


class BomStagingTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.database = Path(self.tmp.name) / "bom.sqlite"

    def query(self, sql):
        with closing(sqlite3.connect(self.database)) as db:
            return db.execute(sql).fetchall()

    def test_two_floors_and_versions_preserve_scoped_evidence_and_unknowns(self):
        a, b = receipt(), receipt("B", "b" * 64)
        first, _ = staging.stage(self.database, a)
        second, _ = staging.stage(self.database, b)
        self.assertNotEqual(first, second)
        records = staging.status(self.database)
        self.assertEqual([(r[1],r[2],r[3],r[4]) for r in records],
                         [(v, "Rook", level, "D07") for v in ["Rev A", "Rev B"] for level in ["Lower", "Upper"]])
        self.assertEqual(len(staging.status(self.database, a["lines"][0]["traceId"])), 1)
        evidence = self.query("""SELECT l.level,s.locator,s.document_sha256 FROM bom_lines l
            JOIN bom_line_sources j USING(snapshot_id,line_number) JOIN bom_sources s USING(snapshot_id,source_id)
            ORDER BY snapshot_id,line_number""")
        self.assertEqual(evidence, [(level,f"Rev {rev}!B{i}",d * 64)
            for rev,d in (("A","a"),("B","b")) for i,level in ((2,"Lower"),(3,"Upper"))])
        self.assertEqual(self.query("""SELECT DISTINCT nominal_width_mm, budget_unit_pence, component_sku,
            manufacturing_dimensions, production_released, width_as_recorded_json, height_as_recorded_json
            FROM bom_lines"""), [(None,None,None,None,0,'"926 mm"',"2040")])
        self.assertEqual([json.loads(r[0]) for r in self.query("SELECT payload_json FROM bom_snapshots ORDER BY snapshot_id")], [a,b])

    def test_equivalent_json_is_idempotent_under_concurrent_imports(self):
        doc = receipt()
        with ThreadPoolExecutor(2) as pool:
            results = list(pool.map(lambda _: staging.stage(self.database, doc), range(2)))
        self.assertEqual(sorted(results), [(1,False),(1,True)])
        reversed_keys = dict(reversed(list(doc.items())))
        self.assertEqual(staging.stage(self.database, reversed_keys), (1, False))
        self.assertEqual(self.query("SELECT COUNT(*) FROM bom_lines"), [(2,)])

    def test_bad_later_row_rolls_back_all_snapshot_sources_and_lines(self):
        staging.stage(self.database, receipt())
        bad = receipt("B", "b" * 64)
        bad["lines"][1]["productionReleased"] = True
        with self.assertRaisesRegex(ValueError, "release"):
            staging.stage(self.database, bad)
        for table, count in [("bom_snapshots",1),("bom_lines",2),("bom_sources",2),("bom_line_sources",2)]:
            self.assertEqual(self.query(f"SELECT COUNT(*) FROM {table}"), [(count,)])
        good = receipt("B", "b" * 64)
        self.assertEqual(staging.stage(self.database, good), (2,True))

    def test_refuses_conflicting_scope_or_evidence_and_manufacturing_assertions(self):
        original = receipt()
        for mutation, reason in [
            (lambda x: x.update(productionReleased=True), "production release"),
            (lambda x: x["lines"][0].update(componentSKU="LIVE-1"), "manufacturing"),
            (lambda x: x["lines"][1].update(traceId=x["lines"][0]["traceId"]), "scope"),
            (lambda x: x["lines"][1].update(level="Lower"), "scope"),
            (lambda x: x["lines"][0].update(traceId="DEMO-"+"F"*16+"-001"), "case digest"),
            (lambda x: x["lines"][1]["sourceRefs"][0].update(id="row-1"), "provenance"),
        ]:
            with self.subTest(reason=reason):
                doc = deepcopy(original)
                mutation(doc)
                with self.assertRaisesRegex(ValueError, reason):
                    staging.stage(self.database, doc)
        staging.stage(self.database, original)
        edited = deepcopy(original)
        edited["lines"][0]["sourceRefs"][0]["quote"] = "Changed"
        with self.assertRaisesRegex(ValueError, "existing case digest"):
            staging.stage(self.database, edited)
        self.assertEqual(staging.status(self.database)[0][1], "Rev A")

    def test_duplicate_json_keys_and_invalid_currency(self):
        file = Path(self.tmp.name) / "invalid.json"
        file.write_text('{"schema":"first","schema":"second"}')
        with self.assertRaisesRegex(ValueError, "Duplicate JSON key"):
            staging.read_export(file)
        doc = receipt()
        doc["lines"][1].update(budgetUnitAllowanceGBP="17.514", rateId="R-1")
        with self.assertRaisesRegex(ValueError, "GBP"):
            staging.stage(self.database, doc)

    @unittest.skipUnless(shutil.which("node"), "Actual handover export requires the repo's Node runtime")
    def test_real_handover_bom_contract(self):
        js = """
        import {readFile} from 'node:fs/promises';
        import {loadQuoteCase} from './site/quote-case.mjs';
        import * as assembly from './site/assembly.mjs';
        import {workedSource,openRecord,exportReview} from './site/handover-domain.mjs';
        const quote=await loadQuoteCase({readText:path=>readFile('site/'+path,'utf8')});
        const pack = async input=>JSON.parse(exportReview(await openRecord(input,{quote,assembly}),'bom-json').text);
        console.log(JSON.stringify(await Promise.all([workedSource(quote,0),workedSource(quote,3),
          {schema:'leafline.assembly-inputs.v2.3',opening:'D11',inputs:{}},
          {schema:'leafline.hardware-inputs.v2.3',opening:'D05',inputs:{widthBasis:'leaf',widthMm:1150,weightKg:86}}
        ].map(pack))));
        """
        run = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT,
                             check=True, capture_output=True, text=True)
        docs = json.loads(run.stdout)
        for doc in docs:
            self.assertTrue(staging.stage(self.database, doc)[1])
        self.assertEqual([row[0] for row in self.query("SELECT COUNT(*) FROM bom_lines GROUP BY snapshot_id ORDER BY snapshot_id")],
                         [6,6,1,1])
        self.assertEqual(self.query("""SELECT budget_unit_pence FROM bom_lines WHERE snapshot_id=2
            AND opening='D02' AND category='Hardware pack'"""), [(2700,)])
        self.assertTrue(all(r[7]>0 for r in staging.status(self.database)))


if __name__ == "__main__":
    unittest.main()
