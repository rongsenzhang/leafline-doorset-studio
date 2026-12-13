"""Replay both authored details and document which stage first found each opening."""

import argparse
from hashlib import sha256
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import benchmark


def digest(path):
    return sha256(path.read_bytes()).hexdigest()


def verify(args):
    holdout = json.loads((benchmark.SITE / "data/door-recall-v27.json").read_text())
    inputs = {"v26": args.base, "rescore": args.rescue, "geometry": args.geometry}
    if {name: digest(p) for name, p in inputs.items()} != holdout["modelSha256"]:
        raise ValueError("Expected the three frozen detector models")
    for name, expected in holdout["sourceSha256"].items():
        if digest(benchmark.HERE / name) != expected:
            raise ValueError(f"Detector source mismatch in {name}")

    with TemporaryDirectory() as directory:
        for version in ("v27", "v28"):
            folder = benchmark.SITE / "sample" / version
            args.svg = folder / "slider-detail.svg"
            args.output = Path(directory) / "replay.json"
            benchmark.infer(args)
            stored = folder / "slider-detail.observations.json"
            if stored.read_bytes() != args.output.read_bytes():
                raise ValueError(f"{version} drawing no longer reproduces its receipt")
            receipt = json.loads(stored.read_text())
            if version == "v27":
                earlier = receipt["detections"]
    if receipt["detections"][:len(earlier)] != earlier:
        raise ValueError("The exercise must preserve the first two detections")
    key = folder / "slider-detail.intent.json"
    intent = json.loads(key.read_text())
    if intent["source"] != receipt["source"]:
        raise ValueError("Opening key and detector receipt refer to different drawings")
    drawing, _, _ = benchmark.vector.parse(args.svg.read_bytes())
    if receipt["source"]["viewBox"] != [0, 0, 140, 80]:
        raise ValueError("This demonstration compares native 140-unit coordinates")
    raw_boxes = [c.box for c in benchmark.v26.iter_proposals(drawing.lines)]
    found = {}
    for item in intent["openings"]:
        box = item["box"]
        old = max((benchmark.vector.iou(box, b) for b in raw_boxes), default=0)
        overlaps = [
            (i, row, benchmark.vector.iou(box, row["box"]))
            for i, row in enumerate(receipt["detections"])
            if row["type"] == item["type"] and benchmark.vector.iou(box, row["box"]) >= .5
        ]
        if len(overlaps) > 1:
            raise ValueError("The authored key has ambiguous overlaps")
        match = overlaps[0] if overlaps else None
        found[item["id"]] = {
            "bestRawV26IoU": round(old, 6),
            "stage": match[1]["stage"] if match else None,
            "detectionIndex": match[0] if match else None,
            "matchedIoU": round(match[2], 6) if match else None,
        }
    expected = {"A": "original", "B": "rescored", "C": None, "D": "geometry"}
    if {mark: row["stage"] for mark, row in found.items()} != expected:
        raise ValueError("The drawing must show all three detection stages and one miss")
    if found["D"]["bestRawV26IoU"] >= .5 or len(receipt["detections"]) != 3:
        raise ValueError("D must require new geometry and be the only additional box")
    report = {
        "schema": "leafline.workshop-replay.v28",
        "scope": "Original illustration selected after model freeze. Excluded from model evaluation.",
        "receiptSha256": digest(stored),
        "intentSha256": digest(key),
        "drawingSha256": digest(args.svg),
        "modelSha256": holdout["modelSha256"],
        "sourceSha256": holdout["sourceSha256"],
        "openings": found,
    }
    benchmark.save(args.report, report)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("base", "rescue", "geometry", "report"):
        parser.add_argument("--" + name, type=Path, required=True)
    verify(parser.parse_args())
