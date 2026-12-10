"""Replay a small, manually annotated reading of the published OpeningDesign permit sheets."""

import argparse
from hashlib import sha256
import json
import math
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen
import pymupdf as pdf

HERE = Path(__file__).resolve().parent
MANIFEST = json.loads((HERE / "sources.json").read_text())
# Manually digitised hinge-side jamb points, in displayed PDF-points after page rotation.
# Two non-target entrances establish the transform. 101A is reserved for its check.
CONTROL = [
    ("113.A", (1939.0, 498.0), (1953.25, 568.75)),
    ("115.A", (1420.5, 904.0), (1823.75, 670.0)),
]
TARGET = ((1176.5, 1275.0), (1761.75, 763.75))
# These local windows do not include circulation routes or an entire floor.
CROPS = {
    "one-hour-legend": ("A020", [2282, 1871, 2536, 1900], 1.8),
    "101a-detail": ("A411-C", [1150, 1174, 1273, 1310], 2.4),
    "101a-life": ("A020", [1745, 737, 1800, 785], 4),
    "113a-detail": ("A411-C", [1919, 405, 2031, 514], 2.4),
    "113a-life": ("A020", [1947, 540, 1981, 583], 4),
}


def source_files(cache, download):
    cache.mkdir(parents=True, exist_ok=True)
    paths = {}
    for key, s in MANIFEST["sources"].items():
        f = cache / (key + ".pdf")
        if not f.exists() and download:
            raw = (
                "https://raw.githubusercontent.com/OpeningDesign/CTR/"
                + MANIFEST["commit"]
                + "/"
                + quote(s["path"])
            )
            with urlopen(raw, timeout=60) as response:
                data = response.read()
            if sha256(data).hexdigest() != s["sha256"]:
                raise ValueError("Source fingerprint mismatch: " + key)
            f.write_bytes(data)
        if sha256(f.read_bytes()).hexdigest() != s["sha256"]:
            raise ValueError("Source fingerprint mismatch: " + key)
        paths[key] = f
    return paths


def normalize(s):
    return " ".join(s.split())


def first_page(path):
    doc = pdf.open(path)
    p = doc[0]
    p.remove_rotation()
    return p


def spans(page):
    return [
        (s["text"].strip(), pdf.Rect(s["bbox"]))
        for b in page.get_text("dict")["blocks"]
        for l in b.get("lines", [])
        for s in l["spans"]
        if s["text"].strip()
    ]


def row(records, token):
    matches = [box for text, box in records if text == token]
    if len(matches) != 1:
        raise ValueError(f"Expected one anchor for {token}, found {len(matches)}")
    y = (matches[0].y0 + matches[0].y1) / 2
    return [(s, r) for s, r in records if abs((r.y0 + r.y1) / 2 - y) < 1.5]


def rating_row(records, token, rating_x):
    fields = row(records, token)
    fields.sort(key=lambda pair: pair[1].x0)
    band = [s for s, r in fields if rating_x[0] <= r.x0 < rating_x[1]]
    return {
        "mark": token,
        "fields": [s for s, r in fields if r.x0 < 1180],
        "fireCell": band[0] if len(band) == 1 else None,
    }


def point_supported(p, x, y):
    # A dark drawing stroke must be present near every manually digitised jamb.
    pix = p.get_pixmap(
        matrix=pdf.Matrix(4, 4), clip=pdf.Rect(x - 2, y - 2, x + 2, y + 2), alpha=False
    )
    a = pix.samples
    return sum(max(a[i : i + 3]) < 110 for i in range(0, len(a), 3)) >= 8


def red_columns(p, box):
    pix = p.get_pixmap(matrix=pdf.Matrix(4, 4), clip=pdf.Rect(box), alpha=False)
    a = pix.samples
    occupied = set()
    for i in range(0, len(a), 3):
        r, g, b = a[i : i + 3]
        if r > 210 and g < 80 and b < 80:
            occupied.add((i // 3) % pix.width)
    return round(len(occupied) / pix.width, 3)


def swing_vector_count(page, centre, radius, tolerance):
    """Verify one continuous curved chain of original PDF line segments at the annotated swing."""
    cx, cy = centre
    segments = set()
    for path in page.get_cdrawings():
        if path["type"] != "s" or not path.get("color") or max(path["color"]) > 0.35:
            continue
        x0, y0, x1, y1 = path["rect"]
        if (
            x1 < cx - 2
            or x0 > cx + radius + tolerance
            or y0 > cy + 2
            or y1 < cy - radius - tolerance
        ):
            continue
        for item in path["items"]:
            if item[0] != "l":
                continue
            a, b = item[1:3]
            if not radius * 0.07 < math.dist(a, b) < radius * 0.45:
                continue
            if all(
                x >= cx - 1
                and y <= cy + 1
                and abs(math.hypot(x - cx, y - cy) - radius) < tolerance
                for x, y in (a, b)
            ):
                segments.add(
                    tuple(
                        sorted(
                            (
                                tuple(round(v, 2) for v in a),
                                tuple(round(v, 2) for v in b),
                            )
                        )
                    )
                )
    chain = sorted(segments)
    if len(chain) < 3 or any(
        previous[1] != following[0] for previous, following in zip(chain, chain[1:])
    ):
        raise ValueError("Expected one connected source swing at the annotated opening")
    return len(chain)


def replay(paths, out):
    pages = {k: first_page(p) for k, p in paths.items() if k != "SPEC"}
    labels = {k: spans(p) for k, p in pages.items()}
    scale_020 = next(
        (b for s, b in labels["A020"] if s == "LIFE SAFETY PLAN - 1ST FLOOR"), None
    )
    if scale_020 is None or not any(
        s.startswith('3/32" = 1')
        and abs(b.x0 - scale_020.x0) < 6
        and 0 < b.y0 - scale_020.y0 < 24
        for s, b in labels["A020"]
    ):
        raise ValueError("The A020 first-floor title and its printed scale disagree")
    if not any(s.startswith('3/8" = 1') for s, b in labels["A411-C"]):
        raise ValueError("Missing A411-C enlarged-plan scale")
    origins = {}
    for code, (x, y), (u, v) in CONTROL:
        if not point_supported(pages["A411-C"], x, y) or not point_supported(
            pages["A020"], u, v
        ):
            raise ValueError("A control jamb lost its drawing stroke: " + code)
        origins[code] = (u - x * 0.25, v - y * 0.25)
    ox = sum(v[0] for v in origins.values()) / 2
    oy = sum(v[1] for v in origins.values()) / 2
    (x, y), (u, v) = TARGET
    error = math.hypot(x * 0.25 + ox - u, y * 0.25 + oy - v)
    if (
        error > 2
        or not point_supported(pages["A411-C"], x, y)
        or not point_supported(pages["A020"], u, v)
    ):
        raise ValueError("Held-out opening disagrees with the two-control registration")
    schedule = labels["A700"]
    # All rating cells in the two selected rows align under the Fire Rating column.
    headers = [r for s, r in schedule if "FIRE" in s.upper() and "RATING" in s.upper()]
    if not headers:
        raise ValueError("No rating column heading")
    heading = min(
        headers, key=lambda h: h.y0
    )  # first-floor schedule, above the selected rows
    center = (heading.x0 + heading.x1) / 2
    rating_x = (center - 36, center + 36)
    record101 = rating_row(schedule, "101A", rating_x)
    record113 = rating_row(schedule, "113.A", rating_x)
    record101b = rating_row(schedule, "101B", rating_x)
    cases = json.loads((HERE / "manual-review.json").read_text())
    for case, extracted in zip(cases, [record101, record113, record101b], strict=True):
        if (
            case["mark"] != extracted["mark"]
            or case["scheduleFireCell"] != extracted["fireCell"]
        ):
            raise ValueError("Manual and schedule readings differ for " + case["mark"])
    if "WD" not in record101["fields"] or not any(
        "METAL LEAF" in s for s in record101["fields"]
    ):
        raise ValueError(
            "Expected material discrepancy in the selected A700 source row"
        )
    if record101["fireCell"] != "1HR" or record113["fireCell"] is not None:
        raise ValueError("Schedule cells disagree")
    # A021 is a schedule of fire areas by space. Collect row-scoped cells in its own table,
    # without taking an adjoining plan label from the same sheet.
    areas = {}
    left = [(s, r) for s, r in labels["A021"] if r.x0 < 1410]
    for tag in ["101", "103.N", "113"]:
        for text, box in left:
            if text != tag:
                continue
            centre = (box.y0 + box.y1) / 2
            cells = [(s, r) for s, r in left if abs((r.y0 + r.y1) / 2 - centre) < 1.6]
            cells.sort(key=lambda z: z[1].x0)
            words = [s for s, r in cells]
            if "1ST FLOOR" in words and words[0] in {"R-2(1)", "A-2(1)"}:
                areas[tag] = words[:5]
    if set(areas) != {"101", "103.N", "113"} or not (
        areas["101"][0] == areas["113"][0] == "A-2(1)" and areas["103.N"][0] == "R-2(1)"
    ):
        raise ValueError("Fire area rows disagree with the manual reading")
    detail = [
        s for s, r in labels["A411-C"] if r.intersects(pdf.Rect(1150, 1174, 1273, 1310))
    ]
    if not {"101A", "W6P1D"}.issubset(detail):
        raise ValueError("Door and partition tags not found in detail")
    for label in ("1=1 HOUR", "4TH NUMBER: FIRE RATING"):
        if not any(
            label in s.upper().replace("•", "").strip() for s, r in labels["A800"]
        ):
            raise ValueError("Missing partition legend " + label)
    if not all(
        any(s == name for s, r in labels["A020"])
        for name in ("1 HR WALL/FLOOR", "2 HR WALL/FLOOR", "LIFE SAFETY LEGEND")
    ):
        raise ValueError("Life safety legend changed")
    overlaps = {
        k: sum(s == "101B" for s, r in labels[k]) for k in ("A411-A", "A411-C", "A700")
    }
    if list(overlaps.values()) != [1, 1, 1]:
        raise ValueError("Overlap control changed")
    spec = pdf.open(paths["SPEC"])
    sec = normalize(spec[156].get_text())
    if "1.4 QUALITY ASSURANCE" not in normalize(spec[155].get_text()) or not all(
        k in sec
        for k in (
            "SECTION 087100",
            "D. Fire-Rated Door Openings:",
            "NFPA 80",
            "types and sizes of doors indicated",
        )
    ):
        raise ValueError("Expected hardware clause not found")
    red = {
        "leftJamb": red_columns(pages["A020"], [1751, 761, 1761, 767]),
        "opening": red_columns(pages["A020"], [1765, 761, 1780, 767]),
        "rightJamb": red_columns(pages["A020"], [1784, 761, 1796, 767]),
    }
    if red["opening"] != 0 or min(red["leftJamb"], red["rightJamb"]) < 0.3:
        raise ValueError("Rated line no longer breaks at opening")
    chain_lengths = {
        "A020": swing_vector_count(pages["A020"], TARGET[1], 21, 1.5),
        "A411-C": swing_vector_count(pages["A411-C"], TARGET[0], 81, 5),
    }
    out.mkdir(exist_ok=True, parents=True)
    for stem, (sheet, box, scale) in CROPS.items():
        pages[sheet].get_pixmap(
            matrix=pdf.Matrix(scale, scale), clip=pdf.Rect(box), alpha=False
        ).save(out / (stem + ".png"))
    result = {
        "schema": "leafline.fire-links.v1",
        "commit": MANIFEST["commit"],
        "manualCases": 3,
        "cases": cases,
        "swingVectorSegments": chain_lengths,
        "attribution": "OpeningDesign and the entire team associated with The Current / Cannery Trail Residences.",
        "licence": "https://creativecommons.org/licenses/by-sa/4.0/",
        "areas": areas,
        "rating101A": record101["fireCell"],
        "rating113A": record113["fireCell"],
        "controls": [c[0] for c in CONTROL],
        "scale": 0.25,
        "heldOutPointErrorPt": round(error, 3),
        "redColumnCoverage": red,
        "overlap101B": overlaps,
        "specification": {"section": "087100", "paragraph": "1.4.D", "pdfPage": 157},
        "sources": [
            {
                "id": k,
                "url": MANIFEST["repository"]
                + "/blob/"
                + MANIFEST["commit"]
                + "/"
                + quote(s["path"]),
                "sha256": s["sha256"],
            }
            for k, s in MANIFEST["sources"].items()
        ],
    }
    (out / "review.json").write_text(json.dumps(result, indent=2) + "\n")
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--cache", required=True, type=Path)
    cli.add_argument("--download", action="store_true")
    cli.add_argument(
        "--output", type=Path, default=HERE.parents[1] / "site/data/fire-links-v26"
    )
    args = cli.parse_args()
    result = replay(source_files(args.cache, args.download), args.output)
    print(
        "Three documented cases replayed. Held-out door registration error",
        result["heldOutPointErrorPt"],
        "PDF points.",
    )
