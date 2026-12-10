"""Summarise every original Swiss Dwellings v3 geometry row into a compact floor catalogue."""

import argparse
import csv
import hashlib
import io
import json
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from extract import ID_FIELDS, MD5, MEMBER, SOURCE, archive_md5

OUTPUT = Path(__file__).resolve().parents[2] / "site/data/swiss-catalogue.json"
COLUMNS = [
    "siteId", "buildingId", "planId", "floorId", "firstSourceRow", "geometryRows",
    "areas", "separators", "walls", "features", "openings", "doors", "entranceDoors", "windows",
]
ENTITIES = {"area": "areas", "feature": "features", "separator": "separators", "opening": "openings"}
SUBTYPES = {("separator", "WALL"): "walls", ("opening", "DOOR"): "doors",
            ("opening", "ENTRANCE_DOOR"): "entranceDoors", ("opening", "WINDOW"): "windows"}


def build(records):
    reader = csv.reader(records)
    header = next(reader)
    id_cols = [header.index(name) for name in ID_FIELDS]
    entity_col = header.index("entity_type")
    subtype_col = header.index("entity_subtype")
    aggregates = {}
    subtype_counts = defaultdict(Counter)
    column = {name: i for i, name in enumerate(COLUMNS)}
    for record in reader:
        key = tuple(int(record[i]) for i in id_cols)
        if key not in aggregates:
            aggregates[key] = [*key, reader.line_num, *([0] * (len(COLUMNS) - 5))]
        floor = aggregates[key]
        entity, subtype = record[entity_col], record[subtype_col]
        subtype_counts[entity][subtype] += 1
        floor[column["geometryRows"]] += 1
        floor[column[ENTITIES[entity]]] += 1
        specific = SUBTYPES.get((entity, subtype))
        if specific:
            floor[column[specific]] += 1
    floors = [aggregates[key] for key in sorted(aggregates)]
    # Check the floor-level totals against the independently accumulated source labels.
    for entity, name in ENTITIES.items():
        total = sum(row[column[name]] for row in floors)
        if total != sum(subtype_counts[entity].values()):
            raise ValueError("Source and per-floor totals disagree for " + entity)
    for (entity, subtype), name in SUBTYPES.items():
        if sum(row[column[name]] for row in floors) != subtype_counts[entity][subtype]:
            raise ValueError("Source and per-floor totals disagree for " + subtype)
    totals = {name: sum(row[column[name]] for row in floors) for name in COLUMNS[5:]}
    return {
        "schemaVersion": 1,
        "source": SOURCE,
        "description": "One aggregate row per distinct site, building, plan and floor key in "
                       "geometries.csv. Every source row is counted once. No coordinates or individual "
                       "opening IDs are included. firstSourceRow counts the header as line 1.",
        "totals": {
            "sites": len({row[0] for row in floors}),
            "buildings": len({tuple(row[:2]) for row in floors}),
            "plans": len({tuple(row[:3]) for row in floors}),
            "floors": len(floors),
            **totals,
        },
        "sourceSubtypes": {kind: dict(sorted(counter.items())) for kind, counter in sorted(subtype_counts.items())},
        "columns": COLUMNS,
        "floors": floors,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    parser.add_argument("--check", action="store_true", help="Rebuild and compare committed bytes")
    args = parser.parse_args()
    if archive_md5(args.archive) != MD5:
        parser.error("Archive does not match the version 3.0.0 MD5 published by Zenodo")
    with zipfile.ZipFile(args.archive) as bundle, bundle.open(MEMBER) as raw:
        with io.TextIOWrapper(raw, encoding="utf-8", newline="") as records:
            payload = build(records)
    encoded = (json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n").encode()
    if args.check:
        if args.output.read_bytes() != encoded:
            parser.error("Published catalogue differs from the full source extraction")
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_bytes(encoded)
    print(json.dumps(payload["totals"]))
    print(f"{len(encoded)} bytes; SHA-256 {hashlib.sha256(encoded).hexdigest()}")


if __name__ == "__main__":
    main()
