"""Train on fit, freeze on calibration, evaluate registered crops, or infer on a locally held SVG."""

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from itertools import islice
import hashlib
import json
import math
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from public_geometry import cad, vector
from slider import FEATURES, propose, iter_proposals
from bounds import VoteBound

SPLIT_SHA = "a0626ef577b7cef536a7e2dc05ffec4ad0aa1972e6a2b2165c25da01e26db698"
THRESHOLDS = (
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
OLD_CUTOFF = -2
RULE = "Maximise sliding-door F1 on calibration among thresholds with precision at least 0.80. Ties favour precision, then higher threshold. If none qualify, maximise precision, then F1."


def dump(data, path):
    path.write_text(
        json.dumps(data, indent=2, allow_nan=False) + "\n", encoding="utf-8"
    )


def split_index(path):
    members = {k: sorted(v) for k, v in json.loads(path.read_text()).items()}
    signature = hashlib.sha256(json.dumps(members, sort_keys=True).encode()).hexdigest()
    if signature != SPLIT_SHA:
        raise ValueError("Expected the exact v2.5 scored members")
    return members


@lru_cache(maxsize=2)
def opened(path):
    return ZipFile(path)


def read_row(args):
    path, name = args
    geometry, targets, _ = vector.parse(opened(path).read(name))
    old = vector.propose(geometry.lines, geometry.arcs)
    new = propose(geometry.lines)
    return (
        targets,
        old,
        np.array([c.box for c in new], dtype=np.float64).reshape((-1, 4)),
        np.array([c.features for c in new], dtype=np.float32).reshape(
            (-1, len(FEATURES))
        ),
    )


def rows(path, names, workers):
    with ProcessPoolExecutor(max_workers=workers) as pool:
        yield from pool.map(read_row, ((str(path), n) for n in names), chunksize=4)


def old_tables(paired):
    counts = [[[[0] * n for n in cad.BIN_COUNTS] for _ in range(2)] for _ in range(2)]
    totals = [[0, 0], [0, 0]]
    for targets, candidates in paired:
        for c in candidates:
            positive = int(
                any(
                    t.kind == c.kind and vector.iou(t.bounds, c.box) >= 0.5
                    for t in targets
                )
            )
            totals[c.kind][positive] += 1
            for j, v in enumerate(c.features):
                counts[c.kind][positive][j][v] += 1
    return {"totals": totals, "counts": counts}


def old_score_fn(tables):
    def score(c):
        values = []
        for flag in (0, 1):
            n = tables["totals"][c.kind][flag]
            logp = math.log(n + 1) + sum(
                math.log(
                    (tables["counts"][c.kind][flag][j][v] + 1) / (n + cad.BIN_COUNTS[j])
                )
                for j, v in enumerate(c.features)
            )
            values.append(logp)
        return values[1] - values[0]

    return score


def training_examples(fit):
    features = []
    labels = []
    paired = []
    covered = 0
    support = 0
    for targets, old, boxes, values in fit:
        paired.append((targets, old))
        slide = [t.bounds for t in targets if t.kind == 2]
        support += len(slide)
        hits = np.zeros(len(boxes), dtype=bool)
        for target in slide:
            a, b, c, d = target
            cross = np.maximum(
                0, np.minimum(c, boxes[:, 2]) - np.maximum(a, boxes[:, 0])
            ) * np.maximum(0, np.minimum(d, boxes[:, 3]) - np.maximum(b, boxes[:, 1]))
            area = (boxes[:, 2] - boxes[:, 0]) * (boxes[:, 3] - boxes[:, 1])
            mask = cross >= 0.5 * (area + (c - a) * (d - b) - cross)
            hits |= mask
            covered += int(mask.any())
        features.append(values)
        labels.append(hits)
    return (
        np.concatenate(features),
        np.concatenate(labels),
        old_tables(paired),
        {"sourceSliding": support, "withCandidate": covered},
    )


def build_forest(x, y):
    from sklearn.ensemble import RandomForestClassifier

    model = RandomForestClassifier(
        n_estimators=72,
        max_depth=14,
        min_samples_leaf=3,
        max_features=0.8,
        random_state=2601,
        n_jobs=4,
    )
    model.fit(x, y)
    result = []
    for tree in model.estimators_:
        t = tree.tree_
        values = t.value[:, 0, :]
        probs = values[:, 1] / values.sum(axis=1)
        result.append(
            {
                "left": t.children_left.tolist(),
                "right": t.children_right.tolist(),
                "feature": t.feature.tolist(),
                "threshold": t.threshold.tolist(),
                "probability": probs.tolist(),
            }
        )
    return result


def compiled(trees):
    return [{k: np.asarray(v) for k, v in t.items()} for t in trees]


def predict(x, trees):
    score = np.zeros(len(x), dtype=np.float64)
    if not len(x):
        return score
    for tree in trees:
        at = np.zeros(len(x), dtype=np.int32)
        while True:
            active = np.flatnonzero(tree["left"][at] >= 0)
            if not len(active):
                break
            i = at[active]
            go = x[active, tree["feature"][i]] <= tree["threshold"][i]
            at[active] = np.where(go, tree["left"][i], tree["right"][i])
        score += tree["probability"][at]
    return score / len(trees)


def validate_model(model):
    if (
        model.get("schema") != "leafline.private-door-model.v26"
        or model.get("splitSha256") != SPLIT_SHA
    ):
        raise ValueError("Unexpected fitted model")
    if len(model["trees"]) != 72 or model["threshold"] not in THRESHOLDS:
        raise ValueError("Invalid fitted vote model")
    for tree in model["trees"]:
        n = len(tree["feature"])
        if not 1 <= n <= 2**15 or any(
            len(tree[k]) != n for k in ("left", "right", "threshold", "probability")
        ):
            raise ValueError("Invalid decision tree")
        for i, (left, right, feature, limit, p) in enumerate(
            zip(
                tree["left"],
                tree["right"],
                tree["feature"],
                tree["threshold"],
                tree["probability"],
            )
        ):
            leaf = left == right == -1
            if not leaf and not (
                i < left < n and i < right < n and 0 <= feature < len(FEATURES)
            ):
                raise ValueError("Invalid decision path")
            if not math.isfinite(limit) or not 0 <= p <= 1:
                raise ValueError("Invalid decision threshold or vote")
    return model


def native_trees(data):
    # Rebuild only the frozen split thresholds and leaf votes. No estimator is retrained.
    from sklearn.tree import _tree

    out = []
    for t in data:
        n = len(t["feature"])
        tree = _tree.Tree(len(FEATURES), np.array([2], dtype=np.intp), 1)
        nodes = np.zeros(n, dtype=_tree.NODE_DTYPE)
        for target, source in (
            ("left_child", "left"),
            ("right_child", "right"),
            ("feature", "feature"),
            ("threshold", "threshold"),
        ):
            nodes[target] = t[source]
        prob = np.asarray(t["probability"], dtype=np.float64)
        values = np.stack([1 - prob, prob], axis=1).reshape(n, 1, 2)
        tree.__setstate__(
            {"max_depth": 14, "node_count": n, "nodes": nodes, "values": values}
        )
        out.append(tree)
    return out


def passing_candidates(lines, trees, cutoff, bound=None):
    boxes = []
    scores = []
    candidates = iter_proposals(lines, bound if len(lines) > 1000 else None)
    while batch := list(islice(candidates, 4096)):
        features = np.array([c.features for c in batch], dtype=np.float32)
        vote = np.zeros(len(batch))
        for tree in trees:
            vote += tree.predict(features)[:, 1]
        vote /= len(trees)
        for i in np.flatnonzero(vote >= cutoff):
            boxes.append(batch[i].box)
            scores.append(vote[i])
    return boxes, scores


@lru_cache(maxsize=1)
def worker_model(path):
    model = validate_model(json.loads(Path(path).read_text()))
    return (
        native_trees(model["trees"]),
        model["threshold"],
        VoteBound(model["trees"], model["threshold"]),
    )


def test_row(args):
    path, name, model_path = args
    geometry, targets, _ = vector.parse(opened(path).read(name))
    old = vector.propose(geometry.lines, geometry.arcs)
    trees, cutoff, bound = worker_model(model_path)
    boxes, scores = passing_candidates(geometry.lines, trees, cutoff, bound)
    return targets, old, boxes, np.asarray(scores)


def frozen_predictions(path, names, model_path, workers):
    with ProcessPoolExecutor(max_workers=workers) as pool:
        # Only candidates passing the frozen threshold are transferred to the evaluator.
        yield from pool.map(
            test_row, ((str(path), n, str(model_path)) for n in names), chunksize=1
        )


def sliders(boxes, scores, cutoff):
    # Ordered confidence followed by box coordinates makes ties repeatable.
    order = sorted(
        np.flatnonzero(scores >= cutoff), key=lambda i: (-scores[i], tuple(boxes[i]))
    )
    kept = []
    for i in order:
        b = tuple(boxes[i])
        if any(vector.iou(b, c.box) > 0.40 for _, c in kept):
            continue
        kept.append((scores[i], vector.Candidate(2, b, (), ())))
    return kept


def evaluated(rows_iter, trees):
    # Combining small matrices makes feature inference efficient regardless of crop density.
    batch = []

    def flush(items):
        vals = np.concatenate([r[3] for r in items])
        all_scores = predict(vals, trees)
        offset = 0
        for targets, old, boxes, values in items:
            end = offset + len(values)
            yield targets, old, boxes, all_scores[offset:end]
            offset = end

    for r in rows_iter:
        batch.append(r)
        if len(batch) == 40:
            yield from flush(batch)
            batch = []
    if batch:
        yield from flush(batch)


def match_slim(targets, predictions):
    remaining = set(range(len(targets)))
    counts = np.zeros((6, 3), dtype=int)
    for p in predictions:
        overlap, neg = max(
            (
                (vector.iou(p.box, targets[i].bounds), -i)
                for i in remaining
                if targets[i].kind == p.kind
            ),
            default=(0, 0),
        )
        if overlap >= 0.50:
            idx = -neg
            remaining.remove(idx)
            counts[p.kind, 0] += 1
        else:
            counts[p.kind, 1] += 1
    for i in remaining:
        counts[targets[i].kind, 2] += 1
    return set(range(len(targets))) - remaining, counts


def calibrate(records):
    counts = {t: [0, 0, 0] for t in THRESHOLDS}
    oracle = support = 0
    for targets, _, boxes, scores in records:
        ref = [t for t in targets if t.kind == 2]
        support += len(ref)
        oracle += sum(any(vector.iou(t.bounds, b) >= 0.50 for b in boxes) for t in ref)
        for threshold in THRESHOLDS:
            matched, res = match_slim(
                ref, [c for _, c in sliders(boxes, scores, threshold)]
            )
            counts[threshold] = [int(x + y) for x, y in zip(counts[threshold], res[2])]
    points = [{"threshold": t, **cad.metrics(*v)} for t, v in counts.items()]
    qualifying = [p for p in points if (p["precision"] or 0) >= 0.80]
    if qualifying:
        best = max(qualifying, key=lambda p: (p["f1"], p["precision"], p["threshold"]))
    else:
        best = max(
            points, key=lambda p: (p["precision"] or 0, p["f1"] or 0, p["threshold"])
        )
    return {
        "selectedThreshold": best["threshold"],
        "rule": RULE,
        "points": points,
        "sourceSliding": support,
        "withCandidate": oracle,
        "selected": best,
    }


def verify_archive(path, key):
    if cad.filehash(path) != cad.ARCHIVES[key]:
        raise ValueError("Unexpected " + key + " archive SHA-256")


def fit(args):
    idx = split_index(args.index)
    verify_archive(args.train, "train")
    x, y, old, coverage = training_examples(rows(args.train, idx["fit"], args.workers))
    trees = build_forest(x, y)
    fitted = {
        "sourceSliding": coverage["sourceSliding"],
        "withCandidate": coverage["withCandidate"],
        "examples": int(len(y)),
        "positiveExamples": int(y.sum()),
        "seed": 2601,
        "trees": len(trees),
        "features": list(FEATURES),
    }
    cal = calibrate(
        evaluated(rows(args.train, idx["calibration"], args.workers), compiled(trees))
    )
    model = {
        "schema": "leafline.private-door-model.v26",
        "splitSha256": SPLIT_SHA,
        "trees": trees,
        "old": old,
        "threshold": cal["selectedThreshold"],
        "calibration": cal,
        "fitted": fitted,
    }
    dump(model, args.model)
    print(json.dumps({"fit": fitted, "calibration": cal}, indent=2))


def summary(total, negative):
    return {
        "micro": cad.metrics(*map(int, total.sum(axis=0))),
        "perClass": {
            name: cad.metrics(*map(int, row)) for name, row in zip(vector.NAMES, total)
        },
        "negativeCrops": dict(
            zip(("crops", "withFalseAlarm", "falseAlarmCandidates"), negative)
        ),
    }


def prior_model(args):
    return validate_model(json.loads(args.model.read_text()))


def evaluate(args):
    model = prior_model(args)
    idx = split_index(args.index)
    verify_archive(args.test, "test")
    old_score = old_score_fn(model["old"])
    cutoff = model["threshold"]
    base = np.zeros((6, 3), dtype=int)
    new = base.copy()
    neg_old = [0, 0, 0]
    neg_new = [0, 0, 0]
    by_class = {
        k: Counter({"gained": 0, "lost": 0, "retained": 0, "stillMissed": 0})
        for k in vector.NAMES
    }
    added_boxes = []
    added_on_negative = []
    newly_alarmed = 0
    improved = 0
    same = 0
    worse = 0
    prefix_counts = {}
    for name, (ref, old, boxes, scores) in zip(
        idx["test"],
        frozen_predictions(args.test, idx["test"], args.model, args.workers),
    ):
        pred = cad.select(cad.Row("", "", b"", ref, True, old), old_score, OLD_CUTOFF)
        extra = [c for _, c in sliders(boxes, scores, cutoff)]
        mh, mc = match_slim(ref, pred)
        nh, nc = match_slim(ref, pred + extra)
        base += mc
        new += nc
        for i, t in enumerate(ref):
            label = (
                "retained"
                if i in mh and i in nh
                else "lost"
                if i in mh
                else "gained"
                if i in nh
                else "stillMissed"
            )
            by_class[vector.NAMES[t.kind]][label] += 1
        if not ref:
            for counts, k in [(neg_old, len(pred)), (neg_new, len(pred) + len(extra))]:
                counts[0] += 1
                counts[1] += int(k > 0)
                counts[2] += k
            newly_alarmed += int(not pred and bool(extra))
            added_on_negative.append(len(extra))
        added_boxes.append(len(extra))
        delta = len(nh) - len(mh)
        improved += int(delta > 0)
        same += int(delta == 0)
        worse += int(delta < 0)
        g = prefix_counts.setdefault(cad.prefix(name), [0, 0, 0, 0, 0, 0])
        for i, val in enumerate([*mc.sum(axis=0), *nc.sum(axis=0)]):
            g[i] += int(val)
    b = summary(base, neg_old)
    n = summary(new, neg_new)
    prior = json.loads(
        (
            Path(__file__).resolve().parents[2] / "site/data/public-geometry/cad.json"
        ).read_text()
    )["fitted"]
    if any(b[k] != prior[k] for k in b):
        raise ValueError("Original v2.5 baseline did not replay exactly")
    paired = {
        k: sum(values[k] for values in by_class.values())
        for k in ("gained", "lost", "retained", "stillMissed")
    }
    paired.update(
        byClass=by_class,
        extraFalsePredictions=n["micro"]["fp"] - b["micro"]["fp"],
        newlyAlarmedNegativeCrops=newly_alarmed,
        additionalFalseOnNegativeCrops=neg_new[2] - neg_old[2],
        cropsWithMoreMatches=improved,
        cropsWithSameMatches=same,
        cropsWithFewerMatches=worse,
        cropsWithAddedProposals=sum(x > 0 for x in added_boxes),
        maxAddedProposalsPerCrop=max(added_boxes),
        maxAddedFalseOnNegativeCrop=max(added_on_negative),
        countNegativeCropsWithAtLeastFiveExtra=sum(x >= 5 for x in added_on_negative),
    )
    rng = np.random.default_rng(2601)
    g = np.asarray([prefix_counts[k] for k in sorted(prefix_counts)])
    deltas = []
    for _ in range(1000):
        sampled = g[rng.integers(0, len(g), len(g))].sum(axis=0).reshape((2, 3))
        a, z = (2 * tp / (2 * tp + fp + fn) for tp, fp, fn in sampled)
        deltas.append(z - a)
    paired["groupBootstrapMicroF1Delta95"] = [
        round(float(x), 5) for x in np.percentile(deltas, [2.5, 97.5])
    ]
    out = {
        "schema": "leafline.door-recall-benchmark.v26",
        "split": {
            "fit": len(idx["fit"]),
            "calibration": len(idx["calibration"]),
            "test": len(idx["test"]),
            "sha256": SPLIT_SHA,
        },
        "protocol": "Identical v2.5 filename-group split. Exact-type, greedy one-to-one box IoU ≥ 0.50. Frozen v2.5 single/double proposals plus independent geometry-scored sliding boxes.",
        "privateModelSha256": cad.filehash(args.model),
        "frozenSlidingCutoff": cutoff,
        "fitted": model["fitted"],
        "calibration": model["calibration"],
        "baseline": b,
        "enhanced": n,
        "paired": paired,
        "source": cad.SOURCE,
        "sourceTerms": cad.LICENSE,
        "archiveSha256": cad.ARCHIVES,
        "limits": "Filename prefixes proxy drawings. No UK field validation. Folding, revolving and rolling doors remain unsupported. Weights and source drawings are held locally under the original dataset terms.",
    }
    dump(out, args.output)
    print(
        json.dumps(
            {
                "baseline": b["micro"],
                "enhanced": n["micro"],
                "sliding": n["perClass"]["sliding"],
                "paired": paired,
            },
            indent=2,
        )
    )


def infer(args):
    model = prior_model(args)
    blob = args.svg.read_bytes()
    if len(blob) > 3_000_000 or b"<!DOCTYPE" in blob.upper():
        raise ValueError("Input requires plain vector SVG under 3 MB")
    root = ET.fromstring(blob)
    view = list(map(float, root.attrib["viewBox"].split()))
    if (
        len(view) != 4
        or any(not math.isfinite(v) for v in view)
        or view[:2] != [0, 0]
        or min(view[2:]) <= 0
    ):
        raise ValueError(
            "Expected a finite viewBox with zero origin and positive dimensions"
        )
    for e in root.iter():
        e.attrib.pop("instanceId", None)
        e.attrib.pop("semanticId", None)
    geometry, _, _ = vector.parse(ET.tostring(root))
    if len(geometry.lines) + len(geometry.arcs) > 6000:
        raise ValueError("Use one drawing crop with at most 6,000 lines and arcs")
    old = vector.propose(geometry.lines, geometry.arcs)
    old_score = old_score_fn(model["old"])
    detected = cad.select(cad.Row("", "", b"", [], False, old), old_score, OLD_CUTOFF)
    scored = [(old_score(c), c, "log-likelihood-ratio") for c in detected]
    cutoff = model["threshold"]
    boxes, scores = passing_candidates(
        geometry.lines,
        native_trees(model["trees"]),
        cutoff,
        VoteBound(model["trees"], cutoff),
    )
    scored.extend(
        (s, c, "forest-vote") for s, c in sliders(boxes, np.asarray(scores), cutoff)
    )
    scale = max(view[2:]) / 140
    items = [
        {
            "type": vector.NAMES[c.kind],
            "box": [round(float(n) * scale, 6) for n in c.box],
            "score": round(float(s), 6),
            "scoreKind": kind,
            "status": "review-required",
        }
        for s, c, kind in scored
    ]
    out = {
        "schema": "leafline.door-observations.v26",
        "source": {"sha256": hashlib.sha256(blob).hexdigest(), "viewBox": view},
        "method": "v2.6.0-vector",
        "coordinateSpace": "source-viewBox",
        "status": "review-required",
        "detections": items,
    }
    dump(out, args.output)
    print(len(items), "review candidates")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for name, keys, fn in [
        ("fit", ("train", "index", "model"), fit),
        ("evaluate", ("test", "index", "model", "output"), evaluate),
        ("infer", ("model", "svg", "output"), infer),
    ]:
        sub = commands.add_parser(name)
        for key in keys:
            sub.add_argument(key, type=Path)
        if name != "infer":
            sub.add_argument("--workers", type=int, default=4)
        sub.set_defaults(action=fn)
    args = parser.parse_args()
    args.action(args)


if __name__ == "__main__":
    main()
