"""Verify positive/complement private prediction maps and export every frozen sliding prediction."""

import argparse
import json
from pathlib import Path

from diagnose_v26 import MODEL_SHA, ROOT, atomic_json, v26


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for arg in ("index", "positive", "complement", "output"):
        cli.add_argument(arg, type=Path)
    args = cli.parse_args()
    members = v26.split_index(args.index)["test"]
    maps = []
    for path, scope in [
        (args.positive, "slidingPositive"),
        (args.complement, "noSlidingGroundTruth"),
    ]:
        ledger = json.loads(path.read_bytes())
        if (
            ledger["splitSha256"] != v26.SPLIT_SHA
            or ledger["modelSha256"] != MODEL_SHA
            or ledger["cropScope"] != scope
        ):
            raise ValueError(
                "Private files belong to different revisions or split scopes"
            )
        maps.append(ledger["finalSlidingPredictions"])
    positive, complement = maps
    if set(positive) & set(complement) or set(positive) | set(complement) != set(
        members
    ):
        raise ValueError(
            "The two private maps must cover disjoint, exhaustive test crops"
        )
    merged = positive | complement
    count = sum(len(rows) for rows in merged.values())
    matched = sum(
        p["assignedTargetIndex"] is not None for preds in merged.values() for p in preds
    )
    previous = json.loads((ROOT / "site/data/door-recall-v26.json").read_bytes())[
        "enhanced"
    ]["perClass"]["sliding"]
    if matched != previous["tp"] or count - matched != previous["fp"]:
        raise ValueError(
            "Full prediction map does not exactly reproduce the frozen totals"
        )
    atomic_json(
        args.output,
        {
            "schema": "leafline.private.v26.sliding-predictions.v1",
            "splitSha256": v26.SPLIT_SHA,
            "modelSha256": MODEL_SHA,
            "cropScope": "allRegisteredTestCrops",
            "finalSlidingPredictions": {crop: merged[crop] for crop in members},
        },
        private=True,
    )
    print(
        f"Verified {len(merged)} crops and {count} final sliding boxes ({matched} TP, {count-matched} FP)."
    )


if __name__ == "__main__":
    main()
