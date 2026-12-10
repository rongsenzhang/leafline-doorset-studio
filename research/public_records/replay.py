"""Rebuild document- and event-level observations from the six hashed sources."""
import argparse
import csv
import hashlib
import json
import re
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
import xml.etree.ElementTree as ET

import pdfplumber

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "site/data/public-records"
SOURCES = json.loads((OUT / "sources.json").read_text())
NS = {"p": "http://schemas.microsoft.com/project"}


def source_files(directory):
    directory.mkdir(parents=True, exist_ok=True)
    files = {}
    for name, source in SOURCES.items():
        path = directory / name
        if not path.exists():
            with urllib.request.urlopen(source["url"], timeout=60) as response:
                data = response.read()
        else:
            data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != source["sha256"]:
            raise ValueError(f"{name}: publisher bytes differ from the audited edition")
        if not path.exists():
            path.write_bytes(data)
        files[name] = path
    return files


def centre(word):
    return [round((word["x0"] + word["x1"]) / 2, 1), round((word["top"] + word["bottom"]) / 2, 1)]


def mckee(path):
    with pdfplumber.open(path) as doc:
        page = doc.pages[0]
        # Regions and the 9–10 pt capsule-label style were recorded by visual inspection.
        # Coordinates are in displayed page points. Permit and construction PDF rotations differ.
        plan = page.crop((150, 65, 1280, 1325)).extract_words(extra_attrs=["size"])
        numeric = [w for w in plan if re.fullmatch(r"\d{3}", w["text"])]
        marks = sorted((w for w in numeric if 9 <= w["size"] < 10), key=lambda w: w["text"])
        room_numbers = sorted(w["text"] for w in numeric if 12 <= w["size"] < 13)
        column = page.crop((1660, 1984, 1715, 2022)).extract_words()
        schedule = sorted(w["text"] for w in column if w["text"].isdigit())
        references = page.crop((2399, 1984, 2502, 2022)).extract_text().splitlines()
        mark_set = {w["text"] for w in marks}
        return {"page": 1, "rotation": page.rotation, "marks": [{"mark": w["text"], "xy": centre(w)} for w in marks],
                "scheduleIds": schedule, "roomNumbersExcluded": room_numbers,
                "referenceIds": sorted({i for line in references for i in re.findall(r"\d{3}", line)}),
                "planOnly": sorted(mark_set - set(schedule)), "scheduleOnly": sorted(set(schedule) - mark_set)}


def offices(path):
    with pdfplumber.open(path) as doc:
        page = doc.pages[0]
        notes = page.crop((1790, 350, 2085, 515)).extract_words()
        words = [w["text"] if w["upright"] else w["text"][::-1] for w in notes]
        quantities = page.crop((1488, 1604, 1515, 1652)).extract_words()
        descriptions = page.crop((1550, 1604, 1805, 1652)).extract_text().splitlines()
        return {"plan": {"inset": words.count("GLASS"), "sidelight": words.count("SIDELIGHT")},
                "schedule": {"inset": sum(int(q["text"]) for q,t in zip(quantities, descriptions, strict=True) if "GLAZING" in t),
                             "sidelight": sum(int(q["text"]) for q,t in zip(quantities, descriptions, strict=True) if "SIDELIGHT" in t)},
                "hasUniqueOpeningMarks": False}


def operations(events, programme):
    with events.open(encoding="cp1252", newline="") as f:
        rows = [r for r in csv.DictReader(f) if any(r.values())]
    door_rows = [r for r in rows if r["IfcClass"] == "IfcDoor"]
    tasks = ET.parse(programme).findall("p:Tasks/p:Task", NS)
    by_window = defaultdict(list)
    for task in tasks:
        def value(field):
            return task.findtext("p:" + field, namespaces=NS) or ""
        if value("Summary") == "0":
            by_window[(value("Name"), value("Start")[:10], value("Finish")[:10])].append(value("UID"))
    def iso(date):
        return datetime.strptime(date, "%d-%m-%Y").date().isoformat()
    groups = defaultdict(list)
    for row in door_rows:
        groups[(row["TaskID"],row["TaskName"],iso(row["TaskStart"]),iso(row["TaskFinish"]))].append(row)
    batches = []
    for (ident,name,start,finish), group in sorted(groups.items(), key=lambda g:g[0][2:]):
        counts = Counter(r["Element on time or not"] for r in group)
        batches.append({"task":ident, "name":name, "start":start, "finish":finish, "records":len(group),
                        "distinctDoors":len({r["GUID"] for r in group}), "onTime":counts["On time"],
                        "late":counts["Too late"], "unknown":len(group)-counts["Too late"]-counts["On time"],
                        "programmeUIDs":by_window.get((name,start,finish),[])})
    return {"nonemptyEvents":len(rows), "doorEvents":len(door_rows), "distinctDoors":len({r["GUID"] for r in door_rows}),
            "doorsWithLateLabel":len({r["GUID"] for r in door_rows if r["Element on time or not"]=="Too late"}),
            "batches":batches}


def fitting(path):
    with pdfplumber.open(path) as pdf:
        prep = " ".join(pdf.pages[4].extract_text().split())
        handling = " ".join(pdf.pages[5].extract_text().split())
    match = re.search(r"(\d+)mm ±(\d+)mm less in height and (\d+)mm ±(\d+)mm less in width", prep)
    if not match or "specified structural opening" not in prep or "Single doorsets are supplied fully assembled" not in handling or "unassembled format" not in handling:
        raise ValueError("Public fitting document wording or layout changed")
    height, htol, width, wtol = map(int, match.groups())
    return {"part":"Doorset outer size", "basis":"Specified structural opening",
            "heightOffset":height, "widthOffset":width, "heightTolerance":htol, "widthTolerance":wtol,
            "single":"Supplied assembled","pair":"Factory dry-fitted, supplied unassembled", "pages":[5,6]}


def replay(files):
    return {"schema":"leafline.public-records.v2.5","permit":mckee(files["permit"]),
            "construction":mckee(files["construction"]),"offices":offices(files["offices"]),
            "operations":operations(files["events"],files["programme"]),"fitting":fitting(files["fitting"])}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path, help="Directory outside the repository for the public originals")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    result = replay(source_files(args.cache))
    dest = OUT / "observations.json"
    if args.check:
        if result != json.loads(dest.read_text()):
            raise SystemExit("Replayed evidence differs from the published record.")
        print("All six source fingerprints and both document / operations replays agree.")
    else:
        dest.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
