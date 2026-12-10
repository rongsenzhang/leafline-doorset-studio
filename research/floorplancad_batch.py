"""Count supplied FloorPlanCAD door annotations in local ZIP and TAR archives."""
import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass, field
import hashlib
import json
from pathlib import Path, PurePosixPath
import sys
import tarfile
from xml.parsers import expat
import zipfile


NAMES = ("single", "double", "sliding", "folding", "revolving", "rolling")
FIRST_DOOR = {"source": 3, "cadtransformer": 1}
SVG = "http://www.w3.org/2000/svg}"
PRIMITIVES = {
    SVG + name for name in ("path", "circle", "ellipse", "line", "polyline", "polygon", "rect")
}
CHUNK = 128 * 1024


@dataclass
class Counts:
    svg_members: int = 0
    drawings: int = 0
    repeated_drawing_ids: int = 0
    identical_content_under_other_ids: int = 0
    doors_in_identical_content_under_other_ids: int = 0
    drawings_without_labels: int = 0
    labelled_drawings_without_counted_doors: int = 0
    labelled_primitives: int = 0
    ungrouped_door_primitives: int = 0
    conflicting_door_instances: int = 0
    door_instances: Counter = field(default_factory=Counter)
    door_primitives: Counter = field(default_factory=Counter)

    def merge(self, other):
        for key in vars(self):
            setattr(self, key, getattr(self, key) + getattr(other, key))

    def report(self):
        result = vars(self).copy()
        for key in ("door_instances", "door_primitives"):
            result[key] = {name: getattr(self, key)[name] for name in NAMES}
        result["total_door_instances"] = sum(self.door_instances.values())
        result["door_instances_counting_each_byte_digest_once"] = (
            result["total_door_instances"] - self.doors_in_identical_content_under_other_ids
        )
        return result


def natural_number(value):
    if value is not None and value.isascii() and value.isdecimal():
        return int(value)
    return None


def read_drawing(stream, first_door):
    """Read one XML document incrementally, retaining IDs but no drawing geometry."""
    classes = defaultdict(set)
    counts = Counts(drawings=1)
    parser = expat.ParserCreate(namespace_separator="}")
    root = None

    def start(tag, attrs):
        nonlocal root
        if root is None:
            root = tag
            if root != SVG + "svg":
                raise ValueError("expected an SVG root with the SVG namespace")
        if tag not in PRIMITIVES:
            return
        semantic = natural_number(attrs.get("semantic-id", attrs.get("semanticId")))
        if semantic is None:
            return
        counts.labelled_primitives += 1
        door_index = semantic - first_door
        is_door = 0 <= door_index < len(NAMES)
        if is_door:
            counts.door_primitives[NAMES[door_index]] += 1
        instance = natural_number(attrs.get("instance-id", attrs.get("instanceId")))
        if instance is not None:
            classes[instance].add(semantic)
        elif is_door:
            counts.ungrouped_door_primitives += 1

    def reject_doctype(*_args):
        raise ValueError("the annotation reader accepts plain SVG without a document type")

    parser.StartElementHandler = start
    parser.StartDoctypeDeclHandler = reject_doctype
    digest = hashlib.sha256()
    while True:
        data = stream.read(CHUNK)
        digest.update(data)
        parser.Parse(data, not data)
        if not data:
            break
    for labels in classes.values():
        relevant = [number for number in labels if first_door <= number < first_door + len(NAMES)]
        if relevant:
            if len(labels) == 1:
                counts.door_instances[NAMES[relevant[0] - first_door]] += 1
            else:
                counts.conflicting_door_instances += 1
    if not counts.labelled_primitives:
        counts.drawings_without_labels = 1
    elif not counts.door_instances:
        counts.labelled_drawings_without_counted_doors = 1
    return counts, digest.hexdigest()


def members(path, folders):
    def selected(name):
        part = PurePosixPath(name)
        folder = part.parent.name or "."
        return (
            part.suffix.lower() == ".svg" and folder in folders
            and "__MACOSX" not in part.parts and not part.name.startswith("._")
        )

    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as archive:
            for entry in archive.infolist():
                if not entry.is_dir() and selected(entry.filename):
                    with archive.open(entry) as stream:
                        yield entry.filename, stream
    else:
        with tarfile.open(path, "r|*", bufsize=CHUNK) as archive:
            for entry in archive:
                if entry.isfile() and selected(entry.name):
                    with archive.extractfile(entry) as stream:
                        yield entry.name, stream


def archive_digest(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for data in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(data)
    return digest.hexdigest()


def run(paths, encoding, folders, splits=None):
    if splits is None:
        splits = ["shared"] * len(paths)
    if len(splits) != len(paths) or any(not name.strip() for name in splits):
        raise ValueError("Provide one non-empty split name per archive, in the same order.")
    seen_ids = {}
    seen_content = set()
    archives = []
    total = Counts()
    for path, split in zip(paths, splits):
        counts = Counts()
        for name, stream in members(path, folders):
            try:
                drawing, digest = read_drawing(stream, FIRST_DOOR[encoding])
            except (ValueError, expat.ExpatError) as error:
                raise ValueError(f"{path.name} / {name}: {error}") from error
            counts.svg_members += 1
            drawing_id = (split, PurePosixPath(name).stem)
            if drawing_id in seen_ids:
                if seen_ids[drawing_id] != digest:
                    raise ValueError(
                        f"Drawing ID {drawing_id} has conflicting bytes in {path.name}. "
                        "Check the archive order and split namespaces."
                    )
                counts.repeated_drawing_ids += 1
                continue
            if digest in seen_content:
                counts.identical_content_under_other_ids += 1
                counts.doors_in_identical_content_under_other_ids += sum(drawing.door_instances.values())
            seen_content.add(digest)
            seen_ids[drawing_id] = digest
            counts.merge(drawing)
        if not counts.svg_members:
            raise ValueError(f"{path.name} contains no SVG files immediately inside {sorted(folders)}")
        archives.append({
            "name": path.name, "split": split, "bytes": path.stat().st_size,
            "sha256": archive_digest(path), **counts.report(),
        })
        total.merge(counts)
    return {"encoding": encoding, "svg_folders": sorted(folders), "archives": archives, "total": total.report()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--encoding", required=True, choices=FIRST_DOOR,
        help="source uses door IDs 3–8; cadtransformer uses 1–6",
    )
    parser.add_argument(
        "--svg-folder", action="append",
        help="admit SVGs in this folder; use . for the archive root (repeatable; defaults to . and svg_gt)",
    )
    parser.add_argument(
        "--splits", help="comma-separated split names in archive order; equal names share a drawing-ID namespace",
    )
    parser.add_argument("archives", nargs="+", type=Path)
    args = parser.parse_args()
    try:
        splits = [value.strip() for value in args.splits.split(",")] if args.splits is not None else None
        result = run(args.archives, args.encoding, set(args.svg_folder or [".", "svg_gt"]), splits)
    except (ValueError, OSError, EOFError, tarfile.TarError, zipfile.BadZipFile) as error:
        parser.exit(1, f"{error}\n")
    json.dump(result, sys.stdout, indent=2)
    print()


if __name__ == "__main__":
    main()
