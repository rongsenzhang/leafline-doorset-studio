"""Compare reference scoring with exact early rejection on every calibration candidate."""

import argparse
from pathlib import Path
from zipfile import ZipFile

import numpy as np

from run import (
    FEATURES,
    VoteBound,
    compiled,
    iter_proposals,
    native_trees,
    predict,
    prior_model,
    propose,
    split_index,
    vector,
    verify_archive,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("train", "index", "model"):
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    verify_archive(args.train, "train")
    model = prior_model(args)
    names = split_index(args.index)["calibration"]
    threshold = model["threshold"]
    bound = VoteBound(model["trees"], threshold)
    reference = compiled(model["trees"])
    native = native_trees(model["trees"])
    raw = survived = passing = 0

    def accepted(candidates, engine):
        if not candidates:
            return []
        data = np.asarray([c.features for c in candidates], dtype=np.float32).reshape(
            -1, len(FEATURES)
        )
        if engine == "reference":
            votes = predict(data, reference)
        else:
            votes = np.zeros(len(candidates))
            for tree in native:
                votes += tree.predict(data)[:, 1]
            votes /= len(native)
        return [(c.box, float(v)) for c, v in zip(candidates, votes) if v >= threshold]

    with ZipFile(args.train) as source:
        for name in names:
            geom, _, _ = vector.parse(source.read(name))
            all_candidates = propose(geom.lines)
            subset = list(iter_proposals(geom.lines, bound))
            baseline = accepted(all_candidates, "reference")
            if baseline != accepted(subset, "streaming"):
                raise ValueError(
                    "Different boxes, ordering or votes in an authorised calibration crop"
                )
            raw += len(all_candidates)
            survived += len(subset)
            passing += len(baseline)
    print(
        f"{len(names)} calibration crops; {raw} raw candidates, {survived} after conservative bounds, {passing} accepted; exact box/score/order parity."
    )


if __name__ == "__main__":
    main()
