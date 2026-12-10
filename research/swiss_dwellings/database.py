"""Build a local SQLite copy of all four CSV tables from Swiss Dwellings v3."""
import argparse
import csv
import io
from itertools import zip_longest
import os
from pathlib import Path
import sqlite3
import tempfile
from zipfile import ZipFile

from extract import archive_md5, MD5

TABLES = ("geometries", "simulations", "locations", "location_ratings")
PREFIX = "swiss-dwellings-v3.0.0/"
INDEXES = {
    "geometries": ("site_id", "building_id", "plan_id", "floor_id"),
    "simulations": ("site_id", "building_id", "plan_id", "floor_id"),
    "locations": ("building_id",),
    "location_ratings": ("building_id",),
}


def identifier(name):
    return '"' + name.replace('"', '""') + '"'


def import_table(db, archive, table):
    member = PREFIX + table + ".csv"
    with archive.open(member) as raw, io.TextIOWrapper(raw, newline="", encoding="utf-8-sig") as text:
        rows = csv.reader(text, strict=True)
        header = next(rows)
        if len(set(header)) != len(header) or "source_record" in header:
            raise ValueError(f"Unexpected columns in {member}")
        columns = ", ".join(identifier(name) + " TEXT NOT NULL" for name in header)
        db.execute(f"CREATE TABLE {table} (source_record INTEGER PRIMARY KEY, {columns})")
        placeholders = ",".join("?" for _ in range(len(header) + 1))
        records = ((number, *row) for number, row in enumerate(rows, start=2))
        db.executemany(f"INSERT INTO {table} VALUES ({placeholders})", records)
    count, = db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()
    keys = ", ".join(identifier(key) for key in INDEXES[table])
    db.execute(f"CREATE INDEX {table}_source_key ON {table} ({keys})")
    db.execute("INSERT INTO source_files VALUES (?,?,?,?)",
               (table, member, count, len(header)))
    return count


def verify_table(db, archive, table):
    member = PREFIX + table + ".csv"
    with archive.open(member) as raw, io.TextIOWrapper(raw, newline="", encoding="utf-8-sig") as text:
        rows = csv.reader(text, strict=True)
        header = next(rows)
        stored = db.execute(f"SELECT * FROM {table} ORDER BY source_record")
        if [column[0] for column in stored.description] != ["source_record", *header]:
            raise ValueError(f"Column mismatch in {table}")
        count = 0
        for source_line, (row, record) in enumerate(zip_longest(rows, stored), start=2):
            if row is None or record is None or (source_line, *row) != record:
                raise ValueError(f"Value or record-count mismatch in {table} at record {source_line}")
            count += 1
    return count


def verify_database(archive_path, target):
    if archive_md5(archive_path) != MD5:
        raise ValueError("Archive MD5 does not match the published v3 deposit")
    db = sqlite3.connect(target.resolve().as_uri() + "?mode=ro", uri=True)
    try:
        with ZipFile(archive_path) as archive:
            for table in TABLES:
                count = verify_table(db, archive, table)
                print(f"{table}: every cell checked in {count:,} source records", flush=True)
    finally:
        db.close()


def build(archive_path, target):
    if target.exists():
        raise FileExistsError(f"Output already exists: {target}")
    if archive_md5(archive_path) != MD5:
        raise ValueError("Archive MD5 does not match the published v3 deposit")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as work:
        temp = Path(work) / "database.sqlite"
        db = sqlite3.connect(temp)
        try:
            with db, ZipFile(archive_path) as archive:
                db.execute("CREATE TABLE source_files (table_name TEXT PRIMARY KEY, member TEXT, records INTEGER, source_columns INTEGER)")
                for table in TABLES:
                    count = import_table(db, archive, table)
                    print(f"{table}: {count:,} source records", flush=True)
            if db.execute("PRAGMA quick_check").fetchone() != ("ok",):
                raise RuntimeError("SQLite consistency check failed")
        finally:
            db.close()
        # Link only the completed database. An existing or concurrently created output is preserved.
        os.link(temp, target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--verify", action="store_true", help="compare every saved cell to the official archive")
    args = parser.parse_args()
    operation = verify_database if args.verify else build
    operation(args.archive, args.output)
