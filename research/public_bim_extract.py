"""Extract door occurrences from an IFC and selected-component matches in an optional BCF 2.0 ZIP."""
import argparse
from collections import defaultdict
from hashlib import sha256
import json
import math
from pathlib import Path
import re
from urllib.parse import quote
from urllib.request import urlopen
from xml.etree import ElementTree as ET
from zipfile import ZipFile

COMMIT = "e6971d897b60f04ea28b4e3f2acf80d05f269197"
REPO = "https://github.com/openBIMstandards/Archive-DataSetSchependomlaan"
BASE = f"https://raw.githubusercontent.com/openBIMstandards/Archive-DataSetSchependomlaan/{COMMIT}/"
INPUTS = {
    "model": ("Design model IFC/IFC Schependomlaan.ifc", "2c3565ca1904f2aa61adab92024cf3755b2c5b21a498144d3094d7cb58cebec7"),
    "review": ("Design model IFC/ROOT-Compleet interne modelkwaliteit.bcfzip", "53e7387665ea929adbad063d3ad1d55871d7491017af3c467a022b761dba65d4"),
}
GUID = re.compile(r"[0-3][0-9A-Za-z_$]{21}")
ATTRIBUTES = ("FireRating", "AcousticRating", "IsExternal", "SmokeStop")


def source(path, kind):
    size = path.stat().st_size
    if size > 128 * 1024**2:
        raise ValueError("Use source files under 128 MiB")
    digest = sha256(path.read_bytes()).hexdigest()
    result = {"name": path.name, "kind": kind, "sha256": digest, "bytes": size}
    archived_name, archived_hash = INPUTS[kind]
    if digest == archived_hash:
        result.update(name=Path(archived_name).name, url=REPO + "/blob/" + COMMIT + "/" + quote(archived_name),
                      commit=COMMIT, licenseUrl="https://creativecommons.org/licenses/by/4.0/",
                      attribution="© original owners. ROOT bv design model; project dataset collected by Stijn van Schaijk.")
    return result


def bcf_topics(path, guids):
    matches = defaultdict(list)
    topics = 0
    with ZipFile(path) as archive:
        if len(archive.infolist()) > 12000:
            raise ValueError("Too many BCF members")
        entries = set(archive.namelist())
        total = 0
        def xml(name):
            nonlocal total
            member = archive.getinfo(name)
            total += member.file_size
            if member.file_size > 8 * 1024**2 or total > 64 * 1024**2:
                raise ValueError("BCF XML exceeds the review limit")
            return ET.fromstring(archive.read(member))
        for name in sorted(n for n in entries if n.endswith("/markup.bcf")):
            markup = xml(name)
            topic = markup.find("Topic")
            if topic is None:
                raise ValueError("Topic is missing from BCF markup")
            topics += 1
            for view in markup.findall("Viewpoints/Viewpoint"):
                basename = (view.text or "").strip()
                if not basename.endswith(".bcfv") or "/" in basename or "\\" in basename:
                    raise ValueError("Invalid BCF viewpoint filename")
                member = name.rsplit("/", 1)[0] + "/" + basename
                selected = {c.get("IfcGuid") for c in xml(member).iter("Component")
                            if c.get("Selected", "").lower() == "true"}
                for guid in selected & guids:
                    matches[guid].append({"id": topic.get("Guid"), "title": topic.findtext("Title"),
                                          "status": topic.get("TopicStatus"), "member": member})
    return topics, matches


def properties(door, style):
    # Preserve the source property, defining property set, and occurrence/type precedence.
    from ifcopenshell.util.element import get_psets
    result = {}
    for obj, origin in [(style, "type"), (door, "occurrence")]:
        if obj is None:
            continue
        pset = get_psets(obj, psets_only=True, should_inherit=False).get("Pset_DoorCommon", {})
        for name in ATTRIBUTES:
            if name in pset:
                result[name] = {"value": pset[name], "psetStep": pset["id"], "origin": origin}
    return result


def extract(model_path, review_path=None):
    import ifcopenshell
    from ifcopenshell.util.element import get_container, get_type
    from ifcopenshell.util.unit import calculate_unit_scale, get_full_unit_name, get_project_unit

    model_path = Path(model_path)
    original = source(model_path, "model")
    model = ifcopenshell.open(str(model_path))
    projects = model.by_type("IfcProject")
    if len(projects) != 1 or not projects[0].Name:
        raise ValueError("Choose a single named IFC project")
    project = projects[0]
    doors = sorted(model.by_type("IfcDoor"), key=lambda door: door.id())
    guids = {d.GlobalId for d in doors}
    if not doors or len(doors) > 5000 or len(guids) != len(doors) or any(not GUID.fullmatch(g or "") for g in guids):
        raise ValueError("Choose 1–5,000 uniquely identified IfcDoor occurrences")
    unit = get_project_unit(model, "LENGTHUNIT")
    scale = calculate_unit_scale(model) if unit else None
    if scale is not None and (not math.isfinite(scale) or scale <= 0):
        raise ValueError("Unknown project length conversion")
    spaces = defaultdict(list)
    for rel in model.by_type("IfcRelSpaceBoundary"):
        element = rel.RelatedBuildingElement
        if element and element.is_a("IfcDoor") and rel.RelatingSpace.is_a("IfcSpace"):
            space = rel.RelatingSpace
            spaces[element.GlobalId].append({"relationStep": rel.id(), "step": space.id(),
                                            "globalId": space.GlobalId, "name": space.Name, "longName": space.LongName})
    review, topics, matches = None, 0, {}
    if review_path:
        review = source(Path(review_path), "review")
        topics, matches = bcf_topics(review_path, guids)
    rows = []
    for door in doors:
        storey = get_container(door, ifc_class="IfcBuildingStorey")
        style = get_type(door)
        rows.append({"step": door.id(), "globalId": door.GlobalId, "name": door.Name, "tag": door.Tag,
                     "storey": storey.Name if storey else None, "storeyId": storey.GlobalId if storey else None,
                     "typeName": style.Name if style else None, "typeStep": style.id() if style else None,
                     "overallWidth": door.OverallWidth, "overallHeight": door.OverallHeight,
                     "properties": properties(door, style), "spaceBoundaries": spaces.get(door.GlobalId, []),
                     "coordination": matches.get(door.GlobalId, [])})
    return {"schema": "leafline.ifc-occurrences.v1", "ifcSchema": model.schema, "project": project.Name,
            "projectId": project.GlobalId, "lengthUnit": get_full_unit_name(unit) if unit else None,
            "millimetresPerUnit": scale * 1000 if unit else None, "model": original,
            "review": review, "reviewTopicCount": topics, "doors": rows}


def pinned_files(directory):
    directory.mkdir(parents=True, exist_ok=True)
    result = []
    for name, digest in INPUTS.values():
        path = directory / Path(name).name
        if not path.exists():
            with urlopen(BASE + quote(name), timeout=90) as response:
                content = response.read(128 * 1024**2 + 1)
            if sha256(content).hexdigest() != digest:
                raise ValueError("Downloaded source differs from its pinned SHA-256")
            path.write_bytes(content)
        if sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Local file differs from the pinned source: {path}")
        result.append(path)
    return result


def main():
    args = argparse.ArgumentParser(description=__doc__)
    choose = args.add_mutually_exclusive_group(required=True)
    choose.add_argument("--ifc", type=Path)
    choose.add_argument("--download-schependomlaan", type=Path, metavar="CACHE_DIR")
    args.add_argument("--bcf", type=Path, help="optional project BCF 2.0 review")
    args.add_argument("--output", type=Path, required=True)
    opts = args.parse_args()
    if opts.download_schependomlaan and opts.bcf:
        args.error("The pinned dataset already includes its review")
    paths = pinned_files(opts.download_schependomlaan) if opts.download_schependomlaan else (opts.ifc, opts.bcf)
    result = extract(*paths)
    opts.output.write_text(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(result['doors'])} IFC occurrences; {sum(bool(d['coordination']) for d in result['doors'])} with selected BCF references.")


if __name__ == "__main__":
    main()
