"""Attribute every frozen v2.6 held-out sliding-door miss. Do not use these test results to fit a model."""

import argparse
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
import json
import os
from pathlib import Path
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "research/door_recall_v26"))
import run as v26  # noqa: E402
from slider import iter_proposals  # noqa: E402

MODEL_SHA = "fb812bf61a998beb3027a95aeddc606698a9a61598cb980f8597cb23ea6b5ec2"
STAGES = (
    "no_raw",
    "below_score",
    "suppressed_nms",
    "assignment_competition",
    "matched",
)
IOU = v26.vector.iou


def atomic_json(path, obj, private=False):
    path.parent.mkdir(exist_ok=True, parents=True)
    tmp = path.with_name(path.name + ".partial-" + str(os.getpid()))
    try:
        with tmp.open("x", encoding="utf-8") as stream:
            if private:
                os.fchmod(stream.fileno(), 0o600)
            json.dump(
                obj,
                stream,
                ensure_ascii=False,
                separators=(",", ":") if private else None,
                indent=None if private else 2,
                allow_nan=False,
            )
            stream.write("\n")
        os.replace(tmp, path)
    finally:
        tmp.unlink(missing_ok=True)


def stages(raw_witness, qualified, kept, matched):
    """The last reachable stage defines a mutually exclusive outcome for a ground-truth instance."""
    if matched is not None:
        return "matched"
    if kept:
        return "assignment_competition"
    if qualified:
        return "suppressed_nms"
    if raw_witness is not None:
        return "below_score"
    return "no_raw"


def replay_passes(boxes, scores, targets):
    """Replay score/coordinate rank, sliding-only NMS, and exact-target-order greedy box matching."""
    ranked = sorted(zip(boxes, scores), key=lambda z: (-z[1], tuple(z[0])))
    candidates = []
    kept = []
    for rid, (bounds, sc) in enumerate(ranked):
        b = tuple(bounds)
        blocker = next((i for i in kept if IOU(b, candidates[i]["box"]) > 0.40), None)
        overlaps = {idx: IOU(b, t.bounds) for idx, t in targets.items()}
        item = {
            "rank": rid,
            "box": b,
            "score": float(sc),
            "suppressedByRank": blocker,
            "overlaps": {i: q for i, q in overlaps.items() if q >= 0.5},
            "assignedTargetIndex": None,
        }
        candidates.append(item)
        if blocker is None:
            kept.append(rid)
    remaining = set(targets)
    for rid in kept:
        hits = candidates[rid]["overlaps"]
        eligible = [idx for idx in hits if idx in remaining]
        if eligible:
            winner = max(eligible, key=lambda i: (hits[i], -i))
            candidates[rid]["assignedTargetIndex"] = winner
            remaining.remove(winner)
    return candidates, kept


def process(args):
    path, name, model_path, negatives = args
    geometry, refs, _ = v26.vector.parse(v26.opened(path).read(name))
    targets = {i: t for i, t in enumerate(refs) if t.kind == 2}
    if bool(targets) == negatives:
        return None
    trees, cutoff, bound = v26.worker_model(model_path)
    if cutoff != 0.90:
        raise ValueError("Unexpected frozen threshold")
    boxes, scores = v26.passing_candidates(geometry.lines, trees, cutoff, bound)
    candidates, kept = replay_passes(boxes, scores, targets)
    expected = v26.sliders(boxes, np.asarray(scores), cutoff)
    if [tuple(c.box) for _, c in expected] != [candidates[i]["box"] for i in kept]:
        raise ValueError("NMS differs from frozen implementation")
    final_matched, _ = v26.match_slim(refs, [c for _, c in expected])
    assigned = {
        c["assignedTargetIndex"]
        for c in candidates
        if c["assignedTargetIndex"] is not None
    }
    if assigned != final_matched:
        raise ValueError("Assignment differs from frozen implementation")

    passed_by = {i: [c for c in candidates if i in c["overlaps"]] for i in targets}
    unknown = {i for i in targets if not passed_by[i]}
    raw_hits = {}
    # Passing boxes already prove raw coverage. Search unpruned proposals only for the remaining instances.
    # A raw proposal may support more than one source instance. Stop only once all remaining instances have a witness.
    if unknown:
        for raw_index, c in enumerate(iter_proposals(geometry.lines)):
            hits = {i: IOU(c.box, targets[i].bounds) for i in unknown}
            hits = {i: q for i, q in hits.items() if q >= 0.5}
            if not hits:
                continue
            x = np.array([c.features], dtype=np.float32)
            score = sum(float(t.predict(x)[0, 1]) for t in trees) / len(trees)
            if score >= cutoff:
                raise ValueError(
                    "Unpruned qualifying proposal absent from frozen acceptance stream"
                )
            for i, q in hits.items():
                raw_hits[i] = {
                    "source": "first unpruned overlap",
                    "index": raw_index,
                    "box": c.box,
                    "iou": q,
                    "score": score,
                }
            unknown.difference_update(hits)
            if not unknown:
                break

    ledger = []
    for i, t in targets.items():
        passed = passed_by[i]
        retained = [c for c in passed if c["suppressedByRank"] is None]
        credited = next(
            (c["rank"] for c in retained if c["assignedTargetIndex"] == i), None
        )
        raw = raw_hits.get(i)
        if passed:
            witness = passed[0]
            raw = {
                "source": "first score-ranked passing overlap",
                "rank": witness["rank"],
                "box": witness["box"],
                "iou": witness["overlaps"][i],
                "score": witness["score"],
            }
        ledger.append(
            {
                "crop": name,
                "targetIndex": i,
                "targetBox": t.bounds,
                "reason": stages(raw, passed, retained, credited),
                "stages": {
                    "rawOverlap": raw is not None,
                    "scorePass": bool(passed),
                    "nmsSurvivor": bool(retained),
                    "finallyMatched": credited is not None,
                },
                "rawWitness": raw,
                "passingRanks": [c["rank"] for c in passed],
                "retainedRanks": [c["rank"] for c in retained],
                "matchedRank": credited,
            }
        )
    return {
        "crop": name,
        "targets": ledger,
        "passing": candidates,
        "kept": kept,
        "final": [
            {
                "box": candidates[i]["box"],
                "score": candidates[i]["score"],
                "rank": i,
                "assignedTargetIndex": candidates[i]["assignedTargetIndex"],
            }
            for i in kept
        ],
    }


def diagnostic(paths, registered):
    hist = Counter(t["reason"] for crop in paths for t in crop["targets"])
    count = sum(hist.values())
    passed = count - hist["no_raw"] - hist["below_score"]
    retained = passed - hist["suppressed_nms"]
    matched = hist["matched"]
    audit = registered["proposalAudit"]
    if (count, len(paths), count - hist["no_raw"], matched) != (
        audit["sourceSliding"],
        audit["positiveCrops"],
        audit["withCandidate"],
        audit["matchedAfterScoring"],
    ):
        raise ValueError("Raw/accepted stages differ from the recorded v2.6 benchmark")
    all_c = [c for crop in paths for c in crop["passing"]]
    all_t = [t for crop in paths for t in crop["targets"]]

    def count_multi(collection):
        return sum(len(c["overlaps"]) > 1 for c in collection)

    return {
        "schema": "leafline.v26.sliding-miss-diagnosis.v1",
        "splitSha256": v26.SPLIT_SHA,
        "frozenModelSha256": MODEL_SHA,
        "fitDataUsedForDiagnosis": False,
        "testCrops": registered["split"]["test"],
        "slidingPositiveCrops": len(paths),
        "scoreCutoff": 0.90,
        "boxIoUMinimum": 0.50,
        "nmsOverlapStrictlyGreaterThan": 0.40,
        "stageCoverage": {
            "source": count,
            "rawOverlap": count - hist["no_raw"],
            "scorePass": passed,
            "nmsSurvivor": retained,
            "finallyMatched": matched,
        },
        "exclusiveOutcomes": {k: hist[k] for k in STAGES},
        "rawCoveredButMissed": sum(
            hist[k] for k in ["below_score", "suppressed_nms", "assignment_competition"]
        ),
        "missedTotal": count - matched,
        "competitionOnSlidingPositiveCrops": {
            "thresholdPassingBoxesCoveringMultipleSlidingTargets": count_multi(all_c),
            "nmsRetainedBoxesCoveringMultipleSlidingTargets": count_multi(
                c for c in all_c if c["suppressedByRank"] is None
            ),
            "targetsWithMultipleThresholdPassingOverlaps": sum(
                len(t["passingRanks"]) > 1 for t in all_t
            ),
            "targetsWithMultipleNmsRetainedOverlaps": sum(
                len(t["retainedRanks"]) > 1 for t in all_t
            ),
        },
        "scope": "One-to-one exact-type instance matching on the registered v2.6 held-out crops. The per-stage counts measure source instances. A raw or threshold-passing proposal may cover more than one instance.",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("test", "index", "model", "ledger", "output"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument(
        "--negatives-only",
        action="store_true",
        help="Separately write a private final-box map for crops with zero sliding ground truth, using the ledger path.",
    )
    a = parser.parse_args()
    if v26.cad.filehash(a.model) != MODEL_SHA:
        raise ValueError("Expected the original v2.6 fitted model")
    names = v26.split_index(a.index)["test"]
    v26.verify_archive(a.test, "test")
    registered = json.loads((ROOT / "site/data/door-recall-v26.json").read_bytes())
    paths = []
    with ProcessPoolExecutor(max_workers=a.workers) as pool:
        for out in pool.map(
            process,
            ((str(a.test), name, str(a.model), a.negatives_only) for name in names),
            chunksize=1,
        ):
            if out is not None:
                paths.append(out)
                if len(paths) % 150 == 0:
                    print("Processed", len(paths), "eligible crops", flush=True)
    private = {
        "schema": "leafline.private.v26.sliding-diagnosis.v1",
        "modelSha256": MODEL_SHA,
        "splitSha256": v26.SPLIT_SHA,
        "targetIndexBasis": "0-based index among all six door classes returned in source order by v2.6 vector.parse",
        "cropScope": "noSlidingGroundTruth" if a.negatives_only else "slidingPositive",
        "finalSlidingPredictions": {x["crop"]: x["final"] for x in paths},
    }
    if a.negatives_only:
        if len(paths) != len(names) - registered["proposalAudit"]["positiveCrops"]:
            raise ValueError("Negative crop denominator differs")
        atomic_json(a.ledger, private, private=True)
        return
    public = diagnostic(paths, registered)
    private.update(
        targets=[t for x in paths for t in x["targets"]],
        passingCandidates={x["crop"]: x["passing"] for x in paths},
    )
    atomic_json(a.ledger, private, private=True)
    atomic_json(a.output, public)
    print(json.dumps(public["exclusiveOutcomes"]), flush=True)


if __name__ == "__main__":
    main()
