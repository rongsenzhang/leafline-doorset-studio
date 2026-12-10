"""Second-stage rescoring of existing v2.6 sliding candidates. Fit/calibration entry point only."""

import argparse
from collections import Counter, defaultdict
from copy import copy
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
import hashlib
from itertools import islice
import json
import math
from pathlib import Path
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "door_recall_v26"))
sys.path.insert(0, str(HERE.parent))
from door_recall_v26 import run as v26  # noqa: E402
from slider import iter_proposals  # noqa: E402

GATE = 0.12
GRID = (
    0.05,
    0.10,
    0.15,
    0.20,
    0.25,
    0.30,
    0.35,
    0.40,
    0.45,
    0.50,
    0.55,
    0.60,
    0.65,
    0.70,
    0.75,
    0.80,
    0.85,
    0.90,
    0.95,
)
OLD_GRID = (
    0.12,
    0.15,
    0.20,
    0.25,
    0.30,
    0.35,
    0.40,
    0.45,
    0.50,
    0.55,
    0.60,
    0.65,
    0.70,
    0.75,
    0.80,
    0.85,
)
RULE = "Maximise additional correct slides among cutoffs with at least three added matches, incremental precision ≥ 0.70 and at most one additional false proposal on door-negative calibration crops. Ties prefer fewer false proposals, then the higher cutoff. Disable the branch if no cutoff qualifies."
SCHEMA = "leafline.private-existing-rescue.v27"
OLD_SHA = "fb812bf61a998beb3027a95aeddc606698a9a61598cb980f8597cb23ea6b5ec2"


class LocalLines:
    """Small midpoint index of raw line coordinates. No labels, file IDs or drawing styles."""

    def __init__(self, lines):
        self.cells = defaultdict(list)
        seen = set()
        for p, q in lines:
            key = tuple(
                sorted((tuple(round(x, 3) for x in p), tuple(round(x, 3) for x in q)))
            )
            if key in seen:
                continue
            seen.add(key)
            dx = q[0] - p[0]
            dy = q[1] - p[1]
            length = math.hypot(dx, dy)
            if length < 0.012:
                continue
            x, y = (p[0] + q[0]) * 0.5, (p[1] + q[1]) * 0.5
            angle = round(math.degrees(math.atan2(dy, dx))) % 180
            self.cells[math.floor(x / 5), math.floor(y / 5)].append(
                (x, y, dx, dy, length, angle)
            )

    def region(self, box, margin):
        a, b, c, d = box
        for i in range(math.floor((a - margin) / 5), math.floor((c + margin) / 5) + 1):
            for j in range(
                math.floor((b - margin) / 5), math.floor((d + margin) / 5) + 1
            ):
                for s in self.cells.get((i, j), ()):
                    if (
                        a - margin <= s[0] <= c + margin
                        and b - margin <= s[1] <= d + margin
                    ):
                        yield s


def neighbourhood(box, span, depth_ratio, drawing):
    """Measure the 32 geometry-only features for one box on this drawing."""
    a, b, c, d = box
    depth = max(0.025, depth_ratio * span)
    cx, cy = (a + c) / 2, (b + d) / 2
    near = list(drawing.region(box, max(depth * 0.65, 0.045 * span)))
    directions = Counter()
    for x, y, dx, dy, length, orient in near:
        if (
            0.17 * span <= length <= 1.4 * span
            and a - 0.015 * span <= x <= c + 0.015 * span
            and b - 0.015 * span <= y <= d + 0.015 * span
        ):
            directions[orient] += min(1, length / span)
    angle = (
        max(directions, key=lambda k: (directions[k], -k))
        if directions
        else (0 if c - a >= d - b else 90)
    )
    u = math.cos(math.radians(angle))
    v = math.sin(math.radians(angle))
    parallel = [0] * 7
    perpendicular = [0] * 4
    angled = [0] * 4
    outer = [0] * 4
    endzones = [0] * 4
    spans = []
    levels = []
    endpoint_counts = Counter()
    left = right = middle = 0
    for x, y, dx, dy, length, orient in near:
        offx = x - cx
        offy = y - cy
        along = (offx * u + offy * v) / span
        side = -offx * v + offy * u
        if abs(along) > 0.57 or abs(side) > depth * 0.6 + span * 0.045:
            continue
        theta = abs(orient - angle)
        theta = min(theta, 180 - theta)
        kind = 0 if theta <= 2 else 1 if theta >= 86 else 2 if theta <= 28 else 3
        if abs(along) > 0.53 or abs(side) > depth * 0.56 + 0.008 * span:
            outer[kind] += 1
            continue
        ratio = length / span
        endpoint_counts.update(
            (
                tuple(round(n, 2) for n in (x - dx / 2, y - dy / 2)),
                tuple(round(n, 2) for n in (x + dx / 2, y + dy / 2)),
            )
        )
        if kind == 0:
            category = sum(ratio > t for t in (0.12, 0.31, 0.43, 0.62, 0.85, 1.08))
            parallel[category] += 1
            levels.append(side / depth)
            if ratio >= 0.16:
                spans.append(ratio)
                if along < -0.12:
                    left += 1
                elif along > 0.12:
                    right += 1
                else:
                    middle += 1
            for end in (along - ratio * 0.5, along + ratio * 0.5):
                endzones[min(3, int(abs(end) * 6))] += 1
        elif kind == 1:
            perpendicular[min(3, int(abs(along) * 7))] += 1
        else:
            angled[(0 if kind == 2 else 2) + int(abs(along) > 0.25)] += 1
    counts = list(endpoint_counts.values())
    local = (
        len(near),
        *parallel,
        *perpendicular,
        *angled,
        *outer,
        *endzones,
        min(left, right),
        max(left, right),
        middle,
        sum(x == 1 for x in counts),
        sum(x == 2 for x in counts),
        sum(x >= 3 for x in counts),
        len(set(round(x, 1) for x in levels)),
        len(set(round(x, 2) for x in spans)),
    )
    return tuple(min(64, x) for x in local)


def describe(candidate, drawing):
    old = candidate.features
    return (*old, *neighbourhood(candidate.box, old[1], old[2], drawing))


def old_assets(path):
    if hashlib.sha256(Path(path).read_bytes()).hexdigest() != OLD_SHA:
        raise ValueError("Expected the frozen v2.6 CPU model")
    model = v26.validate_model(json.loads(Path(path).read_text()))
    return v26.native_trees(model["trees"]), v26.VoteBound(model["trees"], GATE)


class UnionBound:
    """The old 0.90 branch OR the rescue branch must remain feasible. Extra unknown features stay unconstrained."""

    def __init__(self, old, rescue_model):
        self.gate = old
        self.base = copy(old)
        self.base.threshold = 0.90
        mapped = [{**t, "probability": t["vote"]} for t in rescue_model["trees"]]
        self.rescue = v26.VoteBound(mapped, rescue_model["threshold"])
        self.shift = self.rescue.all_leaves.bit_length()
        self.low = (1 << self.shift) - 1
        self.all_leaves = (self.base.all_leaves << self.shift) | self.rescue.all_leaves

    def mask(self, j, x):
        return (self.base.mask(j, x) << self.shift) | self.rescue.mask(j, x)

    @lru_cache(maxsize=4096)
    def possible(self, mask):
        original = mask >> self.shift
        return self.base.possible(original) or (
            self.gate.possible(original) and self.rescue.possible(mask & self.low)
        )


def load_models(v26_path, rescue_path):
    model = json.loads(Path(rescue_path).read_text())
    if (
        model.get("schema") != SCHEMA
        or model["gate"] != GATE
        or model["v26ModelSha256"] != OLD_SHA
    ):
        raise ValueError("Unexpected existing-candidate rescue model")
    old, bound = old_assets(v26_path)
    active = UnionBound(bound, model) if model["threshold"] is not None else bound
    return (
        old,
        active,
        compile_new(model["trees"], model["featureCount"]),
        model["threshold"],
    )


def compile_new(data, nfeatures):
    from sklearn.tree import _tree

    trees = []
    for t in data:
        n = len(t["feature"])
        tree = _tree.Tree(nfeatures, np.array([2], dtype=np.intp), 1)
        nodes = np.zeros(n, dtype=_tree.NODE_DTYPE)
        for k, key in [
            ("left_child", "left"),
            ("right_child", "right"),
            ("feature", "feature"),
            ("threshold", "threshold"),
        ]:
            nodes[k] = t[key]
        for i, (left, right, f) in enumerate(zip(t["left"], t["right"], t["feature"])):
            if not (
                left == right == -1
                or (i < left < n and i < right < n and 0 <= f < nfeatures)
            ):
                raise ValueError("Invalid tree edge")
        prob = np.asarray(t["vote"], dtype=np.float64)
        if not np.all((prob >= 0) & (prob <= 1)):
            raise ValueError("Invalid votes")
        tree.__setstate__(
            {
                "max_depth": 16,
                "node_count": n,
                "nodes": nodes,
                "values": np.stack([1 - prob, prob], axis=1).reshape(n, 1, 2),
            }
        )
        trees.append(tree)
    return trees


def vote(feats, trees):
    if len(feats) == 0:
        return np.empty(0)
    matrix = np.asarray(feats, dtype=np.float32)
    y = np.zeros(len(matrix))
    for tree in trees:
        y += tree.predict(matrix)[:, 1]
    return y / len(trees)


def pool_old(lines, old_trees, bound, fit=False):
    drawing = LocalLines(lines)
    candidates = iter_proposals(lines, None if fit or len(lines) <= 1000 else bound)
    boxes = []
    scores = []
    extra = []
    while batch := list(islice(candidates, 4096)):
        sv = vote([c.features for c in batch], old_trees)
        for i in np.flatnonzero(sv >= (0.012 if fit else GATE)):
            c = batch[i]
            boxes.append(c.box)
            scores.append(float(sv[i]))
            extra.append(describe(c, drawing))
    return boxes, np.array(scores), extra


def keep(boxes, scores, cutoff, protected=()):
    result = []
    if cutoff is None:
        return result
    for i in sorted(
        np.flatnonzero(scores >= cutoff), key=lambda i: (-scores[i], tuple(boxes[i]))
    ):
        b = tuple(boxes[i])
        if any(v26.vector.iou(b, x) > 0.40 for _, x in protected):
            continue
        if any(v26.vector.iou(b, x) > 0.40 for _, x in result):
            continue
        result.append((float(scores[i]), b))
    return result


def score_existing(lines, models):
    old, bound, new, threshold = models
    drawing = LocalLines(lines)

    @lru_cache(maxsize=4096)
    def local_measurements(box, span, depth_ratio):
        # A fresh cache belongs to this crop. Different old candidates can share a neighbourhood.
        return neighbourhood(box, span, depth_ratio, drawing)

    def measurements(candidate):
        old_features = candidate.features
        return (
            *old_features,
            *local_measurements(candidate.box, old_features[1], old_features[2]),
        )

    proposals = iter_proposals(lines, bound if len(lines) > 1000 else None)
    protected = {}
    rescued = {}
    while batch := list(islice(proposals, 4096)):
        old_scores = vote([c.features for c in batch], old)
        for i in np.flatnonzero(old_scores >= 0.90):
            box = batch[i].box
            protected[box] = max(protected.get(box, 0), float(old_scores[i]))
        if threshold is None:
            continue
        # Every original proposal scoring ≥ 0.90 is either retained or already overlaps a retained original.
        use = np.flatnonzero((old_scores >= GATE) & (old_scores < 0.90))
        secondary = vote([measurements(batch[i]) for i in use], new)
        for j in np.flatnonzero(secondary >= threshold):
            box = batch[use[j]].box
            rescued[box] = max(rescued.get(box, 0), float(secondary[j]))
    base = keep(list(protected), np.asarray(list(protected.values())), 0.90)
    return base, keep(
        list(rescued), np.asarray(list(rescued.values())), threshold, base
    )


@lru_cache(maxsize=1)
def assets(path):
    return old_assets(path)


def collect_one(args):
    archive, name, old_path, is_fit = args
    geom, targets, _ = v26.vector.parse(v26.opened(archive).read(name))
    boxes, votes, extras = pool_old(geom.lines, *assets(old_path), fit=is_fit)
    return boxes, votes, extras, [t.bounds for t in targets if t.kind == 2], not targets


def collect(path, names, model, fit, workers):
    with ProcessPoolExecutor(max_workers=workers) as pool:
        return list(
            pool.map(
                collect_one,
                ((str(path), n, str(model), fit) for n in names),
                chunksize=2,
            )
        )


def max_overlap(b, refs):
    return max((v26.vector.iou(b, r) for r in refs), default=0)


def train(fit):
    from sklearn.ensemble import ExtraTreesClassifier

    x = []
    y = []
    for boxes, _, features, ref, _ in fit:
        for b, f in zip(boxes, features):
            x.append(f)
            y.append(max_overlap(b, ref) >= 0.50)
    # ExtraTrees random split locations complement the v2.6 random forest's best-split trees.
    clf = ExtraTreesClassifier(
        n_estimators=112,
        max_depth=16,
        min_samples_leaf=2,
        max_features=0.82,
        class_weight=None,
        n_jobs=4,
        random_state=2701,
    )
    clf.fit(np.asarray(x, dtype=np.float32), y)
    trees = []
    for tree in clf.estimators_:
        t = tree.tree_
        val = t.value[:, 0, :]
        trees.append(
            dict(
                left=t.children_left.tolist(),
                right=t.children_right.tolist(),
                feature=t.feature.tolist(),
                threshold=t.threshold.tolist(),
                vote=(val[:, 1] / val.sum(axis=1)).tolist(),
            )
        )
    return (
        trees,
        len(x[0]),
        {
            "fitCrops": len(fit),
            "examples": len(y),
            "positiveExamples": sum(y),
            "fitSliding": sum(len(z[3]) for z in fit),
            "treeCount": 112,
            "seed": 2701,
        },
    )


def matches(scored, ref, claimed=None):
    used = set(claimed or ())
    gained = 0
    for _, box in scored:
        overlap, idx = max(
            ((v26.vector.iou(box, t), -i) for i, t in enumerate(ref) if i not in used),
            default=(0, 0),
        )
        if overlap >= 0.50:
            used.add(-idx)
            gained += 1
    return used, gained


def curve(rows, thresholds):
    points = []
    for cutoff in thresholds:
        tp = fp = negative = 0
        for boxes, scores, base, ref, is_negative in rows:
            additions = keep(boxes, scores, cutoff, base)
            claimed, _ = matches(base, ref)
            _, gained = matches(additions, ref, claimed)
            tp += gained
            fp += len(additions) - gained
            if is_negative:
                negative += len(additions)
        points.append(
            {
                "threshold": cutoff,
                "gained": tp,
                "extraFalse": fp,
                "extraOnDoorNegative": negative,
                "incrementalPrecision": round(tp / (tp + fp), 5) if tp + fp else None,
            }
        )
    eligible = [
        p
        for p in points
        if p["gained"] >= 3
        and (p["incrementalPrecision"] or 0) >= 0.7
        and p["extraOnDoorNegative"] <= 1
    ]
    return points, max(
        eligible, key=lambda p: (p["gained"], -p["extraFalse"], p["threshold"])
    ) if eligible else None


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("train", "index", "v26", "output", "summary"):
        p.add_argument(key, type=Path)
    p.add_argument("--workers", type=int, default=4)
    a = p.parse_args()
    v26.verify_archive(a.train, "train")
    idx = v26.split_index(a.index)
    fit = collect(a.train, idx["fit"], a.v26, True, a.workers)
    trees, nfeatures, training = train(fit)
    del fit
    candidate_trees = compile_new(trees, nfeatures)
    cal = collect(a.train, idx["calibration"], a.v26, False, a.workers)
    ledgers = []
    old_ledgers = []
    base_tp = base_fp = 0
    for boxes, scores, feats, ref, isneg in cal:
        base = keep(boxes, scores, 0.9)
        _, matched = matches(base, ref)
        base_tp += matched
        base_fp += len(base) - matched
        ledgers.append((boxes, vote(feats, candidate_trees), base, ref, isneg))
        old_ledgers.append((boxes, scores, base, ref, isneg))
    points, chosen = curve(ledgers, GRID)
    base_points, baseline = curve(old_ledgers, OLD_GRID)
    model = {
        "schema": SCHEMA,
        "gate": GATE,
        "v26ModelSha256": OLD_SHA,
        "featureCount": nfeatures,
        "threshold": chosen["threshold"] if chosen else None,
        "trees": trees,
    }
    v26.dump(model, a.output)
    report = {
        "schema": "leafline.existing-rescue-calibration.v27",
        "source": "Public CADTransformer author archive, fit and calibration only",
        "gate": GATE,
        "featureCount": nfeatures,
        "methods": "New ExtraTrees classifier using existing candidate measurements and counts of raw segment/endpoint patterns around each box.",
        "rule": RULE,
        "fitted": training,
        "calibration": {
            "crops": len(cal),
            "slidingLabels": sum(len(row[3]) for row in cal),
            "doorNegativeCrops": sum(row[4] for row in cal),
            "baselineTp": base_tp,
            "baselineFp": base_fp,
            "points": points,
            "selected": chosen,
            "lowerOldThresholdControl": baseline,
            "controlPoints": base_points,
        },
        "privateModelSha256": v26.cad.filehash(a.output),
        "v26ModelSha256": OLD_SHA,
    }
    v26.dump(report, a.summary)
    print(
        json.dumps(
            {
                k: v
                for k, v in report["calibration"].items()
                if k not in ("points", "controlPoints")
            }
        ),
        flush=True,
    )


if __name__ == "__main__":
    main()
