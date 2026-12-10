"""Export all source WKT on one Swiss Dwellings floor, retaining the unrounded coordinate text."""

import argparse
import csv
import io
import tempfile
import zipfile
from pathlib import Path

from extract import ID_FIELDS, MD5, MEMBER, archive_md5

FIELDS = [*ID_FIELDS, "unit_id", "area_id", "unit_usage", "entity_type", "entity_subtype",
          "geometry", "elevation", "height"]


def export(records, output, floor):
    reader = csv.reader(records)
    header = next(reader)
    key_indices = [header.index(name) for name in ID_FIELDS]
    values = [header.index(name) for name in FIELDS]
    requested = tuple(str(value) for value in floor)
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow(["source_row", *FIELDS])
    count = 0
    for record in reader:
        if all(record[i] == value for i, value in zip(key_indices, requested)):
            writer.writerow([reader.line_num, *(record[i] for i in values)])
            count += 1
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    for field in ID_FIELDS:
        parser.add_argument(field, type=int)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.archive.resolve() == args.output.resolve():
        parser.error("Choose a CSV destination separate from the source archive")
    if archive_md5(args.archive) != MD5:
        parser.error("Archive does not match Zenodo's version 3.0.0 MD5")
    floor = tuple(getattr(args, field) for field in ID_FIELDS)
    with tempfile.NamedTemporaryFile(dir=args.output.parent, delete=False, mode="w",
                                     encoding="utf-8", newline="") as temporary:
        destination = Path(temporary.name)
    try:
        with zipfile.ZipFile(args.archive) as bundle, bundle.open(MEMBER) as raw, \
                io.TextIOWrapper(raw, encoding="utf-8", newline="") as records, \
                destination.open("w", encoding="utf-8", newline="") as output:
            count = export(records, output, floor)
        if not count:
            parser.error("No geometry rows match that site, building, plan and floor key")
        destination.replace(args.output)
    finally:
        destination.unlink(missing_ok=True)
    print(f"Exported {count} source rows to {args.output}")


if __name__ == "__main__":
    main()
