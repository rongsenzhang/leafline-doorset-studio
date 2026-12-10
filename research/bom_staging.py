"""Import a Leafline review BOM into an append-only SQLite staging database."""
import argparse
from contextlib import closing
from decimal import Decimal
import hashlib
import json
import math
from pathlib import Path
import re
import sqlite3

if __package__:
    from .handover import MAX_BYTES, dump, reject_constant, unique_object
else:
    from handover import MAX_BYTES, dump, reject_constant, unique_object

FORMAT = "leafline.production-review.v2.3"
CATEGORIES = {"Leaf or core", "Frame and seals", "Hardware pack", "Assembly configuration for technical review"}
HEADER = {"schema", "caseDigest", "scope", "revision", "productionReleased", "lines"}
FIELDS = set("""traceId project level opening category openingQuantity nominalWidthMm nominalHeightMm
dimensionBasis sourceWidthAsRecorded sourceHeightAsRecorded componentSKU componentQuantity
manufacturingDimensions budgetUnitAllowanceGBP rateId sourceRefs unresolved productionReleased""".split())
SOURCE_FIELDS = {"id", "title", "locator", "documentId", "sha256", "href", "quote"}
DB_SCHEMA = """
CREATE TABLE IF NOT EXISTS bom_snapshots(
    snapshot_id INTEGER PRIMARY KEY, case_digest TEXT NOT NULL UNIQUE,
    content_sha256 TEXT NOT NULL, revision TEXT NOT NULL, scope TEXT NOT NULL,
    payload_json TEXT NOT NULL, imported_utc TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS bom_lines(
    snapshot_id INTEGER NOT NULL REFERENCES bom_snapshots, line_number INTEGER NOT NULL,
    trace_id TEXT NOT NULL, project TEXT NOT NULL, level TEXT, opening TEXT NOT NULL,
    category TEXT NOT NULL, opening_quantity INTEGER, nominal_width_mm REAL,
    nominal_height_mm REAL, dimension_basis TEXT NOT NULL, width_as_recorded_json TEXT,
    height_as_recorded_json TEXT, budget_unit_pence INTEGER, rate_id TEXT,
    component_sku TEXT CHECK(component_sku IS NULL),
    component_quantity INTEGER CHECK(component_quantity IS NULL),
    manufacturing_dimensions TEXT CHECK(manufacturing_dimensions IS NULL),
    production_released INTEGER NOT NULL DEFAULT 0 CHECK(production_released=0),
    unresolved_json TEXT NOT NULL,
    PRIMARY KEY(snapshot_id,line_number), UNIQUE(snapshot_id,trace_id,category)
);
CREATE TABLE IF NOT EXISTS bom_sources(
    snapshot_id INTEGER NOT NULL REFERENCES bom_snapshots, source_id TEXT NOT NULL,
    title TEXT NOT NULL, locator TEXT NOT NULL, document_id TEXT, document_sha256 TEXT,
    href TEXT, quote TEXT, PRIMARY KEY(snapshot_id,source_id)
);
CREATE TABLE IF NOT EXISTS bom_line_sources(
    snapshot_id INTEGER NOT NULL, line_number INTEGER NOT NULL, ordinal INTEGER NOT NULL,
    source_id TEXT NOT NULL, PRIMARY KEY(snapshot_id,line_number,ordinal),
    UNIQUE(snapshot_id,line_number,source_id),
    FOREIGN KEY(snapshot_id,line_number) REFERENCES bom_lines(snapshot_id,line_number),
    FOREIGN KEY(snapshot_id,source_id) REFERENCES bom_sources(snapshot_id,source_id)
);
"""


def require(condition, message):
    if not condition:
        raise ValueError(message)


def text(value, label):
    require(isinstance(value, str) and value.strip() and "\x00" not in value, f"Invalid {label}")
    return value


def is_hash(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{64}", value)


def positive(value, label):
    if value is not None:
        require(type(value) in (int, float) and 0 < value <= 2**53 - 1 and math.isfinite(value),
                f"Invalid {label}")
    return value


def recorded_dimension(value):
    if value is None:
        return None
    require(type(value) in (str, int, float, bool), "Invalid dimension as recorded")
    return dump(value)


def allowance(value, rate_id):
    if rate_id is not None:
        text(rate_id, "rate ID")
    if value is None:
        return None
    require(rate_id and isinstance(value, str) and re.fullmatch(r"[0-9]{1,14}(?:\.[0-9]{1,2})?", value),
            "A GBP unit allowance needs a non-negative price and a rate ID")
    return int(Decimal(value) * 100)


def read_export(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    require(len(raw) <= MAX_BYTES, f"Export exceeds {MAX_BYTES // (1024**2)} MiB")
    return json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object, parse_constant=reject_constant)


def insert_source(db, snapshot, number, ordinal, source, known_sources):
    require(isinstance(source, dict) and {"id", "title", "locator"} <= source.keys() <= SOURCE_FIELDS,
            "Invalid evidence reference fields")
    sid = text(source["id"], "source ID")
    for field in ("title", "locator"):
        text(source[field], field)
    for field in ("documentId", "href"):
        if field in source:
            text(source[field], field)
    if "quote" in source:
        require(isinstance(source["quote"], str), "Invalid evidence quotation")
    if "sha256" in source:
        require(is_hash(source["sha256"]), "Invalid source document SHA-256")
    if "documentId" in source:
        require("sha256" in source, "A referenced source document needs its original SHA-256")
    if sid in known_sources:
        require(known_sources[sid] == source, f"Conflicting provenance for source {sid}")
    else:
        db.execute("INSERT INTO bom_sources VALUES(?,?,?,?,?,?,?,?)",
                   (snapshot, sid, source["title"], source["locator"], source.get("documentId"),
                    source.get("sha256"), source.get("href"), source.get("quote")))
        known_sources[sid] = source
    db.execute("INSERT INTO bom_line_sources VALUES(?,?,?,?)", (snapshot, number, ordinal, sid))


def insert_lines(db, snapshot, doc):
    known_sources, by_trace, by_scope = {}, {}, {}
    trace_prefix = "DEMO-" + doc["caseDigest"][:16].upper() + "-"
    for number, row in enumerate(doc["lines"], 1):
        require(isinstance(row, dict) and set(row) == FIELDS, f"Invalid fields on BOM row {number}")
        require(row["productionReleased"] is False and all(row[field] is None for field in
                ("componentSKU", "componentQuantity", "manufacturingDimensions")),
                f"Row {number} asserts release or manufacturing data outside this review contract")
        trace = text(row["traceId"], "trace ID")
        suffix = trace.removeprefix(trace_prefix)
        require(trace.startswith(trace_prefix) and re.fullmatch(r"[0-9]{3,}", suffix)
                and 0 < int(suffix) <= 5000 and suffix == f"{int(suffix):03d}", "Trace ID and case digest disagree")
        project, opening = text(row["project"], "project"), text(row["opening"], "opening mark")
        level = None if row["level"] is None else text(row["level"], "level")
        key = (project, level, opening)
        require(by_trace.setdefault(trace, key) == key and by_scope.setdefault(key, trace) == trace,
                "An opening scope is attributed to conflicting trace IDs")
        require(isinstance(row["category"], str) and row["category"] in CATEGORIES, "Unknown review category")
        qty = row["openingQuantity"]
        require(qty is None or (type(qty) is int and 0 < qty <= 2**53 - 1), "Invalid opening quantity")
        issues = row["unresolved"]
        require(isinstance(issues, list) and all(isinstance(s, str) and s.strip() for s in issues),
                "Invalid unresolved findings")
        refs = row["sourceRefs"]
        require(isinstance(refs, list), "Invalid source reference list")
        db.execute("""INSERT INTO bom_lines(snapshot_id,line_number,trace_id,project,level,
            opening,category,opening_quantity,nominal_width_mm,nominal_height_mm,dimension_basis,
            width_as_recorded_json,height_as_recorded_json,budget_unit_pence,rate_id,unresolved_json)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                   (snapshot, number, trace, project, level, opening, row["category"], qty,
                    positive(row["nominalWidthMm"], "nominal width"), positive(row["nominalHeightMm"], "nominal height"),
                    text(row["dimensionBasis"], "dimension basis"), recorded_dimension(row["sourceWidthAsRecorded"]),
                    recorded_dimension(row["sourceHeightAsRecorded"]), allowance(row["budgetUnitAllowanceGBP"], row["rateId"]),
                    row["rateId"], dump(issues)))
        for ordinal, source in enumerate(refs, 1):
            insert_source(db, snapshot, number, ordinal, source, known_sources)


def stage(database, doc):
    require(isinstance(doc, dict) and set(doc) == HEADER and doc["schema"] == FORMAT, "Unsupported review BOM schema")
    require(doc["productionReleased"] is False, "A production release cannot enter review staging")
    require(is_hash(doc["caseDigest"]), "Invalid case digest")
    require(isinstance(doc["lines"], list) and 0 < len(doc["lines"]) <= 15000, "Expected 1–15,000 review rows")
    for field in ("revision", "scope"):
        text(doc[field], field)
    payload = dump(doc)
    fingerprint = hashlib.sha256(payload.encode("ascii")).hexdigest()
    with closing(sqlite3.connect(database, timeout=20)) as db:
        db.execute("PRAGMA foreign_keys=ON")
        db.executescript(DB_SCHEMA)
        with db:
            db.execute("BEGIN IMMEDIATE")
            previous = db.execute("SELECT snapshot_id,content_sha256 FROM bom_snapshots WHERE case_digest=?",
                                  (doc["caseDigest"],)).fetchone()
            if previous:
                require(previous[1] == fingerprint, "Changed BOM content claims an existing case digest")
                return previous[0], False
            snapshot = db.execute("""INSERT INTO bom_snapshots(case_digest,content_sha256,revision,scope,payload_json)
                VALUES(?,?,?,?,?)""", (doc["caseDigest"], fingerprint, doc["revision"], doc["scope"], payload)).lastrowid
            insert_lines(db, snapshot, doc)
    return snapshot, True


def status(database, trace=None):
    # A missing file should not become a new, empty database from a read command.
    with closing(sqlite3.connect(Path(database).resolve().as_uri() + "?mode=ro", uri=True)) as db:
        return db.execute("""SELECT s.snapshot_id,s.revision,l.project,l.level,l.opening,l.trace_id,
            COUNT(DISTINCT l.line_number),COUNT(DISTINCT r.source_id)
            FROM bom_snapshots s JOIN bom_lines l USING(snapshot_id)
            LEFT JOIN bom_line_sources r USING(snapshot_id,line_number)
            WHERE (? IS NULL OR l.trace_id=?) GROUP BY s.snapshot_id,l.trace_id
            ORDER BY s.snapshot_id,l.project,l.level,l.opening""", (trace, trace)).fetchall()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", required=True, type=Path, help="local staging database")
    sub = parser.add_subparsers(dest="action", required=True)
    sub.add_parser("import", help="import a downloaded review BOM JSON").add_argument("export", type=Path)
    sub.add_parser("status", help="list historical openings and source counts").add_argument("--trace")
    args = parser.parse_args()
    try:
        if args.action == "import":
            snapshot, created = stage(args.db, read_export(args.export))
            print(f"Snapshot {snapshot} {'imported' if created else 'already staged'}. Review only.")
        else:
            for snapshot, rev, project, level, opening, trace, lines, refs in status(args.db, args.trace):
                print(f"{snapshot} | {rev} | {project} / {level or '(unspecified level)'} / {opening} | "
                      f"{trace} | {lines} review rows | {refs} sources | production withheld")
    except (ValueError, OSError, sqlite3.Error, RecursionError) as error:
        parser.exit(2, f"Staging error: {error}\n")


if __name__ == "__main__":
    main()
