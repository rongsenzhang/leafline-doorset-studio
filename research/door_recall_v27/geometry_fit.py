"""Learn private geometric templates from annotated sliding symbols on the frozen fitting split."""

import argparse
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import sys
from xml.etree import ElementTree as ET

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "door_recall_v26"))
import run as v26
from geometry import normalise_shape
from public_geometry import vector


def annotated_lines(blob):
    root = ET.fromstring(blob)
    scale = 140 / max(map(float, root.attrib["viewBox"].split()[2:]))
    by_instance = defaultdict(list)
    for node in root.iter():
        a = node.attrib
        if a.get("semanticId") != "3" or int(a.get("instanceId", -1)) < 0:
            continue
        drawing = a.get("d", "")
        if "L" not in drawing:
            continue
        v = [float(s) * scale for s in vector.NUM.findall(drawing)]
        if len(v) == 4:
            by_instance[a["instanceId"]].append(v)
    return list(by_instance.values())


def fit_row(args):
    archive, name = args
    blob = v26.opened(archive).read(name)
    groups = annotated_lines(blob)
    if not groups:
        return []
    geometry, _, _ = vector.parse(blob)
    boxes = [
        vector.limits(
            [point for x1, y1, x2, y2 in lines for point in [(x1, y1), (x2, y2)]]
        )
        for lines in groups
    ]
    remaining = set(range(len(boxes)))
    for cand in v26.iter_proposals(geometry.lines):
        remaining = {i for i in remaining if vector.iou(boxes[i], cand.box) < 0.5}
        if not remaining:
            break
    return [
        (shape, i in remaining)
        for i, lines in enumerate(groups)
        if (shape := normalise_shape(lines))
    ]


def build(archive, names, workers):
    groups = defaultdict(list)
    support = missed = 0
    with ProcessPoolExecutor(workers) as pool:
        for row in pool.map(fit_row, [(archive, n) for n in names], chunksize=4):
            for (key, coordinates, length), lost in row:
                groups[key].append((coordinates, length, lost))
                support += 1
                missed += lost
    templates = []
    for key, group in sorted(groups.items()):
        absent = sum(item[2] for item in group)
        # Include all fit shapes absent from the old proposal set and recurrent source shapes.
        if not absent and len(group) < 3:
            continue
        shapes, lengths, _ = zip(*group)
        templates.append(
            {
                "shape": np.median(shapes, axis=0).tolist(),
                "shortest": min(lengths),
                "longest": max(lengths),
                "observations": len(group),
                "absent": absent,
            }
        )
    return {
        "schema": "leafline.private-slide-templates.v27",
        "splitSha256": v26.SPLIT_SHA,
        "templates": templates,
        "cutoff": 0.9,
        "fit": {
            "cases": support,
            "oldProposalMissing": missed,
            "groups": len(groups),
            "retained": len(templates),
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    a = sub.add_parser("fit")
    for k in ("train", "index", "output"):
        a.add_argument(k, type=Path)
    a.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    v26.verify_archive(args.train, "train")
    idx = v26.split_index(args.index)
    result = build(str(args.train), idx["fit"], args.workers)
    v26.dump(result, args.output)
    print(result["fit"])
