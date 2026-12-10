"""Fit and evaluate a geometry-only door candidate scorer on disjoint FloorPlanCAD filename groups."""

import argparse
from collections import Counter, defaultdict, namedtuple
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
import hashlib
import json
import math
from pathlib import Path, PurePosixPath
import random
import sys
from zipfile import ZipFile

if __package__:
    from .vector import NAMES, iou, parse, propose
else:
    from vector import NAMES, iou, parse, propose

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from floorplancad_batch import FIRST_DOOR, read_drawing

ARCHIVES = {
    "train": "d940e6838d4e1678b8ace431b5877ab117d6cb3a2ccbe9002448b66106be23a6",
    "test": "852913e44689de75c277d90cf28684a68aa967cceb30ebe566fe12bdcc18310f",
}
PRIOR_INSPECTIONS = {"0000", "0001"}
BIN_COUNTS = (16, 11, 11, 5, 5, 5)
THRESHOLDS = (-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5)
Row = namedtuple("Row", "name prefix digest targets labelled candidates")
SOURCE = "https://github.com/VITA-Group/CADTransformer"
LICENSE = "https://floorplancad.github.io/#license"


def filehash(path):
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def prefix(name):
    return PurePosixPath(name).stem.split("-")[0]


def validation(group):
    return (
        int.from_bytes(
            hashlib.sha256(("leafline-cad-dev-v1/" + group).encode()).digest()[:8],
            "big",
        )
        % 5
        == 0
    )


@lru_cache(maxsize=2)
def archive(path):
    return ZipFile(path)


def read_one(args):
    path, name = args
    geometry, targets, labelled = parse(archive(path).read(name))
    return Row(
        name,
        prefix(name),
        geometry.fingerprint,
        targets,
        labelled,
        propose(geometry.lines, geometry.arcs),
    )


def audit_targets(path, rows):
    """Recount every scored crop with the independent Expat label reader, which never reads coordinates."""
    support = Counter()
    empty = 0
    with ZipFile(path) as source:
        for row in rows:
            with source.open(row.name) as raw:
                result, _ = read_drawing(raw, FIRST_DOOR["cadtransformer"])
            expected = Counter(NAMES[t.kind] for t in row.targets)
            if result.door_instances != expected or result.drawings_without_labels:
                raise ValueError(
                    "Independent label count disagreed on an evaluation crop"
                )
            support.update(result.door_instances)
            empty += result.labelled_drawings_without_counted_doors
    return {
        "method": "Independent Expat annotation-only recount on every scored test crop",
        "verifiedCrops": len(rows),
        "verifiedNegativeCrops": empty,
        "classSupport": {name: support[name] for name in NAMES},
    }


def prepare(rows, blocked):
    groups = defaultdict(list)
    excluded = Counter()
    ready = []
    for row in rows:
        groups[row.digest].append(row)
    for digest, group in groups.items():
        if digest in blocked:
            excluded["geometrySeenInDevelopment"] += len(group)
            continue
        signatures = {
            tuple(sorted((t.kind, t.bounds) for t in r.targets)) + (r.labelled,)
            for r in group
        }
        if len(signatures) > 1:
            excluded["conflictingCopies"] += len(group)
            continue
        excluded["exactGeometryCopies"] += len(group) - 1
        row = group[0]
        if not row.labelled:
            excluded["noSuppliedLabels"] += 1
            continue
        ready.append(row)
    return ready, sorted(excluded.items()), set(groups)


def train(rows):
    counts = Counter()
    tables = defaultdict(Counter)
    for row in rows:
        for c in row.candidates:
            positive = any(
                t.kind == c.kind and iou(c.box, t.bounds) >= 0.5 for t in row.targets
            )
            counts[c.kind, positive] += 1
            for j, v in enumerate(c.features):
                tables[c.kind, positive, j][v] += 1

    def score(c):
        result = []
        for positive in (False, True):
            n = counts[c.kind, positive]
            result.append(
                math.log(n + 1)
                + sum(
                    math.log((tables[c.kind, positive, j][v] + 1) / (n + BIN_COUNTS[j]))
                    for j, v in enumerate(c.features)
                )
            )
        return result[1] - result[0]

    distribution = {
        NAMES[k]: {"positive": counts[k, True], "negative": counts[k, False]}
        for k in (0, 1)
    }
    return score, distribution


def select(row, scorer=None, threshold=0):
    if scorer is None:
        # Simple baseline: nominate each approximately right-angle arc at door scale as a single door.
        ranked = [
            (0.0, c)
            for c in row.candidates
            if c.kind == 0 and 2 <= c.features[0] <= 14 and c.features[1] <= 3
        ]
    else:
        ranked = [(scorer(c), c) for c in row.candidates]
        ranked = [(s, c) for s, c in ranked if s >= threshold]
    ranked.sort(key=lambda sc: (-sc[0], sc[1].box, sc[1].kind))
    kept = []
    used = set()
    for score, c in ranked:
        if used.intersection(c.arcs):
            continue
        if any(iou(c.box, k.box) > 0.55 for k in kept):
            continue
        kept.append(c)
        used.update(c.arcs)
    return kept


def score_one(targets, detected, typed):
    unused = set(range(len(targets)))
    counts = [[0, 0, 0] for _ in NAMES]
    for c in detected:
        available = (i for i in unused if not typed or c.kind == targets[i].kind)
        best = max(
            ((iou(c.box, targets[i].bounds), -i) for i in available), default=(0, 0)
        )
        if best[0] >= 0.5:
            idx = -best[1]
            unused.remove(idx)
            counts[targets[idx].kind][0] += 1
        else:
            counts[c.kind][1] += 1
    for i in unused:
        counts[targets[i].kind][2] += 1
    return counts


def metrics(tp, fp, fn):
    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "precision": round(tp / (tp + fp), 5) if tp + fp else None,
        "recall": round(tp / (tp + fn), 5) if tp + fn else None,
        "f1": round(2 * tp / (2 * tp + fp + fn), 5) if 2 * tp + fp + fn else None,
    }


def evaluate(rows, scorer, threshold=0, typed=True, uncertainty=False):
    counts = [[0, 0, 0] for _ in NAMES]
    groups = defaultdict(lambda: [0, 0, 0])
    neg = [0, 0, 0]
    for row in rows:
        pred = select(row, scorer, threshold)
        score = score_one(row.targets, pred, typed)
        if not row.targets:
            neg[0] += 1
            neg[1] += bool(pred)
            neg[2] += len(pred)
        for k, total in enumerate(score):
            for j, value in enumerate(total):
                counts[k][j] += value
                groups[row.prefix][j] += value
    micro = metrics(*map(sum, zip(*counts)))
    result = {
        "micro": micro,
        "negativeCrops": {
            "crops": neg[0],
            "withFalseAlarm": neg[1],
            "falseAlarmCandidates": neg[2],
        },
        "perClass": {n: metrics(*v) for n, v in zip(NAMES, counts)},
    }
    if uncertainty:
        rng = random.Random(2501)
        by_group = [tuple(groups[k]) for k in sorted(groups)]
        scores = []
        for _ in range(500):
            chosen = rng.choices(by_group, k=len(by_group))
            scores.append(metrics(*map(sum, zip(*chosen)))["f1"])
        scores.sort()
        result["groupBootstrapF1Interval95"] = [scores[12], scores[487]]
    return result


def run(train_path, test_path, workers, member_index=None):
    path_map = {"train": train_path, "test": test_path}
    files = {}
    raw_sizes = {}
    for split, path in path_map.items():
        if filehash(path) != ARCHIVES[split]:
            raise ValueError(
                "Input SHA-256 does not match author-distributed " + split + ".zip"
            )
        with ZipFile(path) as z:
            files[split] = sorted(
                n
                for n in z.namelist()
                if PurePosixPath(n).parent.name == "svg_gt" and n.endswith(".svg")
            )
            raw_sizes[split] = len(files[split])
    all_test_groups = {prefix(n) for n in files["test"]}
    dev = [n for n in files["train"] if prefix(n) not in all_test_groups]
    splits = {
        "fit": [n for n in dev if not validation(prefix(n))],
        "calibration": [n for n in dev if validation(prefix(n))],
        "test": [n for n in files["test"] if prefix(n) not in PRIOR_INSPECTIONS],
    }
    info = {}
    blocked = set()
    training = None
    calibration = None
    with ProcessPoolExecutor(max_workers=workers) as pool:
        for split, names in splits.items():
            path = test_path if split == "test" else train_path
            # Complete fitting and threshold selection before scoring any held-out test annotation.
            data, excluded, digests = prepare(
                pool.map(read_one, ((str(path), n) for n in names), chunksize=6),
                blocked,
            )
            if member_index is not None:
                member_index[split] = [row.name for row in data]
            info[split] = {
                "inputCrops": len(names),
                "scoredCrops": len(data),
                "prefixGroups": len({r.prefix for r in data}),
                "excluded": dict(excluded),
                "annotatedDoors": sum(len(r.targets) for r in data),
            }
            blocked.update(digests)
            if split == "fit":
                training, distribution = train(data)
            elif split == "calibration":
                selection = [
                    (evaluate(data, training, t)["micro"]["f1"] or 0, t)
                    for t in THRESHOLDS
                ]
                best_score, cutoff = max(selection)
                calibration = {
                    "threshold": cutoff,
                    "typedF1": best_score,
                    "thresholdGrid": list(THRESHOLDS),
                }
            else:
                audit = audit_targets(path, data)
                base = evaluate(data, None, uncertainty=True)
                fitted = evaluate(data, training, cutoff, uncertainty=True)
                location = evaluate(data, training, cutoff, typed=False)
    return {
        "schemaVersion": 1,
        "dataset": "FloorPlanCAD · CADTransformer author-provided vectors",
        "source": SOURCE,
        "sourceTerms": LICENSE,
        "task": "Instance detection of door candidates at box IoU ≥ 0.50, geometry only",
        "split": {
            "archiveDrawingCounts": raw_sizes,
            "priorSpotCheckPrefixesExcluded": sorted(PRIOR_INSPECTIONS),
            "developmentCropsDisjointFromTestPrefixes": len(dev),
            "overlappingFitTestPrefixes": 0,
            **info,
        },
        "trainedOn": {
            "name": "Supervised CAD candidate scorer",
            "method": "Laplace-smoothed per-class histogram likelihood ratios for arc size, angle, leaf alignment, support and paired-arc geometry",
            "features": "Only numerical geometry reaches the predictor. Layer, colour, stroke, semantic/instance IDs and filename are unavailable to inference.",
            "candidateLabelsInFit": distribution,
            "calibration": calibration,
        },
        "groundTruthAudit": audit,
        "baselineType": "Door-scale quarter arc → single door, with overlap suppression",
        "baseline": base,
        "fitted": fitted,
        "localization": {
            "definition": "The same fitted boxes, ignoring class during matching.",
            "micro": location["micro"],
        },
        "limits": "Only single and double candidates can be emitted. Sliding, folding, revolving and rolling annotations remain in the recall denominator. Filename prefixes are proxies, not verified building IDs. Wall and fire compartment recognition, UK enquiry performance and certification were not evaluated.",
        "archiveSha256": ARCHIVES,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("train", type=Path)
    p.add_argument("test", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--workers", type=int, default=4)
    p.add_argument(
        "--local-split-index",
        type=Path,
        help="Also write a local JSON index of scored ZIP member names for replication.",
    )
    args = p.parse_args()
    member_index = {} if args.local_split_index else None
    result = run(args.train, args.test, args.workers, member_index)
    if args.local_split_index:
        args.local_split_index.write_text(
            json.dumps(member_index, indent=2) + "\n", encoding="utf-8"
        )
    args.output.write_text(
        json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(
        json.dumps(
            {
                "split": result["split"],
                "baseline": result["baseline"]["micro"],
                "fitted": result["fitted"]["micro"],
            }
        )
    )
