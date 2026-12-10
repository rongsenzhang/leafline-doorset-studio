"""Independently extract selected catalogue facts from publisher responses and compare the site snapshot."""
import argparse
import hashlib
import json
import logging
import re
import subprocess
import sys
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path

from pypdf import PdfReader

DATA = Path(__file__).resolve().parents[2] / "site/data/public-rates.json"
logging.getLogger("pypdf").setLevel(logging.ERROR)


class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts = []
        self.hidden = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.hidden += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.hidden -= 1

    def handle_data(self, value):
        if not self.hidden:
            self.parts.append(value)


def flattened(s):
    return " ".join(s.split())


def visible(path):
    parser = VisibleText()
    parser.feed(path.read_text(encoding="utf-8"))
    return flattened(" ".join(parser.parts))


def pence(s):
    return int(Decimal(s.replace(",", "")) * 100)


def require(test, message):
    if not test:
        raise ValueError(message)


def verify_closer(files, rows, manufacturer):
    values = {}
    pdf = PdfReader(files["allegion"])
    limits = re.search(r"up to (\d+)kg and (\d+)mm wide", flattened(pdf.pages[1].extract_text()))
    require(limits is not None, "Briton page 2: manufacturer limits missing")
    mass, width = map(int, limits.groups())
    require((mass, width) == (manufacturer["maximumLeafMassKg"], manufacturer["maximumLeafWidthMm"]) and
            "2003V" in pdf.pages[2].extract_text() and "SES" in pdf.pages[2].extract_text(),
            "Briton family, finish or maximum differs")

    html = visible(files["dho"])
    require("2003V.SES" in html, "Door Hardware Online part identity changed")
    segment = html.split("The Briton 2003V is", 1)[-1].split("Earn ", 1)[0]
    for basis, suffix in (("inc", "inc"), ("ex", "ex")):
        hits = [pence(x) for x in re.findall(r"£\s*([\d,]+\.\d{2})\s+" + suffix + r"\.?\s+VAT", segment, re.I)]
        hits = {x for x in hits if x > 0}
        require(len(hits) == 1, "Door Hardware Online: missing or ambiguous " + basis + " unit price")
        values["dho-closer", basis] = hits.pop()

    html = visible(files["wme"])
    require("2003V.SES" in html, "WME part identity changed")
    match = re.search(r"Price £([\d,]+\.\d{2}) Incl\.? VAT", html, re.I)
    require(match is not None, "WME: VAT-inclusive price missing")
    values["wme-closer", "inc"] = pence(match.group(1))
    wme = json.loads(files["wme-data"].read_bytes())
    matching = [v for v in wme["variants"] if v["sku"] == rows["wme-closer"]["sku"] and
                str(v["id"]) == rows["wme-closer"]["variant"]]
    require(len(matching) == 1 and matching[0]["price"] == values["wme-closer", "inc"], "WME page and variant disagree")

    return values, {"mm": width, "kg": mass}


def verify_doorset(files, rows):
    values = {}
    variants = json.loads(files["dso-data"].read_bytes())["variants"]
    for key in ("set-686", "set-926"):
        item = rows[key]
        hits = [v for v in variants if str(v["id"]) == item["variant"] and v["sku"] == item["sku"]]
        require(len(hits) == 1, "Missing doorset SKU/variant pair: " + key)
        v = hits[0]
        d = item["dimensions"]
        require([int(num) for num in re.findall(r"\d+", v["title"])] ==
                [d["setHeight"], d["setWidth"], d["leafHeight"], d["leafWidth"], d["leafThickness"]],
                key + ": source size or dimension basis changed")
        values[key, "inc"] = v["price"]

    return values


def verify_kit(files, rows):
    values = {}
    pdf = PdfReader(files["portman"])
    require("April 2025" in flattened(pdf.pages[0].extract_text()), "Portman edition mismatch")
    terms = flattened(pdf.pages[1].extract_text())
    require("VAT is not included" in terms and "carriage is charged at cost" in terms.lower(), "Portman VAT or carriage terms changed")
    lines = pdf.pages[4].extract_text().splitlines()
    for key in ("kit-standard", "kit-intermediate"):
        row = rows[key]
        pattern = re.escape(row["sku"]) + r"\s+PORTMAN .+? for doors (\d+)-(\d+)mm wide, up to (\d+)mm high and (\d+)mm thick\.\s+([\d,]+\.\d{2})"
        found = [re.fullmatch(pattern, flattened(line), re.I) for line in lines]
        found = [m.groups() for m in found if m]
        require(len(found) == 1, "Portman page 5: expected one complete row for " + row["sku"])
        a, b, h, t, price = found[0]
        require(row["constraints"] == dict(minWidth=int(a), maxWidth=int(b), maxHeight=int(h), thickness=int(t)),
                key + ": kit dimensions do not match the source row")
        values[key, "ex"] = pence(price)

    return values


def sources_for(data, case):
    ids = {source for row in data["offers"] if case == "all" or row["case"] == case for source in row["ref"]}
    return [s for s in data["sources"] if s["id"] in ids and "localName" in s]


def verify(data, directory, case="all"):
    sources = sources_for(data, case)
    files = {s["id"]: directory / s["localName"] for s in sources}
    fingerprints = {}
    for source in sources:
        key = source["id"]
        digest = hashlib.sha256(files[key].read_bytes()).hexdigest()
        matches = digest == source["sha256"]
        fingerprints[key] = {"sha256": digest, "byteIdenticalToObservation": matches}
        if source["immutableEdition"]:
            require(matches, key + ": published PDF bytes changed. Review the new edition.")
    rows = {row["id"]: row for row in data["offers"] if case == "all" or row["case"] == case}
    values = {}
    report = {"case": case, "sourceFingerprints": fingerprints}
    if case in ("all", "closer"):
        closer_values, report["modelLimits"] = verify_closer(files, rows, data["manufacturer"])
        values.update(closer_values)
    if case in ("all", "doorset"):
        values.update(verify_doorset(files, rows))
    if case in ("all", "kit"):
        values.update(verify_kit(files, rows))
    expected = {(key, basis): row[basis] for key, row in rows.items() for basis in ("inc", "ex") if row[basis] is not None}
    require(values == expected, "Public rate fields differ from the observation. Inspect the source and retain the prior dated record. Received " + str(values))
    report["checkedRatesPence"] = {key + "." + basis: n for (key, basis), n in values.items()}
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="Directory containing the six localName source responses")
    parser.add_argument("--fetch", action="store_true", help="Download a fresh set of publisher files into a new or empty directory")
    parser.add_argument("--case", choices=["all", "closer", "doorset", "kit"], default="all",
                        help="Verify an individual source group independently")
    args = parser.parse_args()
    data = json.loads(DATA.read_bytes())
    if args.fetch:
        args.directory.mkdir(parents=True, exist_ok=True)
        if any(args.directory.iterdir()):
            parser.error("Choose an empty directory for a fresh observation; existing source receipts are retained.")
        missing = []
        for source in sources_for(data, args.case):
            path = args.directory / source["localName"]
            result = subprocess.run(["curl", "--fail", "--location", "--silent", "--show-error", "--max-time", "50",
                                     "--output", str(path), source["url"]])
            if result.returncode:
                path.unlink(missing_ok=True)
                missing.append(source["localName"])
        if missing:
            sys.exit("Some publishers could not be reached. Keep downloaded receipts and supply these originals before verifying: "
                     + ", ".join(missing))
    try:
        print(json.dumps(verify(data, args.directory, args.case), indent=2))
    except (ValueError, KeyError, OSError) as error:
        sys.exit(str(error))


if __name__ == "__main__":
    main()
