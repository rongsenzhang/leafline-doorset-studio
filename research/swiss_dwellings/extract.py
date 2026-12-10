"""Build the small public geometry exhibit from the original Swiss Dwellings v3 ZIP."""

import argparse
import csv
import hashlib
import io
import json
import re
import zipfile
from collections import Counter
from pathlib import Path

RECORD = "https://zenodo.org/records/7788422"
MEMBER = "swiss-dwellings-v3.0.0/geometries.csv"
MD5 = "3b7915ecd5bf8e492a3e78c598b74123"
OUTPUT = Path(__file__).resolve().parents[2] / "site/data/swiss-dwellings.json"
ID_FIELDS = ("site_id", "building_id", "plan_id", "floor_id")
PUBLISHED_KINDS = {
    ("separator", "WALL"): "wall",
    ("opening", "DOOR"): "door",
    ("opening", "ENTRANCE_DOOR"): "entranceDoor",
    ("opening", "WINDOW"): "window",
}
COUNT_FIELDS = {
    "room": "rooms", "wall": "walls", "door": "doors",
    "entranceDoor": "entranceDoors", "window": "windows",
}
SOURCE = {
    "title": "Swiss Dwellings",
    "version": "3.0.0",
    "doi": "10.5281/zenodo.7788422",
    "url": RECORD,
    "license": "CC BY 4.0",
    "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
    "attribution": "Matthias Standfest, Michael Franzen, Yvonne Schröder, Luis Gonzalez Medina, "
                   "Yarilo Villanueva Hernandez, Jan Hendrik Buck, Yen-Ling Tan, "
                   "Milena Niedzwiecka and Rachele Colmegna (Archilyse AG), Swiss Dwellings v3.0.0.",
    "archiveMd5": MD5,
    "geometryFile": MEMBER,
}
SELECTION = (
    "First floor encountered for each of the first three distinct sites in geometries.csv, "
    "using the file's original record order. All records for those floor keys were scanned. "
    "Area polygons, walls and door/window openings are included."
)
MODIFICATIONS = (
    "Filtered to three floors and selected feature types. Converted WKT polygons to XY "
    "rings and rounded each coordinate to 0.001 m for display. Row identifiers refer to "
    "geometries.csv, counting the header as line 1. The original local metre frame is retained."
)


def archive_md5(path):
    digest = hashlib.md5()
    with path.open("rb") as src:
        for chunk in iter(lambda: src.read(2**20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def rings_from_wkt(wkt):
    """Parse 2D POLYGON rings; reject unrecognised WKT instead of dropping points."""
    outer = re.fullmatch(r"POLYGON\s*\(\s*\((.+)\)\s*\)", wkt)
    if not outer:
        raise ValueError("Expected a 2D WKT polygon")
    rings = []
    for group in re.split(r"\)\s*,\s*\(", outer[1]):
        ring = []
        for pair in group.split(","):
            x, y = map(float, pair.split())
            ring.append([round(x, 3), round(y, 3)])
        if len(ring) < 4 or ring[0] != ring[-1]:
            raise ValueError("Invalid polygon ring in selected source row")
        rings.append(ring)
    return rings


def build(csv_stream):
    selected = {}
    sites = set()
    floor_source_counts = {}
    reader = csv.DictReader(csv_stream)
    for row in reader:
        if len(sites) == 3 and row["site_id"] not in sites:
            continue
        key = tuple(row[field] for field in ID_FIELDS)
        if key[0] not in sites:
            sites.add(key[0])
            selected[key] = []
            floor_source_counts[key] = Counter()
        if key not in selected:
            continue
        entity = row["entity_type"]
        subtype = row["entity_subtype"]
        floor_source_counts[key][entity] += 1
        kind = "room" if entity == "area" else PUBLISHED_KINDS.get((entity, subtype))
        if kind is None:
            continue
        selected[key].append({
            "sourceRow": reader.line_num,
            "kind": kind,
            "subtype": subtype,
            "unitId": row["unit_id"] or None,
            "polygon": rings_from_wkt(row["geometry"]),
        })
    floors = []
    for key, features in selected.items():
        counts = Counter(item["kind"] for item in features)
        points = [point for item in features for ring in item["polygon"] for point in ring]
        xs, ys = zip(*points)
        site, building, plan, floor = map(int, key)
        floors.append({
            "siteId": site, "buildingId": building, "planId": plan, "floorId": floor,
            "bounds": [min(xs), min(ys), max(xs), max(ys)],
            "counts": {name: counts[kind] for kind, name in COUNT_FIELDS.items()},
            "sourceEntityCounts": dict(sorted(floor_source_counts[key].items())),
            "features": features,
        })
    if len(floors) != 3:
        raise ValueError("Expected exactly three distinct sites")
    return {
        "schemaVersion": 1,
        "source": SOURCE,
        "selection": SELECTION,
        "modifications": MODIFICATIONS,
        "units": "metres",
        "floors": floors,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, help="Official swiss-dwellings-v3.0.0.zip")
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--check", action="store_true",
                        help="Recompute from upstream and compare bytes with the committed JSON")
    args = parser.parse_args()
    if archive_md5(args.archive) != MD5:
        parser.error("Archive does not match Zenodo's version 3.0.0 MD5")
    with zipfile.ZipFile(args.archive) as bundle, bundle.open(MEMBER) as raw:
        with io.TextIOWrapper(raw, encoding="utf-8", newline="") as records:
            payload = build(records)
    # Compact JSON keeps the article usable on mobile connections.
    encoded = (json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n").encode()
    if args.check:
        if args.output.read_bytes() != encoded:
            parser.error("Committed geometry does not match the upstream extraction")
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(encoded)
    for floor in payload["floors"]:
        print(f"Site {floor['siteId']}, plan {floor['planId']}, floor {floor['floorId']}: "
              f"{floor['counts']}")
    print(f"{len(encoded)} bytes; SHA-256 {hashlib.sha256(encoded).hexdigest()}")


if __name__ == "__main__":
    main()
