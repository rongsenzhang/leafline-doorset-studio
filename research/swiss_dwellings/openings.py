"""Publish all original Swiss Dwellings door opening polygons in small browser shards."""

import argparse
import csv
import io
import json
import struct
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

from extract import ID_FIELDS, MD5, MEMBER, archive_md5, rings_from_wkt

SITE_DATA = Path(__file__).resolve().parents[2] / "site/data"
DOORS = {"DOOR": 0, "ENTRANCE_DOOR": 1}
SHARDS = 256
MAGIC = b"LSO1"


def uint(out, value):
    """Append one unsigned base-128 integer, least significant group first."""
    if value < 0:
        raise ValueError("Expected unsigned integer")
    while value >= 128:
        out.append((value & 127) | 128)
        value >>= 7
    out.append(value)


def signed(out, value):
    uint(out, 2 * value if value >= 0 else -2 * value - 1)


def write_rings(out, rings):
    uint(out, len(rings))
    for ring in rings:
        # Closure is implicit. Every other rounded vertex is retained in source order.
        uint(out, len(ring) - 1)
        last_x, last_y = 0, 0
        for x, y in ring[:-1]:
            mm_x, mm_y = round(x * 1000), round(y * 1000)
            signed(out, mm_x - last_x)
            signed(out, mm_y - last_y)
            last_x, last_y = mm_x, mm_y


def build(records, catalogue):
    columns = catalogue["columns"]
    door_column, entrance_column = columns.index("doors"), columns.index("entranceDoors")
    key_columns = [columns.index(name) for name in ("siteId", "buildingId", "planId", "floorId")]
    expected = {tuple(row[i] for i in key_columns): (row[door_column], row[entrance_column])
                for row in catalogue["floors"]}
    if len(expected) != len(catalogue["floors"]):
        raise ValueError("Duplicate catalogue floor key")
    polygons = defaultdict(bytearray)
    last_line = Counter()
    counts = defaultdict(lambda: [0, 0])
    reader = csv.reader(records)
    header = next(reader)
    keys = [header.index(field) for field in ID_FIELDS]
    entity, subtype, geometry = (header.index(name) for name in ("entity_type", "entity_subtype", "geometry"))
    for row in reader:
        if row[entity] != "opening" or row[subtype] not in DOORS:
            continue
        key = tuple(int(row[i]) for i in keys)
        if key not in expected:
            raise ValueError(f"Uncatalogued opening at geometries.csv line {reader.line_num}")
        kind = DOORS[row[subtype]]
        out = polygons[key]
        uint(out, (reader.line_num - last_line[key]) * 2 + kind)
        write_rings(out, rings_from_wkt(row[geometry]))
        last_line[key] = reader.line_num
        counts[key][kind] += 1

    shards = [bytearray(MAGIC) for _ in range(SHARDS)]
    for key, expected_counts in sorted(expected.items()):
        if tuple(counts[key]) != expected_counts:
            raise ValueError(f"Per-subtype catalogue count mismatch for floor key {key}")
        shard = shards[key[-1] % SHARDS]
        for value in key:
            uint(shard, value)
        uint(shard, sum(expected_counts))
        payload = polygons[key]
        # Little-endian 32-bit byte offset length allows skipping unrelated floors.
        shard.extend(struct.pack("<I", len(payload)))
        shard.extend(payload)
    return shards


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--catalogue", type=Path, default=SITE_DATA / "swiss-catalogue.json")
    parser.add_argument("--output", type=Path, default=SITE_DATA / "swiss-openings")
    parser.add_argument("--check", action="store_true", help="Rebuild and compare every published shard")
    args = parser.parse_args()
    if archive_md5(args.archive) != MD5:
        parser.error("Archive does not match the version 3.0.0 checksum published by Zenodo")
    catalogue = json.loads(args.catalogue.read_bytes())
    if catalogue["source"]["archiveMd5"] != MD5 or catalogue["schemaVersion"] != 1:
        parser.error("Catalogue does not match the v3.0.0 geometry release")
    with zipfile.ZipFile(args.archive) as bundle, bundle.open(MEMBER) as raw, \
            io.TextIOWrapper(raw, encoding="utf-8", newline="") as records:
        shards = build(records, catalogue)
    if not args.check:
        args.output.mkdir(parents=True, exist_ok=True)
    for number, payload in enumerate(shards):
        path = args.output / f"{number:02x}.bin"
        if args.check:
            if path.read_bytes() != payload:
                parser.error("Source and published geometry disagree for " + path.name)
        else:
            path.write_bytes(payload)
    sizes = [len(part) for part in shards]
    print(f"{len(shards)} shards, {sum(sizes):,} bytes total, {max(sizes):,} bytes in largest shard")
    print(f"Per-floor counts verified across {len(catalogue['floors']):,} catalogue keys")


if __name__ == "__main__":
    main()
