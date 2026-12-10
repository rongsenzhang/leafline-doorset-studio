"""Run the v2.6 and v2.7 stages in order, then score their boxes on the registered test set."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET

import numpy as np

HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1] / "site"
sys.path.insert(0, str(HERE.parent / "door_recall_v26"))
import run as v26
from public_geometry import vector, cad

REASONS = (
    "matched",
    "below_score",
    "suppressed_nms",
    "assignment_competition",
    "no_raw",
)
STAGES = ("v26", "rescored", "v27")
BASE_DIGEST = "fb812bf61a998beb3027a95aeddc606698a9a61598cb980f8597cb23ea6b5ec2"


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".part")
    temp.write_text(json.dumps(data, indent=2, allow_nan=False) + "\n")
    temp.replace(path)


@lru_cache(maxsize=1)
def models(base, rescue, novel):
    from scorer import load_models
    from geometry import load_model

    reference = v26.validate_model(json.loads(Path(base).read_text()))
    return (
        v26.old_score_fn(reference["old"]),
        load_models(Path(base), Path(rescue)),
        load_model(Path(novel)),
    )


def distinct(new, existing):
    """Append boxes after the frozen earlier stages, retaining confidence order within this stage."""
    kept = []
    previous = list(existing)
    for vote, box in sorted(new, key=lambda pair: (-pair[0], tuple(pair[1]))):
        if all(vector.iou(box, prior) <= 0.40 for prior in previous):
            kept.append((float(vote), tuple(box)))
            previous.append(box)
    return kept


def detect(geometric, model_set):
    from scorer import score_existing
    from geometry import raw_candidates, select_candidates

    swing_score, old_and_rescue, template_model = model_set
    swing = vector.propose(geometric.lines, geometric.arcs)
    keep = cad.select(
        cad.Row("", "", b"", [], False, swing), swing_score, v26.OLD_CUTOFF
    )
    original, reopened = score_existing(geometric.lines, old_and_rescue)
    raw = list(raw_candidates(geometric.lines, template_model))
    eligible = select_candidates(raw, template_model)
    geometrical = distinct(eligible, [b for _, b in [*original, *reopened]])
    predictions = [
        [(c.kind, list(c.box), float(swing_score(c)), "swing") for c in keep]
    ]
    predictions[0].extend((2, list(b), float(s), "original") for s, b in original)
    predictions.append([(2, list(b), float(s), "rescored") for s, b in reopened])
    predictions.append([(2, list(b), float(s), "geometry") for s, b in geometrical])
    return predictions, raw


def run_one(job):
    archive, name, paths, cache = job
    geometric, targets, _ = vector.parse(v26.opened(archive).read(name))
    groups, raw = detect(geometric, models(*paths))
    supported = [
        i
        for i, t in enumerate(targets)
        if t.kind == 2 and any(vector.iou(t.bounds, b) >= 0.5 for b, _ in raw)
    ]
    # Local replay evidence contains individual coordinates. Only the aggregate leaves the machine.
    save(
        cache,
        {
            "crop": name,
            "truth": [[t.kind, t.bounds] for t in targets],
            "predictions": groups,
            "coveredByNewGeometry": supported,
        },
    )


def match(truth, predictions):
    found = set()
    counts = np.zeros((6, 3), dtype=int)
    for kind, box, _, _ in predictions:
        best, neg = max(
            (
                (vector.iou(box, b), -i)
                for i, (t, b) in enumerate(truth)
                if t == kind and i not in found
            ),
            default=(0, 0),
        )
        if best >= 0.50:
            found.add(-neg)
            counts[kind, 0] += 1
        else:
            counts[kind, 1] += 1
    for i, (kind, _) in enumerate(truth):
        if i not in found:
            counts[kind, 2] += 1
    return found, counts


def compare(caches, ledger):
    totals = [np.zeros((6, 3), dtype=int) for _ in STAGES]
    empty = [[0, 0, 0] for _ in STAGES]
    buckets = {
        r: Counter(
            dict.fromkeys(
                (
                    "labels",
                    "matchedBefore",
                    "afterRescore",
                    "matchedFinal",
                    "coveredByNewGeometry",
                ),
                0,
            )
        )
        for r in REASONS
    }
    paired, files, grouped = (
        Counter(),
        Counter(),
        defaultdict(lambda: np.zeros((2, 3), dtype=int)),
    )
    for name, path in caches.items():
        record = json.loads(path.read_text())
        if record["crop"] != name:
            raise ValueError("Crop in cache differs from manifest")
        truth, groups = record["truth"], record["predictions"]
        predictions, hits, matrices = [], [], []
        for i, stage in enumerate(groups):
            predictions.extend(stage)
            found, counts = match(truth, predictions)
            hits.append(found)
            matrices.append(counts)
            totals[i] += counts
            if not truth:
                empty[i][0] += 1
                empty[i][1] += int(bool(predictions))
                empty[i][2] += len(predictions)
        gained, lost = hits[2] - hits[0], hits[0] - hits[2]
        paired.update(
            {
                "gained": len(gained),
                "lost": len(lost),
                "retained": len(hits[2] & hits[0]),
                "stillMissed": len(truth) - len(hits[2] | hits[0]),
            }
        )
        files.update(
            {
                "moreMatches": int(len(hits[2]) > len(hits[0])),
                "fewerMatches": int(len(hits[2]) < len(hits[0])),
                "sameMatches": int(len(hits[2]) == len(hits[0])),
                "anyExtraFalseBox": int(
                    matrices[2][:, 1].sum() > matrices[0][:, 1].sum()
                ),
                "newlyAlarmedDoorFree": int(
                    not truth and not groups[0] and bool(predictions)
                ),
            }
        )
        grouped[cad.prefix(name)] += [matrices[i].sum(axis=0) for i in (0, 2)]
        for j, (kind, _) in enumerate(truth):
            if kind != 2:
                continue
            reason = ledger[name, j]
            if (reason == "matched") != (j in hits[0]):
                raise ValueError(
                    "Baseline diagnosis disagrees with independent matching"
                )
            buckets[reason].update(
                {
                    "labels": 1,
                    "matchedBefore": int(j in hits[0]),
                    "afterRescore": int(j in hits[1]),
                    "matchedFinal": int(j in hits[2]),
                    "coveredByNewGeometry": int(j in record["coveredByNewGeometry"]),
                }
            )
    summaries = {s: v26.summary(t, n) for s, t, n in zip(STAGES, totals, empty)}
    prev = json.loads((SITE / "data/door-recall-v26.json").read_text())
    if summaries["v26"] != prev["enhanced"]:
        raise ValueError("The published v2.6 baseline did not replay exactly")
    if sum(b["labels"] for b in buckets.values()) != len(ledger):
        raise ValueError("Private ledger has a different denominator")
    rng = np.random.default_rng(2701)
    groups = np.array([grouped[k] for k in sorted(grouped)])
    delta = []
    for _ in range(1000):
        m = groups[rng.integers(len(groups), size=len(groups))].sum(axis=0)
        r = m[:, 0] / (m[:, 0] + m[:, 2])
        delta.append(r[1] - r[0])
    return {
        "stages": summaries,
        "cohorts": buckets,
        "paired": paired,
        "crops": files,
        "recallDelta95": [
            round(float(x), 6) for x in np.percentile(delta, [2.5, 97.5])
        ],
    }


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def evaluate(args):
    v26.verify_archive(args.test, "test")
    idx = v26.split_index(args.index)
    paths = [str(p.resolve()) for p in (args.base, args.rescue, args.geometry)]
    model_sha = [sha(Path(p)) for p in paths]
    if model_sha[0] != BASE_DIGEST:
        raise ValueError(
            "This comparison requires the published v2.6 model fingerprint"
        )
    sources = ["benchmark.py", "scorer.py", "geometry.py"]
    code_sha = {p: sha(HERE / p) for p in sources}
    run_key = hashlib.sha256(
        json.dumps([model_sha, code_sha, v26.SPLIT_SHA], sort_keys=True).encode()
    ).hexdigest()
    directory = args.cache / run_key
    caches = {
        n: directory / (hashlib.sha256(n.encode()).hexdigest() + ".json")
        for n in idx["test"]
    }
    with ProcessPoolExecutor(args.workers) as pool:
        jobs = [
            pool.submit(run_one, (str(args.test), n, paths, p))
            for n, p in caches.items()
            if not p.exists()
        ]
        for i, future in enumerate(as_completed(jobs), 1):
            future.result()
            if i % 500 == 0:
                print(f"{i}/{len(jobs)} uncached crops complete", flush=True)
    private = json.loads(args.ledger.read_text())
    if (
        private.get("modelSha256") != BASE_DIGEST
        or private.get("splitSha256") != v26.SPLIT_SHA
    ):
        raise ValueError("The diagnosis ledger belongs to a different model or split")
    ledger = {(r["crop"], r["targetIndex"]): r["reason"] for r in private["targets"]}
    result = compare(caches, ledger)
    result.update(
        {
            "schema": "leafline.door-recall-benchmark.v27",
            "splitSha256": v26.SPLIT_SHA,
            "split": {k: len(v) for k, v in idx.items()},
            "modelSha256": dict(zip(("v26", "rescore", "geometry"), model_sha)),
            "sourceSha256": code_sha,
            "archiveSha256": cad.ARCHIVES,
            "source": cad.SOURCE,
            "sourceTerms": cad.LICENSE,
            "matching": "Exact type and one-to-one greedy box IoU >= 0.50. Earlier predictions take priority. Added sliding boxes use same-class suppression at IoU > 0.40.",
        }
    )
    save(args.output, result)
    print(result["paired"], result["stages"]["v27"]["micro"], flush=True)


def infer(args):
    blob = args.svg.read_bytes()
    if len(blob) > 3_000_000 or b"<!DOCTYPE" in blob.upper():
        raise ValueError("Expected a plain vector crop under 3 MB")
    root = ET.fromstring(blob)
    view = list(map(float, root.attrib["viewBox"].split()))
    if (
        len(view) != 4
        or not np.isfinite(view).all()
        or view[:2] != [0, 0]
        or min(view[2:]) <= 0
    ):
        raise ValueError("Expected a finite positive zero-origin SVG viewBox")
    for e in root.iter():
        e.attrib.pop("semanticId", None)
        e.attrib.pop("instanceId", None)
    geometric, _, _ = vector.parse(ET.tostring(root))
    if len(geometric.lines) + len(geometric.arcs) > 6000:
        raise ValueError("Use one drawing crop with at most 6,000 lines and arcs")
    groups, _ = detect(geometric, models(args.base, args.rescue, args.geometry))
    scale = max(view[2:]) / 140
    kinds = {
        "swing": "log-likelihood-ratio",
        "original": "forest-vote",
        "rescored": "rescue-score",
        "geometry": "geometry-score",
    }
    items = [
        {
            "type": vector.NAMES[k],
            "box": [round(float(v) * scale, 6) for v in box],
            "score": round(s, 6),
            "scoreKind": kinds[stage],
            "stage": stage,
            "status": "review-required",
        }
        for group in groups
        for k, box, s, stage in group
    ]
    save(
        args.output,
        {
            "schema": "leafline.door-observations.v27",
            "source": {"sha256": sha(args.svg), "viewBox": view},
            "method": "v2.7.0-vector",
            "coordinateSpace": "source-viewBox",
            "status": "review-required",
            "detections": items,
        },
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    subs = cli.add_subparsers(dest="command", required=True)
    for name, keys, action in [
        ("evaluate", ("test", "index", "ledger", "cache"), evaluate),
        ("infer", ("svg",), infer),
    ]:
        sub = subs.add_parser(name)
        for key in (*keys, "base", "rescue", "geometry", "output"):
            sub.add_argument("--" + key, type=Path, required=True)
        if name == "evaluate":
            sub.add_argument("--workers", type=int, default=4)
        sub.set_defaults(action=action)
    args = cli.parse_args()
    args.action(args)
