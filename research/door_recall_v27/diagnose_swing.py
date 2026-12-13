"""Replay the frozen v2.7 swing branch. Only aggregated counts leave this process."""

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1] / "site"
sys.path.insert(0, str(HERE.parent / "door_recall_v26"))
import run as v26
from public_geometry import cad, vector

TYPES = ("single", "double")
MISSES = ("noTypedProposal", "belowScore", "suppressed", "lostAssignment")
FALSE_BOXES = ("alreadyUsed", "otherSwing", "otherDoor", "noDoorOverlap")
BLOCKERS = ("sharedArcSameType", "sharedArcOtherType", "overlapSameType", "overlapOtherType")


@lru_cache(maxsize=1)
def scorer(path):
    model = v26.validate_model(json.loads(path.read_text()))
    return v26.old_score_fn(model["old"])


def trace_selection(raw, score):
    """Follow the incumbent rank order and record the first blocker for each rejected box."""
    ranked = [(score(c), c) for c in raw]
    passed = [
        c for s, c in sorted(ranked, key=lambda pair: (-pair[0], pair[1].box, pair[1].kind))
        if s >= v26.OLD_CUTOFF
    ]
    kept = []
    blockers = {}
    for candidate in passed:
        used = next((k for k in kept if set(k.arcs).intersection(candidate.arcs)), None)
        overlap = used or next((k for k in kept if vector.iou(k.box, candidate.box) > .55), None)
        if overlap is None:
            kept.append(candidate)
        else:
            rule = "sharedArc" if used else "overlap"
            blockers[candidate] = rule + ("SameType" if overlap.kind == candidate.kind else "OtherType")
    original = cad.select(cad.Row("", "", b"", [], False, raw), score, v26.OLD_CUTOFF)
    if kept != original:
        raise ValueError("Suppression trace diverges from the frozen selector")
    return passed, kept, blockers


def overlaps(target, candidates):
    return [c for c in candidates if c.kind == target.kind and vector.iou(target.bounds, c.box) >= .5]


def partition(targets, raw, score):
    passed, kept, blockers = trace_selection(raw, score)
    found, totals = v26.match_slim(targets, kept)
    counts = [Counter(), Counter()]
    for i, target in enumerate(targets):
        if target.kind > 1:
            continue
        row = counts[target.kind]
        if i in found:
            row["matched"] += 1
        elif not overlaps(target, raw):
            row["noTypedProposal"] += 1
            if any(c.kind != target.kind and vector.iou(c.box, target.bounds) >= .5 for c in raw):
                row["otherTypeRawOnly"] += 1
        elif not (eligible := overlaps(target, passed)):
            row["belowScore"] += 1
        elif not overlaps(target, kept):
            row["suppressed"] += 1
            # Where several qualify, explain the highest-ranked candidate for this label once.
            row[blockers[eligible[0]]] += 1
        else:
            row["lostAssignment"] += 1

    # Reproduce greedy matching to partition unmatched predictions separately from missed labels.
    remaining = set(range(len(targets)))
    for prediction in kept:
        overlap, neg = max(
            ((vector.iou(prediction.box, targets[j].bounds), -j)
             for j in remaining if targets[j].kind == prediction.kind),
            default=(0, 0),
        )
        if overlap >= .5:
            remaining.remove(-neg)
            continue
        kinds = {t.kind for t in targets if vector.iou(t.bounds, prediction.box) >= .5}
        if prediction.kind in kinds:
            reason = "alreadyUsed"
        elif 1 - prediction.kind in kinds:
            reason = "otherSwing"
        elif kinds:
            reason = "otherDoor"
        else:
            reason = "noDoorOverlap"
        counts[prediction.kind][reason] += 1
    if found != set(range(len(targets))) - remaining:
        raise ValueError("One-to-one assignment diverges from the frozen matcher")
    for k, row in enumerate(counts):
        check = [row["matched"], sum(row[x] for x in FALSE_BOXES), sum(row[x] for x in MISSES)]
        if check != totals[k].tolist() or sum(row[x] for x in BLOCKERS) != row["suppressed"]:
            raise ValueError("Outcome partition does not balance")
    return counts


def diagnose(job):
    archive, name, model = job
    drawing, targets, _ = vector.parse(v26.opened(archive).read(name))
    raw = vector.propose(drawing.lines, drawing.arcs)
    return partition(targets, raw, scorer(model))


def summary(row):
    matched = row["matched"]
    fn = sum(row[key] for key in MISSES)
    labels = matched + fn
    proposed = labels - row["noTypedProposal"]
    passed = proposed - row["belowScore"]
    return {
        "tp": matched, "fp": sum(row[key] for key in FALSE_BOXES), "fn": fn,
        "coverage": {
            "labels": labels, "typedProposal": proposed, "scorePass": passed,
            "afterSuppression": passed - row["suppressed"], "matched": matched,
        },
        "misses": {key: row[key] for key in MISSES},
        "otherTypeRawOnlyWithinNoTypedProposal": row["otherTypeRawOnly"],
        "topCandidateBlockerWithinSuppressed": {key: row[key] for key in BLOCKERS},
        "falseBoxes": {key: row[key] for key in FALSE_BOXES},
    }


def run(args):
    frozen = SITE / "data/door-recall-v27.json"
    report = json.loads(frozen.read_text())
    v26.verify_archive(args.test, "test")
    if cad.filehash(args.base) != report["modelSha256"]["v26"]:
        raise ValueError("Expected the frozen v2.6 swing model")
    names = v26.split_index(args.index)["test"]
    totals = [Counter(), Counter()]
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        jobs = ((str(args.test), name, args.base) for name in names)
        for results in pool.map(diagnose, jobs, chunksize=4):
            for accumulator, counts in zip(totals, results):
                accumulator.update(counts)
    classes = {kind: summary(row) for kind, row in zip(TYPES, totals)}
    for kind, counts in classes.items():
        for stage in report["stages"].values():
            expected = stage["perClass"][kind]
            if any(counts[k] != expected[k] for k in ("tp", "fp", "fn")):
                raise ValueError("Replay disagrees with the published per-class totals")
    sources = {
        "diagnose_swing.py": Path(__file__), "run.py": v26.__file__,
        "vector.py": vector.__file__, "cad.py": cad.__file__,
    }
    payload = {
        "schema": "leafline.swing-error-partition.v28",
        "testCrops": len(names), "testArchiveSha256": cad.filehash(args.test),
        "holdoutSha256": cad.filehash(frozen), "splitSha256": v26.SPLIT_SHA,
        "baseModelSha256": cad.filehash(args.base),
        "codeSha256": {k: cad.filehash(path) for k, path in sources.items()},
        "protocol": {
            "match": "One-to-one within class at IoU >= 0.50, highest overlap first per prediction.",
            "minimumScore": v26.OLD_CUTOFF,
            "suppression": "In rank order, reject a shared arc first, then overlap above 0.55 IoU. Report the blocker of the highest-ranked qualifying box for each suppressed label.",
            "otherTypeRawOnly": "Subset of labels with no qualifying same-type proposal. An opposite swing proposal reached 0.50 IoU.",
            "falseBoxes": "For an unmatched prediction, look for IoU >= 0.50 in order: already used same type, opposite swing type, other door type, none.",
        },
        "perClass": classes,
        "combined": summary(totals[0] + totals[1]),
    }
    args.output.write_text(json.dumps(payload, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ("test", "index", "base", "output"):
        parser.add_argument("--" + field, type=Path, required=True)
    parser.add_argument("--workers", type=int, default=4)
    run(parser.parse_args())
