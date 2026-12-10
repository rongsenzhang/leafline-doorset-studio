"""Archive and inspect a Leafline browser handover using Python and SQLite."""
import argparse
import hashlib
import json
import sqlite3
import sys
from datetime import datetime
from pathlib import Path

MAX_BYTES = 48 * 1024 * 1024
MAX_ITEMS = 50000
SCHEMA = """
CREATE TABLE IF NOT EXISTS handovers(
    id INTEGER PRIMARY KEY, digest TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL,
    payload_json TEXT NOT NULL, rates_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sources(
    handover_id INTEGER NOT NULL REFERENCES handovers(id),
    kind TEXT NOT NULL, content_json TEXT NOT NULL,
    PRIMARY KEY(handover_id, kind)
);
CREATE TABLE IF NOT EXISTS openings(
    handover_id INTEGER NOT NULL REFERENCES handovers(id), position INTEGER NOT NULL,
    door_id TEXT NOT NULL, source_line INTEGER NOT NULL, location TEXT,
    quantity INTEGER, width_mm INTEGER, height_mm INTEGER, fire TEXT,
    acoustic_db INTEGER, finish TEXT, row_json TEXT NOT NULL,
    PRIMARY KEY(handover_id, position)
);
CREATE TABLE IF NOT EXISTS spec_evidence(
    handover_id INTEGER NOT NULL, position INTEGER NOT NULL, seq INTEGER NOT NULL,
    spec_json TEXT NOT NULL,
    PRIMARY KEY(handover_id, position, seq),
    FOREIGN KEY(handover_id, position) REFERENCES openings(handover_id, position)
);
CREATE TABLE IF NOT EXISTS issues(
    handover_id INTEGER NOT NULL, position INTEGER NOT NULL, seq INTEGER NOT NULL,
    code TEXT NOT NULL, field TEXT NOT NULL, owner TEXT NOT NULL, message TEXT NOT NULL,
    status TEXT NOT NULL, issue_json TEXT NOT NULL,
    PRIMARY KEY(handover_id, position, seq),
    FOREIGN KEY(handover_id, position) REFERENCES openings(handover_id, position)
);
CREATE TABLE IF NOT EXISTS events(
    handover_id INTEGER NOT NULL REFERENCES handovers(id), seq INTEGER NOT NULL,
    at TEXT NOT NULL, role TEXT NOT NULL, door TEXT NOT NULL, action TEXT NOT NULL,
    note TEXT NOT NULL, event_json TEXT NOT NULL,
    PRIMARY KEY(handover_id, seq)
);
CREATE VIEW IF NOT EXISTS open_issues AS
SELECT i.handover_id, o.position, o.door_id, o.source_line, i.seq, i.code, i.field,
       i.owner, i.message, i.status
FROM issues i JOIN openings o USING(handover_id, position)
WHERE i.status NOT IN ('closed','resolved');
"""


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key {key!r}")
        result[key] = value
    return result


def reject_constant(token):
    raise ValueError(f"Invalid JSON number {token}")


def dump(value):
    return json.dumps(value, ensure_ascii=True, sort_keys=True, allow_nan=False, separators=(",", ":"))


def array(value, name):
    if not isinstance(value, list) or len(value) > MAX_ITEMS:
        raise ValueError(f"{name} must be a list of at most {MAX_ITEMS} entries")
    return value


def obj(value, name):
    if not isinstance(value, dict):
        raise ValueError(f"{name} must be an object")
    return value


def string(value, name):
    if not isinstance(value, str) or "\x00" in value:
        raise ValueError(f"{name} must be text without NUL")
    return value


def number(value, name):
    if value is None:
        return None
    if type(value) is not int or value < 0 or value > 2**53 - 1:
        raise ValueError(f"{name} must be null or a non-negative safe integer")
    return value


def stamp(value, name):
    value = string(value, name)
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError(f"{name} must be an ISO timestamp") from exc
    if parsed.utcoffset() is None:
        raise ValueError(f"{name} needs a timezone")
    return value


def source_line(value):
    if not number(value, "sourceLine"):
        raise ValueError("sourceLine must identify a positive source line")
    return value


def issue_fields(issue):
    if isinstance(issue, str):
        return ("", "", "", string(issue, "issue"), "open", dump(issue))
    obj(issue, "issue")
    message = next((issue[k] for k in ("message", "detail", "text") if k in issue), None)
    status = string(issue.get("status", "open"), "issue status").strip().lower()
    if "resolved" in issue:
        if type(issue["resolved"]) is not bool:
            raise ValueError("resolved must be a boolean")
        if issue["resolved"]:
            status = "resolved"
    return (
        string(issue.get("code", ""), "issue code"),
        string(issue.get("field", ""), "issue field"),
        string(issue.get("owner", ""), "issue owner"),
        string(message, "issue message"), status, dump(issue),
    )


def read_pack(path):
    with path.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    if len(raw) > MAX_BYTES:
        raise ValueError("Handover exceeds the 48 MiB import limit")
    pack = obj(json.loads(raw.decode("utf-8-sig"), object_pairs_hook=unique_object,
                          parse_constant=reject_constant), "handover")
    if pack.get("schema") != "leafline.handover.v1":
        raise ValueError("Unsupported handover schema")
    stamp(pack.get("createdAt"), "createdAt")
    source = obj(pack.get("source"), "source")
    for key in ("schedule", "specification", "plan"):
        if key not in source:
            raise ValueError(f"Missing source.{key}")
    array(pack.get("rows"), "rows")
    array(pack.get("events"), "events")
    if "packHolds" in pack:
        for hold in array(pack["packHolds"], "packHolds"):
            string(hold, "pack hold")
    if "rates" not in pack:
        raise ValueError("Missing rates")
    return pack


def insert_opening(db, archive, position, row):
    obj(row, "opening")
    values = (
        archive, position, string(row.get("id"), "opening ID"),
        source_line(row.get("sourceLine")), string(row.get("location"), "location"),
        number(row.get("quantity"), "quantity"), number(row.get("width"), "width"),
        number(row.get("height"), "height"), string(row.get("fire"), "fire"),
        number(row.get("acoustic"), "acoustic"), string(row.get("finish"), "finish"),
        dump(row),
    )
    db.execute("INSERT INTO openings VALUES(?,?,?,?,?,?,?,?,?,?,?,?)", values)
    for seq, spec in enumerate(array(row.get("specs"), "specs"), 1):
        db.execute("INSERT INTO spec_evidence VALUES(?,?,?,?)", (archive, position, seq, dump(spec)))
    for seq, issue in enumerate(array(row.get("issues"), "issues"), 1):
        db.execute("INSERT INTO issues VALUES(?,?,?,?,?,?,?,?,?)",
                   (archive, position, seq, *issue_fields(issue)))


def import_pack(db, path):
    pack = read_pack(path)
    payload = dump(pack)
    digest = hashlib.sha256(payload.encode("ascii")).hexdigest()
    db.execute("PRAGMA foreign_keys=ON")
    db.execute("PRAGMA trusted_schema=OFF")
    db.executescript(SCHEMA)
    with db:
        db.execute("BEGIN IMMEDIATE")
        prior = db.execute("SELECT id FROM handovers WHERE digest=?", (digest,)).fetchone()
        if prior:
            return prior[0], False
        inserted = db.execute(
            "INSERT INTO handovers(digest,created_at,payload_json,rates_json) VALUES(?,?,?,?)",
            (digest, pack["createdAt"], payload, dump(pack["rates"])),
        )
        archive = inserted.lastrowid
        for kind, content in pack["source"].items():
            db.execute("INSERT INTO sources VALUES(?,?,?)", (archive, kind, dump(content)))
        for position, row in enumerate(pack["rows"], 1):
            insert_opening(db, archive, position, row)
        for seq, event in enumerate(pack["events"], 1):
            obj(event, "event")
            db.execute("INSERT INTO events VALUES(?,?,?,?,?,?,?,?)", (
                archive, seq, stamp(event.get("at"), "event time"),
                *(string(event.get(key), key) for key in ("role", "door", "action", "note")), dump(event),
            ))
    return archive, True


def inspect_issues(db, snapshot):
    if snapshot is None:
        snapshot = db.execute("SELECT MAX(id) FROM handovers").fetchone()[0]
    archive = db.execute("SELECT payload_json FROM handovers WHERE id=?", (snapshot,)).fetchone()
    if archive is None:
        raise ValueError("No such imported snapshot")
    pack_holds = json.loads(archive[0]).get("packHolds")
    db.row_factory = sqlite3.Row
    found = db.execute("""
        SELECT door_id, source_line, code, field, owner, message, status
        FROM open_issues WHERE handover_id=? ORDER BY position, seq
    """, (snapshot,))
    return {"snapshot": snapshot, "openPackHolds": pack_holds, "openRowIssues": [dict(r) for r in found]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    load = commands.add_parser("import", help="Archive a browser-exported JSON snapshot")
    load.add_argument("json", type=Path)
    load.add_argument("--db", type=Path, required=True)
    review = commands.add_parser("issues", help="Query open row issues in the latest import or --snapshot")
    review.add_argument("--db", type=Path, required=True)
    review.add_argument("--snapshot", type=int)
    args = parser.parse_args()
    try:
        if args.command == "issues" and not args.db.is_file():
            raise ValueError("Database file does not exist")
        uri = args.db.resolve().as_uri() + ("?mode=ro" if args.command == "issues" else "?mode=rwc")
        db = sqlite3.connect(uri, timeout=20, uri=True)
        try:
            if args.command == "import":
                snapshot, added = import_pack(db, args.json)
                print(json.dumps({"snapshot": snapshot, "new": added}))
            else:
                print(json.dumps(inspect_issues(db, args.snapshot), indent=2, ensure_ascii=True))
        finally:
            db.close()
    except (ValueError, OSError, sqlite3.Error, RecursionError) as exc:
        parser.exit(2, f"Cannot {args.command} handover: {ascii(str(exc))}\n")


if __name__ == "__main__":
    main()
