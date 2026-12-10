"""Test OCR transcription in six prelocated number-label crops per issued PDF."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pypdfium2 as pdfium
from rapidocr_onnxruntime import RapidOCR

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "site/data/public-records"
# Hand-read labels, including room tags with some of the same numerals.
REGIONS = [("door", "102", (602, 1044, 623, 1059)), ("door", "103", (527, 709, 548, 724)),
           ("door", "104", (341, 631, 362, 646)), ("room", "101", (436, 1024, 464, 1043)),
           ("room", "102", (855, 822, 882, 840)), ("room", "103", (573, 730, 600, 748))]


def transcribe(cache):
    model = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)
    sources = json.loads((DATA / "sources.json").read_text())
    rows = []
    for issue in ["permit", "construction"]:
        path = cache / issue
        if hashlib.sha256(path.read_bytes()).hexdigest() != sources[issue]["sha256"]:
            raise ValueError("Unexpected source edition")
        with pdfium.PdfDocument(path) as doc:
            page = doc[0]
            for kind, expected, rect in REGIONS:
                x0, top, x1, bottom = rect
                crop = (x0, page.get_height()-bottom, page.get_width()-x1, top)
                image = page.render(scale=5, crop=crop).to_pil().convert("RGB")
                predictions, _ = model(np.array(image)[:, :, ::-1].copy(), use_det=False, use_cls=False)
                text = predictions[0][0].strip() if predictions else ""
                rows.append({"issue":issue, "sourceKind":kind, "expected":expected, "read":text,
                             "equal":text == expected, "crop":list(rect)})
    return {"mode":"Recognition in manually located number-label crops", "rows":rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    result = transcribe(args.cache)
    out = DATA / "ocr.json"
    if args.check:
        if json.loads(out.read_text()) != result:
            raise SystemExit("OCR output differs from published observations")
    else:
        out.write_text(json.dumps(result, indent=2) + "\n")
    print(sum(r["equal"] for r in result["rows"]),"/",len(result["rows"]),"crops exactly matched")
