"""Verify the best original v2.6 vote for every sliding GT across all raw overlaps, without pruning."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from itertools import islice
import json
from pathlib import Path

import numpy as np

from diagnose_v26 import IOU, MODEL_SHA, atomic_json, iter_proposals, v26


@lru_cache(maxsize=1)
def trees_at(path):
    return v26.native_trees(
        v26.validate_model(json.loads(Path(path).read_bytes()))["trees"]
    )


def score_crop(args):
    path, name, model = args
    geometry, refs, _ = v26.vector.parse(v26.opened(path).read(name))
    ids = [i for i, t in enumerate(refs) if t.kind == 2]
    if not ids:
        return None
    target_bounds = np.asarray([refs[i].bounds for i in ids])
    ta, tb, tc, td = target_bounds.T
    area_t = (tc - ta) * (td - tb)
    trees = trees_at(model)
    number = np.zeros(len(ids), dtype=int)
    best = [None] * len(ids)
    raw_count = covering = multiple = 0
    stream = iter_proposals(geometry.lines)
    while batch := list(islice(stream, 2048)):
        boxes = np.asarray([c.box for c in batch])
        a, b, c, d = boxes.T
        cross = np.maximum(
            0, np.minimum(c[:, None], tc) - np.maximum(a[:, None], ta)
        ) * np.maximum(0, np.minimum(d[:, None], td) - np.maximum(b[:, None], tb))
        union = ((c - a) * (d - b))[:, None] + area_t - cross
        overlaps = np.zeros_like(cross)
        np.divide(cross, union, out=overlaps, where=union > 0)
        mask = overlaps >= 0.50
        chosen = np.flatnonzero(mask.any(axis=1))
        number += mask.sum(axis=0)
        if len(chosen):
            features = np.asarray([batch[i].features for i in chosen], dtype=np.float32)
            scores = sum(t.predict(features)[:, 1] for t in trees) / len(trees)
            for j, i in enumerate(chosen):
                for k in np.flatnonzero(mask[i]):
                    # On equal votes prefer the higher IoU, then the earlier original proposal index.
                    item = (
                        float(scores[j]),
                        float(overlaps[i, k]),
                        -int(raw_count + i),
                        tuple(boxes[i]),
                    )
                    if best[k] is None or item > best[k]:
                        best[k] = item
        raw_count += len(batch)
        covering += int(len(chosen))
        multiple += int((mask.sum(axis=1) > 1).sum())
    return (
        name,
        raw_count,
        covering,
        multiple,
        [
            (
                idx,
                int(n),
                None
                if hit is None
                else {
                    "score": hit[0],
                    "iou": hit[1],
                    "rawIndex": -hit[2],
                    "box": hit[3],
                },
            )
            for idx, n, hit in zip(ids, number, best, strict=True)
        ],
    )


def describe(distribution):
    values = np.asarray(distribution)
    return {
        key: float(np.percentile(values, q, method="linear"))
        for key, q in [
            ("minimum", 0),
            ("p10", 10),
            ("p25", 25),
            ("median", 50),
            ("p75", 75),
            ("p90", 90),
            ("maximum", 100),
        ]
    }


def explain_nms(ledger):
    records = []
    all_blocked = 0
    for t in ledger["targets"]:
        if t["reason"] != "suppressed_nms":
            continue
        pool = ledger["passingCandidates"][t["crop"]]
        blocked = [pool[r] for r in t["passingRanks"]]
        all_blocked += len(blocked)
        for c in blocked:
            winner = pool[c["suppressedByRank"]]
            if not (
                winner["suppressedByRank"] is None
                and winner["rank"] < c["rank"]
                and IOU(winner["box"], c["box"]) > 0.40
                and IOU(winner["box"], t["targetBox"]) < 0.50
            ):
                raise ValueError("Invalid suppression witness")
        # One representative pair per lost ground truth: highest-ranked qualifying suppressed candidate.
        c = blocked[0]
        w = pool[c["suppressedByRank"]]
        records.append(
            {
                "suppressedScore": c["score"],
                "suppressorScore": w["score"],
                "suppressedToTargetIoU": IOU(c["box"], t["targetBox"]),
                "betweenPredictionBoxesIoU": IOU(w["box"], c["box"]),
                "retainedToTargetIoU": IOU(w["box"], t["targetBox"]),
                "retainedMatchedAnotherSlidingDoor": w["assignedTargetIndex"]
                is not None,
            }
        )
    return {
        "sourceInstances": len(records),
        "passingProposalsSuppressedAcrossInstances": all_blocked,
        "representative": "For each instance, its highest-ranked overlapping suppressed proposal and first retained suppressor in frozen score order.",
        "ranges": {
            key: {
                "min": min(r[key] for r in records),
                "max": max(r[key] for r in records),
            }
            for key in (
                "suppressedScore",
                "suppressorScore",
                "suppressedToTargetIoU",
                "betweenPredictionBoxesIoU",
                "retainedToTargetIoU",
            )
        }
        if records
        else {},
        "retainedSuppressorMatchedAnotherSlidingDoor": sum(
            r["retainedMatchedAnotherSlidingDoor"] for r in records
        ),
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for arg in ("test", "index", "model", "ledger", "diagnosis"):
        cli.add_argument(arg, type=Path)
    cli.add_argument("--workers", type=int, default=3)
    a = cli.parse_args()
    index = v26.split_index(a.index)
    if v26.cad.filehash(a.model) != MODEL_SHA:
        raise ValueError("Wrong model")
    v26.verify_archive(a.test, "test")
    ledger = json.loads(a.ledger.read_bytes())
    report = json.loads(a.diagnosis.read_bytes())
    if (
        ledger["modelSha256"] != MODEL_SHA
        or ledger["cropScope"] != "slidingPositive"
        or report["frozenModelSha256"] != MODEL_SHA
    ):
        raise ValueError("Expected frozen diagnosis for sliding-positive crops")
    rows = {(t["crop"], t["targetIndex"]): t for t in ledger["targets"]}
    if len(rows) != len(ledger["targets"]):
        raise ValueError("Duplicate source-instance key")
    positive = set(ledger["finalSlidingPredictions"])
    if not positive <= set(index["test"]):
        raise ValueError("Unknown positive crop")
    raw = cover = multi = seen = 0
    with ProcessPoolExecutor(max_workers=a.workers) as pool:
        for name, n, h, m, items in pool.map(
            score_crop,
            ((str(a.test), name, str(a.model)) for name in sorted(positive)),
            chunksize=1,
        ):
            raw += n
            cover += h
            multi += m
            for i, count, best in items:
                t = rows[name, i]
                upper = None if best is None else best["score"]
                if (
                    bool(count) != t["stages"]["rawOverlap"]
                    or (upper is not None and upper >= 0.90) != t["stages"]["scorePass"]
                ):
                    raise ValueError(
                        "Unpruned direct scoring disagrees with frozen prediction stream"
                    )
                t["rawOverlapCount"] = count
                t["bestOverlappingRawProposal"] = best
                seen += 1
    if seen != len(rows):
        raise ValueError("An original source instance lacks an independent replay")
    below = [
        t["bestOverlappingRawProposal"]["score"]
        for t in rows.values()
        if t["reason"] == "below_score"
    ]
    bins = []
    for lo, hi in [(0, 0.25), (0.25, 0.50), (0.50, 0.75), (0.75, 0.90)]:
        bins.append(
            {
                "lowerInclusive": lo,
                "upperExclusive": hi,
                "instances": sum(lo <= s < hi for s in below),
            }
        )
    if sum(x["instances"] for x in bins) != len(below):
        raise ValueError("Scores missing from bins")
    report.update(
        unprunedVoteReplay={
            "positiveCrops": len(positive),
            "sourceInstancesVerified": seen,
            "rawProposalsEvaluatedForOverlap": raw,
            "rawProposalsOverlappingAnySlidingTarget": cover,
            "rawProposalsOverlappingMultipleSlidingTargets": multi,
            "method": "Enumerate every raw proposal with score pruning disabled. Compute a frozen 72-tree vote for every proposal at IoU ≥ 0.50 to any sliding target. Each source instance retains its maximum vote across all these qualifying geometric overlaps.",
        },
        belowCutoffBestVote={
            "sourceInstances": len(below),
            "intervals": bins,
            "quantiles": describe(below),
            "quantileMethod": "linear interpolation over per-instance best votes",
        },
        nmsReview=explain_nms(ledger),
    )
    atomic_json(a.ledger, ledger, private=True)
    atomic_json(a.diagnosis, report)
    print(
        json.dumps(
            {
                k: report[k]
                for k in ("unprunedVoteReplay", "belowCutoffBestVote", "nmsReview")
            }
        ),
        flush=True,
    )


if __name__ == "__main__":
    main()
