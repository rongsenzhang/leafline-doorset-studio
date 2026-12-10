import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

from drawing_sources import read_drawing

SAMPLE = Path(__file__).resolve().parents[1] / "site/sample/drawings"
LABELS = ["D01", "D02", "D03", "D04"]


class DrawingSources(unittest.TestCase):
    def test_checked_in_receipts_match_input_bytes(self):
        for kind in ["dxf", "ifc", "scan"]:
            receipt = json.loads((SAMPLE / (kind + "-marks.json")).read_text())
            digest = hashlib.sha256((SAMPLE / receipt["source"]["name"]).read_bytes()).hexdigest()
            self.assertEqual(receipt["source"]["sha256"], digest)
            self.assertEqual(sorted(r["mark"] for r in receipt["marks"]), LABELS)

    @unittest.skipUnless(importlib.util.find_spec("ezdxf"), "Install the drawing reader requirements")
    def test_dxf_skips_the_note_layer(self):
        path = SAMPLE / "west-wing.dxf"
        data = read_drawing(path, "West Wing", "Ground floor", "DOOR_MARKS")
        self.assertEqual(data, json.loads((SAMPLE / "dxf-marks.json").read_text()))
        notes = read_drawing(path, "West Wing", "Ground floor", "NOTES")
        self.assertEqual([r["mark"] for r in notes["marks"]], ["D77"])
        with self.assertRaises(ValueError):
            read_drawing(path, "West Wing", "Ground floor")

    @unittest.skipUnless(importlib.util.find_spec("ifcopenshell"), "Install the drawing reader requirements")
    def test_ifc_reads_actual_ifcdoor_and_storey(self):
        data = read_drawing(SAMPLE / "west-wing.ifc", "West Wing")
        self.assertEqual(data, json.loads((SAMPLE / "ifc-marks.json").read_text()))
        self.assertTrue(all(r["level"] == "Ground floor" for r in data["marks"]))
        self.assertEqual(len({r["entityId"] for r in data["marks"]}), 4)

    @unittest.skipUnless(importlib.util.find_spec("rapidocr_onnxruntime"), "Install the drawing reader requirements")
    def test_actual_ocr_on_image_and_image_only_pdf(self):
        from PIL import Image
        image = SAMPLE / "west-wing-label-scan.png"
        with tempfile.TemporaryDirectory() as folder:
            pdf = Path(folder) / "scan.pdf"
            with Image.open(image) as src:
                src.save(pdf, "PDF", resolution=150)
            for path in (image,pdf):
                result = read_drawing(path, "West Wing", "Ground floor")
                self.assertEqual(sorted(r["mark"] for r in result["marks"]), LABELS)
                for r in result["marks"]:
                    self.assertEqual(r["page"], 1)
                    self.assertLessEqual(r["x"] + r["width"], r["pageWidth"])
                    self.assertLessEqual(r["y"] + r["height"], r["pageHeight"])
                self.assertTrue(result["warnings"])
