"""Independently match all three frozen stages on the complete calibration split and publish only totals."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import numpy as np

from benchmark import detect, models, v26

STAGES = ["v26", "rescored", "geometry"]
MODEL_HASH = "f9167df2be9106511615c7595938936978986024cc190b66069f96c89e7c38de"


def score_calibration_crop(job):
    train, member, paths = job
    geom, targets, _ = v26.vector.parse(v26.opened(train).read(member))
    changes, _ = detect(geom, models(*paths))
    kept = []
    rows = []
    for extra in changes:
        kept.extend(v26.vector.Candidate(k, b, (), ()) for k, b, _, _ in extra)
        _, metrics = v26.match_slim(targets, kept)
        rows.append(
            [
                *metrics[2],
                *metrics.sum(axis=0),
                int(not targets and bool(kept)),
                len(kept) if not targets else 0,
                int(not targets and any(c.kind == 2 for c in kept)),
                sum(c.kind == 2 for c in kept) if not targets else 0,
            ]
        )
    return rows, int(not targets)


def counts(values):
    tp, fp, fn = map(int, values)
    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "precision": tp / (tp + fp) if tp + fp else None,
        "recall": tp / (tp + fn) if tp + fn else None,
        "f1": 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("train", "index", "v26", "rescore", "geometry", "standalone", "output"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    v26.verify_archive(args.train, "train")
    hashes = {
        k: sha256(getattr(args, k).read_bytes()).hexdigest()
        for k in ("v26", "rescore", "geometry")
    }
    if hashes["geometry"] != MODEL_HASH:
        raise ValueError("Expected frozen geometry model")
    index = v26.split_index(args.index)
    paths = tuple(str(p) for p in (args.v26, args.rescore, args.geometry))
    stats = np.zeros((3, 10), dtype=int)
    negative = 0
    with ProcessPoolExecutor(args.workers) as pool:
        for row, is_negative in pool.map(
            score_calibration_crop,
            ((str(args.train), n, paths) for n in index["calibration"]),
            chunksize=1,
        ):
            stats += row
            negative += is_negative
    report = json.loads(args.standalone.read_text())
    stages = {}
    for label, s in zip(STAGES, stats, strict=True):
        stages[label] = {
            "sliding": counts(s[:3]),
            "allDoors": counts(s[3:6]),
            "doorNegativeCropsFlagged": int(s[6]),
            "proposalsOnDoorNegative": int(s[7]),
            "doorNegativeCropsWithSliding": int(s[8]),
            "slidingProposalsOnDoorNegative": int(s[9]),
        }
    if (
        any(
            report["baseline"][k] != stages["v26"]["sliding"][k]
            for k in ("tp", "fp", "fn")
        )
        or report["doorNegativeCrops"] != negative
        or report["crops"] != len(index["calibration"])
    ):
        raise ValueError("Independent base or cohort differs")
    # Explicit fields keep the public artefact free of filenames, parameters and per-instance coordinates.
    summary = {
        "schema": "leafline.door-geometry-calibration.v27",
        "splitSha256": v26.SPLIT_SHA,
        "modelSha256": hashes,
        "partition": "calibration",
        "crops": report["crops"],
        "doorNegativeCrops": negative,
        "fit": report["fit"],
        "oldProposalMissing": report["oldProposalMissing"],
        "nowWithRawProposal": report["nowWithRawProposal"],
        "rawProposals": report["rawProposals"],
        "baseline": report["baseline"],
        "selected": report["selected"],
        "operatingPoints": report["operatingPoints"],
        "integratedStages": stages,
    }
    v26.dump(summary, args.output)
    print(json.dumps(stages, indent=2))


if __name__ == "__main__":
    main()
