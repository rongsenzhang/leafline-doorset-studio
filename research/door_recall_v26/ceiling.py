"""Count raw geometric proposals covering each held-out sliding label, without running a classifier."""

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from run import split_index, verify_archive, opened, vector, dump, SPLIT_SHA
from slider import iter_proposals


def score(args):
    path, name = args
    geometry, targets, _ = vector.parse(opened(path).read(name))
    remaining = [t.bounds for t in targets if t.kind == 2]
    total = len(remaining)
    if total:
        for c in iter_proposals(geometry.lines):
            remaining = [b for b in remaining if vector.iou(b, c.box) < 0.50]
            if not remaining:
                break
    return total, total - len(remaining)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("test", "index", "output"):
        parser.add_argument(key, type=Path)
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument(
        "--attach",
        type=Path,
        help="Attach the independent result to the corresponding finished benchmark JSON.",
    )
    args = parser.parse_args()
    idx = split_index(args.index)
    verify_archive(args.test, "test")
    support = covered = positive = 0
    with ProcessPoolExecutor(args.workers) as pool:
        for n, k in pool.map(
            score, ((str(args.test), name) for name in idx["test"]), chunksize=3
        ):
            support += n
            covered += k
            positive += int(n > 0)
    if support != 1990:
        raise ValueError("Expected the registered sliding-door denominator")
    result = {
        "splitSha256": SPLIT_SHA,
        "sourceSliding": support,
        "positiveCrops": positive,
        "withCandidate": covered,
        "withoutCandidate": support - covered,
        "definition": "Source sliding instances with at least one unscored proposal at box IoU ≥ 0.50. A raw proposal can overlap multiple annotations; this is an upper bound before one-to-one matching.",
    }
    dump(result, args.output)
    if args.attach:
        import json

        report = json.loads(args.attach.read_text())
        if (
            report["schema"] != "leafline.door-recall-benchmark.v26"
            or report["split"]["sha256"] != SPLIT_SHA
        ):
            raise ValueError("Expected the v2.6 frozen comparison")
        matched = report["enhanced"]["perClass"]["sliding"]["tp"]
        if not 0 <= matched <= covered:
            raise ValueError("Candidate upper bound violated")
        report["proposalAudit"] = {
            **result,
            "matchedAfterScoring": matched,
            "coveredButUnmatched": covered - matched,
        }
        dump(report, args.attach)
    print(result)


if __name__ == "__main__":
    main()
