"""Replay the two labelled door openings in the official ADB2 compartment/refuge example."""
import argparse
import hashlib
import json
from pathlib import Path

import pdfplumber
import pypdfium2 as pdfium

URL = "https://assets.publishing.service.gov.uk/media/6aa3bb7492e72b8ac437f145/AD_B2_2026.pdf"
SHA256 = "106cfbd5d5cafdae8f38f12b93fc6f43ff08ef74533d9159f4981375b55ef927"
PLAN = (77, 112, 325, 314)
LEGEND = (341, 210, 425, 233)


def require(test, description):
    if not test:
        raise ValueError(description)


def box(item):
    return [round(item[k], 2) for k in ("x0", "top", "x1", "bottom")]


def normalized(s):
    return " ".join(s.split())


def extract(pdf, output):
    fingerprint = hashlib.sha256(pdf.read_bytes()).hexdigest()
    require(fingerprint == SHA256, "This file differs from the archived 2026 edition.")
    output.mkdir(exist_ok=True, parents=True)
    targets = [1, 41, 42, 84, 179, 183, 224]
    with pdfplumber.open(pdf, pages=targets) as d:
        pages = {p.page_number: p for p in d.pages}
        text = {i: normalized(p.extract_text()) for i, p in pages.items()}
        expected = {1: ["Volume 2", "Buildings other than dwellings", "2029 amendments"],
                    41: ["3.5 The following", "compartment (Diagram 3.1)"],
                    42: ["formed by compartmentation", "Two fre doorsets in the partition", "blocked by fre."],
                    84: ["8.30 Openings", "same fire resistance as the wall", "8.31 Openings", "Fire doorsets fitted in accordance", "The passage of a pipe"],
                    179: ["Effective until 1 September 2029", "In a compartment wall separating buildings", "minimum of 60 minutes"],
                    183: ["effective from 2 September 2029"],
                    224: ["Crown Copyright 2026", "Open Government", "Licence."]}
        for index, markers in expected.items():
            for marker in markers:
                require(marker in text[index], f"Missing {marker} on PDF page {index}")
        plan = pages[42]
        drawing_note = normalized(plan.within_bbox((340, 266, 514, 316)).extract_text())
        require("Two fre doorsets in the partition are necessary in case access to one of the doorsets is blocked by fre." in drawing_note,
                "The note defining the two-door arrangement no longer matches")
        wall_legend = normalized(plan.within_bbox((361, 210, 425, 222)).extract_text())
        require(wall_legend == "Compartment wall", "Wall legend differs")
        table_page = pages[179]
        row_boxes = {"position": (35, 351, 291, 388), "european": (293, 351, 435, 388),
                     "national": (435, 351, 569, 388)}
        table_cells = {key:normalized(table_page.within_bbox(coords).extract_text()) for key, coords in row_boxes.items()}
        require("In a compartment wall separating buildings" in table_cells["position"], "Wrong Table C1 position")
        for key in ("national", "european"):
            require("minimum of 60 minutes" in table_cells[key] and "Same as for the wall" in table_cells[key],
                    "Table C1 row 1 does not establish the conditional minimum")
        inside = plan.within_bbox(PLAN)
        area_markers = [w for w in inside.extract_words() if w["text"] in ("Compartment", "A", "B")]
        require([w["text"] for w in area_markers] == ["Compartment", "A", "Compartment", "B"], "Unexpected compartment labels")
        tokens = sorted([w for w in inside.extract_words() if w["text"] == "Fd"], key=lambda w: w["top"])
        key_tokens = [w for w in plan.within_bbox(LEGEND).extract_words() if w["text"] == "Fd"]
        require(len(tokens) == 2 and len(key_tokens) == 1, "Unexpected doorset labels inside plan or legend")
        walls = sorted([r for r in inside.rects if 0.5 < r["width"] < 2 and r["height"] > 15 and
                        r["non_stroking_color"] == (0, 0.489, 0.196)], key=lambda r: r["top"])
        require(len(walls) == 3, "Unexpected filled wall segments")
        openings = []
        for position, token, a, b in zip(("upper", "lower"), tokens, walls[:2], walls[1:], strict=True):
            x = (token["x0"] + token["x1"]) / 2
            require(a["x0"] < x < a["x1"] and b["x0"] < x < b["x1"] and
                    a["bottom"] < token["top"] < token["bottom"] < b["top"], "The Fd mark does not lie in a break in the same wall")
            openings.append({"id": position, "symbol": "Fd", "pdfPage": 42, "boxPt": box(token),
                             "gapPt": [round(a["bottom"], 2),round(b["top"], 2)], "projectDoorMark": None})
        page_coords = [float(plan.width),float(plan.height)]
        hashes = {str(i):hashlib.sha256(text[i].encode()).hexdigest() for i in targets}
        area_refs = [{"text":w["text"], "boxPt":box(w)} for w in area_markers]
        segment_boxes = [box(r) for r in walls]
        key_box = box(key_tokens[0])
    with pdfium.PdfDocument(pdf) as doc:
        require(len(doc)==224, "Unexpected number of pages")
        page = doc[41]
        bitmap = page.render(scale=3)
        image = bitmap.to_pil()
        for name, crop in (("plan", PLAN), ("legend", LEGEND)):
            image.crop(tuple(n*3 for n in crop)).save(output / (name+".png"))
    result = {"schema":"leafline.fire-reference.v1","source":{"title":"Approved Document B, Volume 2 – Buildings other than dwellings",
        "edition":"2019 edition incorporating the 2020, 2022, 2025 and 2026 amendments, collated with the 2029 amendments",
        "jurisdiction":"England", "checkedOn":"2026-12-10", "listingUpdated":"2026-09-16",
        "listing":"https://www.gov.uk/government/publications/fire-safety-approved-document-b",
        "pdf":URL,"sha256":SHA256,"bytes":pdf.stat().st_size,"pageCount":224,"licencePage":224,
        "licence":"https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"},
        "figure":{"id":"3.1","pdfPage":42,"printedPage":30,"pageSizePt":page_coords,"planCropPt":list(PLAN),
                  "legendCropPt":list(LEGEND),"wallLegendText":wall_legend,"noteBoxPt":[340,266,514,316],
                  "noteTextSha256":hashlib.sha256(drawing_note.encode()).hexdigest(),
                  "noteMeaning":"The figure calls for both illustrated doorsets in the partition, so access to the other remains possible if fire blocks one.",
                  "coordinateSystem":"PDF points from top left, [left, top, right, bottom]",
                  "areas":area_refs,"openings":openings,"wallSegmentBoxesPt":segment_boxes,"legendFdBoxPt":key_box},
        "references":{"refuge":{"key":"§3.5(a)", "pdfPage":41,"printedPage":29},"diagram":{"key":"Diagram 3.1","pdfPage":42,"printedPage":30},
                      "shared":{"key":"§8.30(a–b)","pdfPage":84,"printedPage":72},"other":{"key":"§8.31(a–e)","pdfPage":84,"printedPage":72},
                      "positions":{"key":"Appendix C, Table C1 positions","pdfPage":179,"printedPage":167},
                      "table":{"key":"Table C1, row 1","pdfPage":179,"printedPage":167,"currentThrough":"2029-09-01",
                               "position":"compartment wall separating buildings", "minimumIntegrityMinutes":60,
                               "rowBoxesPt":row_boxes},
                      "later":{"key":"Future Table C1","pdfPage":183,"printedPage":171,"effectiveFrom":"2029-09-02"}},
        "normalizedPageTextSHA256":hashes}
    (output/"source.json").write_text(json.dumps(result,indent=2,ensure_ascii=False)+"\n")
    return result


if __name__ == "__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("pdf",type=Path);cli.add_argument("output",type=Path)
    args=cli.parse_args()
    report=extract(args.pdf,args.output)
    print("Replayed 2 Fd marks in 2 wall gaps, 3 wall segments, 1 legend mark and 7 checked source pages. SHA-256",report["source"]["sha256"])
