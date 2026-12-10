"""Extract explicit door-opening-host paths and the declared wall fields in the pinned IFC."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re

from public_bim_extract import INPUTS, source


def wall_fields(wall):
    from ifcopenshell.util.element import get_type
    properties = []
    for scope, item in (("occurrence", wall), ("type", get_type(wall))):
        if item is None:
            continue
        psets = ([r.RelatingPropertyDefinition for r in item.IsDefinedBy if r.is_a("IfcRelDefinesByProperties")]
                 if scope == "occurrence" else item.HasPropertySets or ())
        for ps in psets:
            if not ps.is_a("IfcPropertySet") or ps.Name != "Pset_WallCommon":
                continue
            for prop in ps.HasProperties:
                nv = prop.NominalValue if prop.is_a("IfcPropertySingleValue") else None
                properties.append({"name": prop.Name, "propertyStep": prop.id(), "psetStep": ps.id(), "scope": scope,
                                   "propertyClass": prop.is_a(), "valueType": nv.is_a() if nv is not None else None,
                                   "value": nv.wrappedValue if nv is not None else None})
    return properties


def extract(path):
    import ifcopenshell
    metadata = source(path, "model")
    if metadata["sha256"] != INPUTS["model"][1]:
        raise ValueError("This published graph is specific to the pinned Schependomlaan design model")
    model = ifcopenshell.open(str(path))
    walls = {w.id(): wall_fields(w) for w in model.by_type("IfcWall")}
    paths, hosts = {}, {}
    for door in sorted(model.by_type("IfcDoor"), key=lambda obj: obj.id()):
        entries = []
        for fills in door.FillsVoids or ():
            opening = fills.RelatingOpeningElement
            for voids in opening.VoidsElements or ():
                host = voids.RelatingBuildingElement
                entries.append({"fills": fills.id(), "opening": opening.id(), "voids": voids.id(), "host": host.id()})
                hosts[host.id()] = {"step": host.id(), "globalId": host.GlobalId, "class": host.is_a(),
                                    "name": host.Name, "wallProperties": walls.get(host.id())}
            if not opening.VoidsElements:
                entries.append({"fills": fills.id(), "opening": opening.id(), "voids": None, "host": None})
        paths[door.GlobalId] = {"door": door.id(), "paths": entries}
    counts = Counter(p["name"] for properties in walls.values() for p in properties)
    return {"schema": "leafline.ifc-hosts.v1", "source": metadata, "doors": paths,
            "hosts": hosts, "wallCount": len(walls), "wallPropertyCounts": dict(sorted(counts.items()))}


def verify_raw(doc, path):
    # Relationship endpoint order is specified in IFC2x3 (Relating first, Related second).
    data = path.read_text(encoding="latin-1")
    rel = re.compile(r"^\s*#(\d+)\s*=\s*(IFCRELFILLSELEMENT|IFCRELVOIDSELEMENT)\((.*?)\);", re.I | re.M | re.S)
    fills, voids = {}, {}
    for m in rel.finditer(data):
        ends = re.search(r",\s*#(\d+)\s*,\s*#(\d+)\s*$", m[3])
        if not ends:
            raise ValueError(f"Missing source endpoints at #{m[1]}")
        (fills if m[2].upper() == "IFCRELFILLSELEMENT" else voids)[int(m[1])] = tuple(map(int, ends.groups()))
    door_ids = {r["door"] for r in doc["doors"].values()}
    observed = {(door, f, opening, v, host) for f,(opening,door) in fills.items() if door in door_ids
                for v,(host,cut) in voids.items() if cut == opening}
    extracted = {(r["door"], p["fills"], p["opening"], p["voids"], p["host"])
                 for r in doc["doors"].values() for p in r["paths"] if p["host"] is not None}
    if observed != extracted:
        raise ValueError("Raw STEP relation endpoints disagree with the extracted graph")
    return len(observed)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ifc", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    result = extract(args.ifc)
    count = verify_raw(result, args.ifc)
    args.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(result['doors'])} doors, {count} complete raw STEP chains, {len(result['hosts'])} distinct hosts.")
