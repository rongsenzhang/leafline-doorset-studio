import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from drawing_sources import load_mark_list, read_drawing

SAMPLE = Path(__file__).resolve().parents[1] / "site/sample/drawings"
LABELS = ["D01", "D02", "D03", "D04"]


class DrawingSources(unittest.TestCase):
    def test_schedule_list_normalisation_limits_and_invalid_values(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "marks.txt"
            payload = "\ufeff  g01  \r\n\r\nG01\n01.12\n113.a\n101A\nL1-04\n".encode("utf-8")
            path.write_bytes(payload)
            marks, digest = load_mark_list(path)
            self.assertEqual(marks, {"G01", "01.12", "113.A", "101A", "L1-04"})
            self.assertEqual(digest, hashlib.sha256(payload).hexdigest())
            for invalid in ("FD30S", "ei60", "E90", "926mm", "35DB", "7.5kg", "2027-02-18",
                            "G01/G02", "G01 extra", "MARK", "1..20", "A" * 32 + "1", "=G01"):
                with self.subTest(invalid=invalid):
                    path.write_text("G01\n\n" + invalid, encoding="utf-8")
                    with self.assertRaisesRegex(ValueError, "line 3"):
                        load_mark_list(path)
            for payload, message in [(b"\n ", "1 and 5,000"), (b"\xff", "UTF-8"),
                                     (b"G01\n" * 262145, "1 MiB")]:
                path.write_bytes(payload)
                with self.assertRaisesRegex(ValueError, message):
                    load_mark_list(path)
            path.write_text("".join(f"G{i}\n" for i in range(5000)), encoding="utf-8")
            self.assertEqual(len(load_mark_list(path)[0]), 5000)
            with path.open("a", encoding="utf-8") as out:
                out.write("G5000\n")
            with self.assertRaisesRegex(ValueError, "1 and 5,000"):
                load_mark_list(path)

    @unittest.skipUnless(importlib.util.find_spec("ezdxf"), "Install the drawing reader requirements")
    def test_custom_marks_in_dxf_text_mtext_and_attributes_via_cli(self):
        import ezdxf

        with tempfile.TemporaryDirectory() as folder:
            drawing, marks, output = (Path(folder) / name for name in ("doors.dxf", "marks.txt", "receipt.json"))
            doc = ezdxf.new()
            doc.layers.add("DOOR_MARKS")
            doc.layers.add("NOTES")
            doc.blocks.new("DOOR_LABEL")
            layout = doc.modelspace()
            for x, text in enumerate(("D01", "G01", "01.12", "101a", "G01", "G011", "G99", "See G01")):
                layout.add_text(text, dxfattribs={"layer": "DOOR_MARKS", "insert": (x, 3)})
            layout.add_mtext("L1-04", dxfattribs={"layer": "DOOR_MARKS", "insert": (10, 3)})
            block = layout.add_blockref("DOOR_LABEL", (11, 3), dxfattribs={"layer": "DOOR_MARKS"})
            block.add_attrib("MARK", "113.a")
            block.add_attrib("ROOM", "101A")
            layout.add_text("113.A", dxfattribs={"layer": "NOTES"})
            doc.saveas(drawing)
            marks.write_bytes(b"G01\n01.12\n101A\nL1-04\n113.A\ng01\n")
            legacy = read_drawing(drawing, "Rook", "Lower", "DOOR_MARKS")
            self.assertEqual([item["mark"] for item in legacy["marks"]], ["D01"])
            self.assertNotIn("markListSha256", legacy["source"])

            command = [sys.executable, str(Path(__file__).with_name("drawing_sources.py")), str(drawing),
                       "--project", "Rook", "--level", "Lower", "--layer", "DOOR_MARKS",
                       "--mark-list", str(marks), "--out"]
            subprocess.run([*command, str(output)], check=True, capture_output=True)
            receipt = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual([m["mark"] for m in receipt["marks"]],
                             ["D01", "G01", "01.12", "101A", "G01", "L1-04", "113.A"])
            self.assertEqual(len({m["entityId"] for m in receipt["marks"]}), 7)
            self.assertTrue(all(m["project"] == "Rook" and m["level"] == "Lower" for m in receipt["marks"]))
            self.assertIn("MTEXT", receipt["marks"][-2]["locator"])
            self.assertIn("/ MARK at (11, 3)", receipt["marks"][-1]["locator"])
            self.assertEqual(receipt["source"]["sha256"], hashlib.sha256(drawing.read_bytes()).hexdigest())
            self.assertEqual(receipt["source"]["markListSha256"], hashlib.sha256(marks.read_bytes()).hexdigest())
            self.assertTrue(any("mark list" in w for w in receipt["warnings"]))
            for source in (marks, drawing):
                before = source.read_bytes()
                attempt = subprocess.run([*command, str(source)], capture_output=True)
                self.assertIn(b"distinct", attempt.stderr)
                self.assertNotEqual(attempt.returncode, 0)
                self.assertEqual(source.read_bytes(), before)

    @unittest.skipUnless(importlib.util.find_spec("ifcopenshell"), "Install the drawing reader requirements")
    def test_ifc_custom_tag_conflict_and_name_fallback(self):
        with tempfile.TemporaryDirectory() as folder:
            drawing, marks = Path(folder) / "mixed.ifc", Path(folder) / "marks.txt"
            text = (SAMPLE / "west-wing.ifc").read_text()
            text = text.replace("'D01'", "'G01'").replace("'Training door 1'", "'113.A'")
            text = text.replace("'D02'", "$").replace("'Training door 2'", "'L1-04'")
            drawing.write_text(text)
            marks.write_text("G01\n113.A\nL1-04\n")
            result = read_drawing(drawing, "Rook", mark_list=str(marks))
            by_mark = {m["mark"]: m for m in result["marks"]}
            self.assertEqual(set(by_mark), {"G01", "L1-04", "D03", "D04"})
            self.assertIn("/ Tag /", by_mark["G01"]["locator"])
            self.assertIn("/ Name /", by_mark["L1-04"]["locator"])
            self.assertTrue(any("Tag G01 differs from Name 113.A" in w for w in result["warnings"]))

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
