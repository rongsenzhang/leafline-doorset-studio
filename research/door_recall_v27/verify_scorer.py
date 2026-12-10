"""Check both public scorer branches against unsieved enumeration on every calibration crop."""

import argparse
from itertools import islice
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import scorer


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("train", "index", "v26", "rescue"):
        p.add_argument(key, type=Path)
    a = p.parse_args()
    scorer.v26.verify_archive(a.train, "train")
    names = scorer.v26.split_index(a.index)["calibration"]
    model = scorer.load_models(a.v26, a.rescue)
    old, union, new, threshold = model
    orig_threshold = 0.90
    nold = nrescue = raw = 0
    with ZipFile(a.train) as source:
        for name in names:
            geom, _, _ = scorer.v26.vector.parse(source.read(name))
            drawing = scorer.LocalLines(geom.lines)

            def replay(bound):
                boxes = []
                oldvote = []
                rank = []
                examined = 0
                candidates = scorer.iter_proposals(geom.lines, bound)
                while batch := list(islice(candidates, 4096)):
                    examined += len(batch)
                    scores = scorer.vote([c.features for c in batch], old)
                    for i in np.flatnonzero(scores >= scorer.GATE):
                        c = batch[i]
                        boxes.append(c.box)
                        oldvote.append(scores[i])
                        rank.append(scorer.describe(c, drawing))
                base = scorer.keep(boxes, np.asarray(oldvote), orig_threshold)
                original = [
                    (float(score), candidate.box)
                    for score, candidate in scorer.v26.sliders(
                        boxes, np.asarray(oldvote), orig_threshold
                    )
                ]
                if base != original:
                    raise ValueError(
                        "Protected sliding outputs differ from the frozen v2.6 ranking"
                    )
                rescue = scorer.keep(boxes, scorer.vote(rank, new), threshold, base)
                return (base, rescue), examined

            reference, n = replay(None)
            bounded, _ = replay(union)
            actual = scorer.score_existing(geom.lines, model)
            if not reference == bounded == actual:
                raise ValueError(
                    "Different scores, coordinates, or ordering on a calibration crop"
                )
            nold += len(reference[0])
            nrescue += len(reference[1])
            raw += n
    print(
        f"{len(names)} calibration crops, {raw} raw boxes, {nold} protected outputs and {nrescue} additions. Identical ranks, boxes and scores in reference, forced-bound and public API runs."
    )


if __name__ == "__main__":
    main()
