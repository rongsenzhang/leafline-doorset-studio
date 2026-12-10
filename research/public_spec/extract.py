"""Verify and reproduce two type rows from the January 2026 DfE Technical Manual."""
import argparse
import hashlib
import json
import re
from pathlib import Path

import pdfplumber
import pypdfium2 as pdfium

PDF = "https://assets.publishing.service.gov.uk/media/6971f649d8adeaf266040501/ER-DFE-XX-XX-T-X-0201-Technical_Manual-A-C01.pdf"
SHA = "f29a54e4ab630a5b5d95e6c8c1c0c52a730f8c7a2cfef3314924f83bf155ed21"
FIELD_KEYS = ["type", "area", "clearWidth", "durability", "strength", "vision", "ironmongery", "closerNote"]
REF_NOTES = {1: "Width note allows an opening angle above 90°.", 2: "Durability class refers to BS EN 12400.",
             3: "Strength class refers to BS EN 1192.", 4: "Check the requirements of Approved Documents B and M when applying the vision-panel entry.",
             5: "Normal hygrothermal class. Follow the cross-reference to section 2.8.6."}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def normalized(value):
    return " ".join(value.split())


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def receipt(box, text, page):
    return {"page": page, "boxPt": [round(n, 2) for n in box], "normalizedCellSHA256": digest(text)}


def extract(pdf, target):
    require(hashlib.sha256(pdf.read_bytes()).hexdigest() == SHA, "The PDF differs from the checked C01 edition.")
    target.mkdir(parents=True, exist_ok=True)
    with pdfplumber.open(pdf, pages=[1, 128, 133, 134, 587]) as doc:
        title, p, caption, notes, legal = doc.pages
        require("January 2026" in normalized(title.extract_text()), "Unexpected cover date")
        require("Table 6: Internal doorset requirements" in normalized(caption.extract_text()), "Unexpected table title")
        require("Open Government Licence v3.0" in normalized(legal.extract_text()), "Licence text missing")
        table, = p.find_tables()
        raw_rows = table.extract()
        for col, label in enumerate(["Type", "Area", "Effective clear width (mm)1", "Mechanical durability2", "Mechanical strength3",
                                      "Vision panel required4", "Ironmongery set (as Table 7)", "Notes"]):
            recovered = normalized(" ".join(r[col] or "" for r in raw_rows[:6]))
            require(recovered == label, "Missing column header " + label)
        footnotes = []
        for line in notes.extract_text_lines(return_chars=False):
            m = re.match(r"^([1-5]) (.+)$", line["text"])
            if m and line["top"] < notes.height / 2:
                n = int(m.group(1))
                box = [line[k] for k in ("x0", "top", "x1", "bottom")]
                footnotes.append({"id": n, "meaning": REF_NOTES[n], **receipt(box, normalized(line["text"]), 134)})
        require([f["id"] for f in footnotes] == list(REF_NOTES), "Missing footnote")
        rows = []
        with pdfium.PdfDocument(pdf) as rendered:
            page_count = len(rendered)
            require(page_count == 587, "Unexpected page count")
            page_image = rendered[127].render(scale=3).to_pil()
            for type_id, area_summary in [("D01", "Medical, sick and therapy rooms"), ("D02", "General teaching and other listed rooms")]:
                idx, = [i for i, row in enumerate(raw_rows) if row[0] == type_id + "5"]
                values = [normalized(v) for v in raw_rows[idx]]
                boxes = table.rows[idx].cells
                refs = {key: receipt(box, value, 128) for key, value, box in zip(FIELD_KEYS, values, boxes, strict=True)}
                require(values[2:5] == ["825","5","3"] and values[5] in ("Yes", "No") and values[6] == "a", "Unexpected checked cells")
                numeric_words = p.within_bbox(boxes[2]).extract_words()
                word, = [w for w in numeric_words if w["text"] == values[2]]
                # Preserve actual printed numbers and visual-panel/set flags. Crop excludes the long Area and Notes cells.
                preview = [boxes[2][0] - 1, word["top"] - 5, boxes[6][2] + 1, word["bottom"] + 5]
                image_name = type_id.lower() + "-values.png"
                page_image.crop(tuple(round(coord*3) for coord in preview)).save(target / image_name)
                rows.append({"typeCode": type_id, "areaSummary": area_summary, "effectiveClearWidthMm": int(values[2]),
                             "mechanicalDurabilityClass": int(values[3]), "mechanicalStrengthClass": int(values[4]),
                             "visionPanelEntry": values[5], "ironmongerySetCode": values[6],
                             "closerNote": values[7], "typeFootnote": 5, "refs": refs, "preview": image_name,
                             "previewBoxPt": [round(v,2) for v in preview]})
    result = {"schema": "leafline.public-spec.v1", "title": "Technical Manual", "edition": "January 2026 · C01",
              "publisher": "Department for Education", "publishedOn": "2026-02-11", "observedOn": "2026-12-10",
              "landing": "https://www.gov.uk/government/publications/design-standards-employers-requirements",
              "pdf": PDF, "sha256": SHA, "bytes": pdf.stat().st_size, "pageCount": page_count,
              "table": "6", "section": "2.8", "pageSizePt": [float(p.width), float(p.height)],
              "coordinateSystem": "PDF points from top-left, [left, top, right, bottom]",
              "licence": "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/",
              "scope": "England · School buildings: construction framework 2025",
              "rows": rows, "footnotes": footnotes}
    (target / "observations.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("pdf", type=Path, help="Downloaded Department for Education C01 PDF")
    cli.add_argument("target", type=Path, help="Output directory for manifest and two original cell strips")
    args = cli.parse_args()
    data = extract(args.pdf, args.target)
    print(f"Verified {len(data['rows'])} type rows, {len(data['footnotes'])} footnotes and {data['sha256']}")
