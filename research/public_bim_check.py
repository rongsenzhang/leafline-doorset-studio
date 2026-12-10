"""Independently check a published receipt against raw STEP declarations and BCF XML."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile

# Schependomlaan stores these occurrence attributes as STEP strings, references, numbers or $.
FIELD = re.compile(r"'(?:''|[^'])*'|\$|#[0-9]+|[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?", re.I)
ENTITY = re.compile(r"^\s*#(\d+)\s*=\s*IFCDOOR\((.+?)\);", re.M | re.S | re.I)


def read_text(field):
    return None if field == "$" else field[1:-1].replace("''", "'")


def check(receipt, ifc_path, bcf_path):
    source = ifc_path.read_bytes()
    if sha256(source).hexdigest() != receipt["model"]["sha256"] or sha256(bcf_path.read_bytes()).hexdigest() != receipt["review"]["sha256"]:
        raise ValueError("Original file SHA-256 mismatch")
    actual = {}
    for match in ENTITY.finditer(source.decode("latin-1")):
        fields = FIELD.findall(match[2])
        if len(fields) != 10:
            raise ValueError("Unexpected STEP field count")
        actual[int(match[1])] = (read_text(fields[0]), read_text(fields[2]), read_text(fields[7]),
                                None if fields[8] == "$" else float(fields[8]), None if fields[9] == "$" else float(fields[9]))
    expected = {r["step"]: (r["globalId"], r["name"], r["tag"], r["overallHeight"],r["overallWidth"]) for r in receipt["doors"]}
    if not actual == expected:
        raise ValueError("STEP identities, tags, dimensions or names disagree with receipt")
    guids = {attrs[0] for attrs in actual.values()}
    selections = []
    with ZipFile(bcf_path) as archive:
        for member in sorted(n for n in archive.namelist() if n.endswith(".bcfv")):
            for component in ET.fromstring(archive.read(member)).iter("Component"):
                guid = component.get("IfcGuid")
                if component.get("Selected") == "true" and guid in guids:
                    selections.append((member,guid))
    reference = [(t["member"], d["globalId"]) for d in receipt["doors"] for t in d["coordination"]]
    if Counter(reference) != Counter(selections):
        raise ValueError("Selected BCF component reference mismatch")
    print(f"{len(actual)} raw STEP rows matched on ID, name, tag, width and height; {len(selections)} selected BCF door references matched.")


if __name__ == "__main__":
    cmd = argparse.ArgumentParser(description=__doc__)
    for key in ("receipt","ifc","bcf"):
        cmd.add_argument(key, type=Path)
    a = cmd.parse_args()
    check(json.loads(a.receipt.read_text()), a.ifc, a.bcf)
