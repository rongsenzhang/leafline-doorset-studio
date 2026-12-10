"""Calibrate the optional template additions on the complete validation partition."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
import json
from pathlib import Path
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "door_recall_v26"))
import run as v26
from geometry import load_model, raw_candidates

GRID = [
    0.65,
    0.70,
    0.75,
    0.80,
    0.82,
    0.84,
    0.86,
    0.88,
    0.90,
    0.92,
    0.94,
    0.95,
    0.96,
    0.97,
    0.98,
    0.99,
    0.995,
    1.0,
]
RULE = "Maximise combined sliding F1 with combined precision >= 0.80 and a positive TP gain. Break ties by higher precision, then higher cutoff. Frozen v2.6 predictions take priority."


@lru_cache(maxsize=1)
def template_model(path):
    return load_model(path)


def cal_row(args):
    archive, name, template_path, original_path = args
    geo, targets, _ = v26.vector.parse(v26.opened(archive).read(name))
    slide = [t for t in targets if t.kind == 2]
    not_covered = set(range(len(slide)))
    if not_covered:
        for c in v26.iter_proposals(geo.lines):
            not_covered = {
                i for i in not_covered if v26.vector.iou(slide[i].bounds, c.box) < 0.5
            }
            if not not_covered:
                break
    native, cut, bound = v26.worker_model(original_path)
    old_boxes, old_scores = v26.passing_candidates(geo.lines, native, cut, bound)
    old = [c for _, c in v26.sliders(old_boxes, np.asarray(old_scores), cut)]
    raw = raw_candidates(geo.lines, template_model(template_path))
    output = []
    for b, s in sorted(raw, key=lambda pair: (-pair[1], pair[0])):
        if any(v26.vector.iou(b, c.box) > 0.40 for c in old) or any(
            v26.vector.iou(b, c.box) > 0.40 for c, _ in output
        ):
            continue
        output.append((v26.vector.Candidate(2, b, (), ()), s))
    counts = {}
    for cutoff in [2.0, *GRID]:
        predicted = old + [p for p, s in output if s >= cutoff]
        matched, metrics = v26.match_slim(slide, predicted)
        counts[cutoff] = [
            *map(int, metrics[2]),
            len(matched & not_covered),
            len(predicted) - len(old) if not targets else 0,
        ]
    raw_new = sum(
        any(v26.vector.iou(slide[i].bounds, b) >= 0.5 for b, s in raw)
        for i in not_covered
    )
    return counts, len(not_covered), raw_new, len(raw), int(not targets)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for k in ("train", "index", "original_model", "fit_model", "output", "report"):
        parser.add_argument(k, type=Path)
    parser.add_argument("--workers", type=int, default=4)
    args = parser.parse_args()
    v26.verify_archive(args.train, "train")
    index = v26.split_index(args.index)
    rows = [
        (str(args.train), n, str(args.fit_model), str(args.original_model))
        for n in index["calibration"]
    ]
    counts = {t: np.zeros(5, dtype=int) for t in [2.0, *GRID]}
    missing = gained = raw = empty = 0
    with ProcessPoolExecutor(args.workers) as pool:
        for per, old_missing, new_raw, total, negative in pool.map(
            cal_row, rows, chunksize=1
        ):
            for t, m in per.items():
                counts[t] += m
            missing += old_missing
            gained += new_raw
            raw += total
            empty += negative
    table = []
    for t, values in counts.items():
        tp, fp, fn, raw_missing, neg_fp = map(int, values)
        prec = tp / (tp + fp) if tp + fp else 0.0
        f1 = 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else 0.0
        table.append(
            dict(
                threshold=t,
                tp=tp,
                fp=fp,
                fn=fn,
                precision=prec,
                f1=f1,
                oldNoCandidateMatched=raw_missing,
                extraFPOnDoorNegative=neg_fp,
            )
        )
    eligible = [
        r
        for r in table
        if r["threshold"] <= 1 and r["tp"] > table[0]["tp"] and r["precision"] >= 0.8
    ]
    if not eligible:
        raise ValueError(
            "No incremental operating point met the calibration requirements"
        )
    best = max(eligible, key=lambda r: (r["f1"], r["precision"], r["threshold"]))
    model = load_model(args.fit_model)
    model["cutoff"] = best["threshold"]
    model["selectionRule"] = RULE
    report = dict(
        fit=model["fit"],
        crops=len(rows),
        doorNegativeCrops=empty,
        oldProposalMissing=missing,
        nowWithRawProposal=gained,
        rawProposals=raw,
        baseline=table[0],
        selected=best,
        operatingPoints=table[1:],
    )
    v26.dump(model, args.output)
    v26.dump(report, args.report)
    print(
        json.dumps(
            {k: v for k, v in report.items() if k != "operatingPoints"}, indent=2
        )
    )


if __name__ == "__main__":
    main()
