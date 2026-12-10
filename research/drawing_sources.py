"""Read named door marks from a DXF, IFC or scanned drawing into the Leafline intake format."""
import argparse
import hashlib
import json
import math
import re
from pathlib import Path


# Match the public intake grammar so a reader never emits a tag the browser cannot load.
MARK = re.compile(r"(?:D|DR)[-_.]?(?:[A-Z]{1,3}[-_.])?\d{1,4}(?:[-_.][A-Z\d]{1,4}|[A-Z])?", re.ASCII | re.IGNORECASE)
MARK_COUNT_LIMIT = 5000


def door_mark(raw):
    value = str(raw or "").strip().upper()
    return value if len(value) <= 40 and MARK.fullmatch(value) else None


def dxf_marks(path, layer, level):
    import ezdxf

    if not layer:
        raise ValueError("Select the drawing's door-mark layer with --layer.")
    if not level:
        raise ValueError("Supply the floor of this DXF drawing with --level.")
    model = ezdxf.readfile(path).modelspace()
    records = []
    for entity in model:
        if entity.dxf.layer.casefold() != layer.casefold():
            continue
        kind = entity.dxftype()
        tags = []
        if kind in {"TEXT", "MTEXT"}:
            tags = [(entity.dxf.text if kind == "TEXT" else entity.plain_text(), kind)]
        elif kind == "INSERT":
            tags = [(a.dxf.text, a.dxf.tag) for a in entity.attribs
                    if a.dxf.tag.upper() in {"MARK", "DOOR_ID", "DOOR_MARK"}]
        for raw, field in tags:
            mark = door_mark(raw)
            if mark:
                x, y, _ = entity.dxf.insert
                records.append({"mark": mark, "level": level, "entityId": entity.dxf.handle,
                                "locator": f"Modelspace / {layer} / {kind} {entity.dxf.handle} / {field} at ({x:g}, {y:g}) drawing units"})
    return records, ["DXF reads explicit door labels and block attributes on the selected modelspace layer."]


def ifc_marks(path, fallback_level):
    import ifcopenshell
    from ifcopenshell.util.element import get_container

    records, warnings = [], []
    for door in ifcopenshell.open(str(path)).by_type("IfcDoor"):
        # Tag is the IFC occurrence identifier. Keep a conflicting door-like Name visible.
        tag, name = door_mark(door.Tag), door_mark(door.Name)
        mark = tag or name
        storey = get_container(door, ifc_class="IfcBuildingStorey")
        level = getattr(storey, "Name", None) or fallback_level
        if not mark or not level:
            warnings.append(f"IfcDoor #{door.id()} needs a door mark and floor before reconciliation.")
            continue
        if tag and name and tag != name:
            warnings.append(f"IfcDoor #{door.id()} Tag {tag} differs from Name {name}. Review the identification.")
        field = "Tag" if tag else "Name"
        records.append({"mark": mark, "level": level, "entityId": door.GlobalId,
                        "locator": f"IfcDoor #{door.id()} / {field} / storey {level} / GlobalId {door.GlobalId}"})
    return records, warnings


def scan_pages(path):
    from PIL import Image, ImageOps, ImageSequence

    if path.suffix.lower() != ".pdf":
        with Image.open(path) as im:
            if getattr(im, "n_frames", 1) > 40:
                raise ValueError("Select a scan of up to 40 pages.")
            for frame in ImageSequence.Iterator(im):
                if frame.width * frame.height > 32_000_000:
                    raise ValueError("Use a scan with at most 32 megapixels per image.")
                yield ImageOps.exif_transpose(frame).convert("RGB")
        return
    import pypdfium2 as pdfium

    with pdfium.PdfDocument(path) as doc:
        if len(doc) > 40:
            raise ValueError("Select an extract of up to 40 pages for OCR.")
        for page in doc:
            try:
                w, h = page.get_size()
                scale = min(2.5, math.sqrt(24_000_000 / (w * h)))
                bitmap = page.render(scale=scale)
                try:
                    yield bitmap.to_pil().convert("RGB")
                finally:
                    bitmap.close()
            finally:
                page.close()


def scan_marks(path, level):
    import numpy as np
    from rapidocr_onnxruntime import RapidOCR

    if not level:
        raise ValueError("Supply the floor shown in this scan with --level. Split multi-floor scans first.")
    ocr = RapidOCR(intra_op_num_threads=2, inter_op_num_threads=1)
    records = []
    for page, image in enumerate(scan_pages(path), start=1):
        page_records = []
        for top in range(0, image.height, 1376):
            for left in range(0, image.width, 1376):
                tile = image.crop((left, top, min(left + 1536, image.width), min(top + 1536, image.height)))
                if min(tile.size) < 12:
                    continue
                results, _ = ocr(np.asarray(tile)[:, :, ::-1].copy())
                for points, text, score in results or []:
                    mark = door_mark(text)
                    if not mark:
                        continue
                    xs, ys = zip(*points)
                    x, y = max(0, left + min(xs)), max(0, top + min(ys))
                    w, h = min(image.width, left + max(xs)) - x, min(image.height, top + max(ys)) - y
                    if w <= 0 or h <= 0:
                        continue
                    # Overlapping tiles can see the same printed word. Separate occurrences remain.
                    if any(r["mark"] == mark and
                           max(0, min(x+w, r["x"]+r["width"]) - max(x, r["x"])) *
                           max(0, min(y+h, r["y"]+r["height"]) - max(y, r["y"])) >
                           0.65 * min(w*h, r["width"]*r["height"]) for r in page_records):
                        continue
                    page_records.append({"mark": mark, "level": level, "page": page,
                                         "locator": f"OCR page {page}, pixel box ({x:.0f}, {y:.0f}, {w:.0f}, {h:.0f}), reader score {float(score):.3f}",
                                         "x": float(x), "y": float(y), "width": float(w), "height": float(h),
                                         "pageWidth": image.width, "pageHeight": image.height})
        records.extend(page_records)
    return records, ["OCR suggests standalone printed door tags. Check each tag against the scan and review missed marks."]


def read_drawing(path, project, level=None, layer=None):
    path = Path(path)
    if path.stat().st_size > 64 * 1024**2:
        raise ValueError("Select a drawing of up to 64 MiB.")
    if not project.strip():
        raise ValueError("A project identifier is required.")
    suffix = path.suffix.lower()
    if suffix == ".dxf":
        kind, (records, warnings) = "DXF", dxf_marks(path, layer, level)
    elif suffix == ".ifc":
        kind, (records, warnings) = "IFC", ifc_marks(path, level)
    elif suffix in {".pdf", ".png", ".jpg", ".jpeg", ".tif", ".tiff"}:
        kind, (records, warnings) = "OCR", scan_marks(path, level)
    else:
        raise ValueError("Choose a DXF, IFC, scanned PDF or scan image.")
    if len(records) > MARK_COUNT_LIMIT or len(warnings) > MARK_COUNT_LIMIT:
        raise ValueError("Split the drawing into smaller floor extracts.")
    if not records:
        warnings.append("No supported door labels found. Review and identify marks in the source drawing.")
    for record in records:
        record["project"] = project.strip()
    return {"schema": "leafline.drawing-marks.v1",
            "source": {"name": path.name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "format": kind},
            "marks": records, "warnings": warnings}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("drawing", type=Path)
    parser.add_argument("--project", required=True)
    parser.add_argument("--level", help="Required for DXF/scan, fallback for an IFC without a named storey")
    parser.add_argument("--layer", help="Named door-mark layer for DXF")
    parser.add_argument("--out", required=True, type=Path)
    args = parser.parse_args()
    if args.out.resolve() == args.drawing.resolve():
        parser.error("Choose an output file distinct from the source drawing.")
    data = read_drawing(args.drawing, args.project, args.level, args.layer)
    args.out.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
