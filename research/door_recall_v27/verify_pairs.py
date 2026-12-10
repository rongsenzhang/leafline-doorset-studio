"""Independently re-read the source SVGs and replay v2.7 paired matches using the frozen v2.6 matcher."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
import hashlib
import json
import math
from pathlib import Path

import numpy as np

from diagnose_v26 import MODEL_SHA, STAGES as REASONS, atomic_json, v26
from geometry import load_model, raw_candidates

VARIANTS = ("v26", "rescored", "v27")
KINDS = v26.vector.NAMES
GROUP_KEYS = (
    "labels",
    "matchedBefore",
    "afterRescore",
    "matchedFinal",
    "coveredByNewGeometry",
)


def require(ok, message):
    if not ok:
        raise ValueError(message)


@lru_cache(maxsize=1)
def inputs(ledger_path, map_path, geom_path):
    ledger = json.loads(Path(ledger_path).read_bytes())
    frozen = json.loads(Path(map_path).read_bytes())
    by_crop = defaultdict(dict)
    for t in ledger["targets"]:
        rows = by_crop[t["crop"]]
        require(
            t["targetIndex"] not in rows,
            "Duplicate ground-truth identity in private ledger",
        )
        rows[t["targetIndex"]] = t
    return by_crop, frozen["finalSlidingPredictions"], load_model(Path(geom_path))


def valid_prediction(row, stage):
    require(isinstance(row, list) and len(row) == 4, "Invalid cached prediction row")
    kind, box, score, code = row
    require(
        type(kind) is int
        and 0 <= kind < 6
        and len(box) == 4
        and all(isinstance(x, (int, float)) and math.isfinite(x) for x in box)
        and box[2] > box[0]
        and box[3] > box[1]
        and math.isfinite(score),
        "Malformed box, class or score",
    )
    allowed = (
        (kind in (0, 1) and code == "swing" or kind == 2 and code == "original")
        if stage == 0
        else (kind == 2 and code == ("rescored" if stage == 1 else "geometry"))
    )
    require(allowed, "A prediction appeared under the wrong model stage")
    return v26.vector.Candidate(kind, tuple(box), (), ())


def check_crop(job):
    archive, name, cache, ledger_path, pred_path, geom_path = job
    ledger, original, geom_model = inputs(ledger_path, pred_path, geom_path)
    cached = json.loads(Path(cache).read_bytes())
    require(cached["crop"] == name, "Wrong crop identity inside cache")
    geo, source, labelled = v26.vector.parse(v26.opened(archive).read(name))
    require(labelled, "Registered crop lacks source annotation")
    require(
        cached["truth"] == [[t.kind, list(t.bounds)] for t in source],
        "Cached truth differs from raw archive",
    )
    slide = {i: t for i, t in enumerate(source) if t.kind == 2}
    private = ledger.get(name, {})
    require(
        set(private) == set(slide), "Ground-truth index set differs from source archive"
    )
    for i, t in slide.items():
        require(
            private[i]["targetBox"] == list(t.bounds),
            "Private ledger box differs from the source",
        )
        require(private[i]["reason"] in REASONS, "Unrecognised v2.6 diagnosis")
    groups = cached["predictions"]
    require(len(groups) == 3, "Exactly three cumulative stages are required")
    base_sliders = [(p[1], p[2]) for p in groups[0] if p[0] == 2]
    require(
        base_sliders == [(p["box"], p["score"]) for p in original[name]],
        "Baseline sliding boxes/votes differ from separate v2.6 inference",
    )
    raw = raw_candidates(geo.lines, geom_model) if slide else []
    supported = {
        i
        for i, t in slide.items()
        if any(v26.vector.iou(t.bounds, b) >= 0.5 for b, _ in raw)
    }
    require(
        cached["coveredByNewGeometry"] == sorted(supported),
        "Raw geometry coverage differs on original-coordinate replay",
    )
    cumulative, hits, mats = [], [], []
    for stage, rows in enumerate(groups):
        cumulative.extend(valid_prediction(p, stage) for p in rows)
        captured, counts = v26.match_slim(source, cumulative)
        hits.append(captured)
        mats.append(counts)
    require(
        hits[0] <= hits[1] <= hits[2], "Frozen earlier matches lost during stage append"
    )
    part = {r: Counter(dict.fromkeys(GROUP_KEYS, 0)) for r in REASONS}
    for i in slide:
        reason = private[i]["reason"]
        require(
            (reason == "matched") == (i in hits[0]),
            "Baseline truth match contradicts private diagnosis",
        )
        part[reason].update(
            dict(
                zip(
                    GROUP_KEYS,
                    (
                        1,
                        int(i in hits[0]),
                        int(i in hits[1]),
                        int(i in hits[2]),
                        int(i in supported),
                    ),
                    strict=True,
                )
            )
        )
    changed = [
        len(hits[2] - hits[0]),
        len(hits[0] - hits[2]),
        len(hits[0] & hits[2]),
        len(source) - len(hits[0] | hits[2]),
    ]
    num = [int(m[:, :2].sum()) for m in mats]
    neg = [(1, bool(n), n) if not source else (0, False, 0) for n in num]
    crops = [
        len(hits[2]) > len(hits[0]),
        len(hits[2]) < len(hits[0]),
        len(hits[2]) == len(hits[0]),
        mats[2][:, 1].sum() > mats[0][:, 1].sum(),
        not source and num[0] == 0 and num[2] > 0,
    ]
    return (
        mats,
        np.asarray(neg, dtype=int),
        part,
        np.asarray(changed),
        np.asarray(crops, dtype=int),
        len(source),
        len(slide),
        v26.cad.prefix(name),
    )


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for k in (
        "test",
        "index",
        "ledger",
        "v26_predictions",
        "geometry",
        "cache",
        "report",
    ):
        cli.add_argument("--" + k.replace("_", "-"), dest=k, type=Path, required=True)
    cli.add_argument("--workers", type=int, default=4)
    cli.add_argument(
        "--receipt", type=Path, help="Optional aggregate independent replay receipt"
    )
    a = cli.parse_args()
    names = v26.split_index(a.index)["test"]
    v26.verify_archive(a.test, "test")
    report = json.loads(a.report.read_bytes())
    require(
        report["archiveSha256"]["test"] == v26.cad.ARCHIVES["test"]
        and report["splitSha256"] == v26.SPLIT_SHA,
        "Unregistered report or archive",
    )
    require(
        report["modelSha256"]["v26"] == MODEL_SHA
        and v26.cad.filehash(a.geometry) == report["modelSha256"]["geometry"],
        "Wrong model hashes",
    )
    private = json.loads(a.ledger.read_bytes())
    frozen = json.loads(a.v26_predictions.read_bytes())
    for d in (private, frozen):
        require(
            d["modelSha256"] == MODEL_SHA and d["splitSha256"] == v26.SPLIT_SHA,
            "Wrong private ledger revision",
        )
    require(
        private["cropScope"] == "slidingPositive"
        and frozen["cropScope"] == "allRegisteredTestCrops",
        "Unexpected private file scopes",
    )
    require(
        set(frozen["finalSlidingPredictions"]) == set(names),
        "Baseline boxes do not cover the entire held-out set",
    )
    hashes = [report["modelSha256"][k] for k in ("v26", "rescore", "geometry")]
    run_key = hashlib.sha256(
        json.dumps(
            [hashes, report["sourceSha256"], v26.SPLIT_SHA], sort_keys=True
        ).encode()
    ).hexdigest()
    path = a.cache / run_key
    paths = {
        n: path / (hashlib.sha256(n.encode()).hexdigest() + ".json") for n in names
    }
    require(
        set(paths.values()) == set(path.glob("*.json")),
        "Expected the complete run-keyed cache directory",
    )
    n = np.zeros((3, 6, 3), dtype=np.int64)
    negatives = np.zeros((3, 3), dtype=np.int64)
    cohorts = {r: Counter(dict.fromkeys(GROUP_KEYS, 0)) for r in REASONS}
    paired = np.zeros(4, dtype=int)
    crops = np.zeros(5, dtype=int)
    by_group = defaultdict(lambda: np.zeros((2, 3), dtype=np.int64))
    src_count = slide_count = 0
    jobs = (
        (
            str(a.test),
            name,
            str(paths[name]),
            str(a.ledger),
            str(a.v26_predictions),
            str(a.geometry),
        )
        for name in names
    )
    with ProcessPoolExecutor(max_workers=a.workers) as pool:
        for mats, neg, group, delta, files, total, sliders, prefix in pool.map(
            check_crop, jobs, chunksize=6
        ):
            n += mats
            negatives += neg
            paired += delta
            crops += files
            src_count += total
            slide_count += sliders
            by_group[prefix] += [mats[0].sum(axis=0), mats[2].sum(axis=0)]
            for reason, values in group.items():
                cohorts[reason].update(values)
    require(
        slide_count == len(private["targets"]),
        "Private ledger has orphan target entries",
    )
    matrices = {
        stage: v26.summary(mats, list(map(int, nr)))
        for stage, mats, nr in zip(VARIANTS, n, negatives, strict=True)
    }
    for s in VARIANTS:
        require(matrices[s] == report["stages"][s], "Stage totals disagree for " + s)
    require(
        all(cohorts[r] == report["cohorts"][r] for r in REASONS),
        "Old failure cohorts disagree",
    )
    require(
        dict(
            zip(
                ("gained", "lost", "retained", "stillMissed"),
                map(int, paired),
                strict=True,
            )
        )
        == report["paired"],
        "Pair identity totals disagree",
    )
    require(
        dict(
            zip(
                (
                    "moreMatches",
                    "fewerMatches",
                    "sameMatches",
                    "anyExtraFalseBox",
                    "newlyAlarmedDoorFree",
                ),
                map(int, crops),
                strict=True,
            )
        )
        == report["crops"],
        "Crop totals disagree",
    )
    group_arr = np.array([by_group[k] for k in sorted(by_group)])
    rng = np.random.default_rng(2701)
    delta = []
    for _ in range(1000):
        tp, fp, fn = (
            group_arr[rng.integers(len(group_arr), size=len(group_arr))].sum(axis=0).T
        )
        delta.append(np.diff(tp / (tp + fn))[0])
    require(
        np.percentile(delta, [2.5, 97.5]).round(6).tolist() == report["recallDelta95"],
        "Grouped paired recall interval differs",
    )
    result = {
        "schema": "leafline.v27.independent-pair-verification.v1",
        "testArchiveSha256": v26.cad.ARCHIVES["test"],
        "splitSha256": v26.SPLIT_SHA,
        "runKey": run_key,
        "v27ReportSha256": v26.cad.filehash(a.report),
        "rawSourceCrops": len(names),
        "sourceInstances": src_count,
        "slidingSourceInstances": slide_count,
        "replayedCounts": {
            stage: {
                name: {term: row[term] for term in ("tp", "fp", "fn")}
                for name, row in [
                    ("allDoorTypes", values["micro"]),
                    ("sliding", values["perClass"]["sliding"]),
                ]
            }
            for stage, values in matrices.items()
        },
        "cohortGainsByStage": {
            reason: {
                "v26SourceInstances": int(row["labels"]),
                "gainedAtRescore": int(row["afterRescore"] - row["matchedBefore"]),
                "gainedAtAddedGeometry": int(row["matchedFinal"] - row["afterRescore"]),
            }
            for reason, row in cohorts.items()
        },
        "verifiedMetrics": [
            "three cumulative stage micro and six class TP/FP/FN and rates",
            "exact cached/source target identities",
            "ordered v2.6 sliding box and vote on each crop",
            "door-free false alarms",
            "per-target v2.6 reason vs recovered matches",
            "raw new-geometry coverage on original positive crops",
            "paired gains/losses",
            "crop-level counts",
            "filename-group paired bootstrap",
        ],
        "recoveredByFrozenV26Reason": {
            r: int(v["matchedFinal"] - v["matchedBefore"]) for r, v in cohorts.items()
        },
    }
    if a.receipt:
        atomic_json(a.receipt, result)
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
