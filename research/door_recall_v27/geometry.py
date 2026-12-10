"""Detect fitted sliding-door line configurations using only anonymous numeric segment endpoints."""

import json
from pathlib import Path
import numpy as np
from scipy.spatial import cKDTree

SCHEMA = "leafline.private-slide-templates.v27"


def normalise_shape(lines):
    """Canonicalise a labelled fit instance under translation, rotation, reflection and scale."""
    edges = np.asarray(lines, dtype=float).reshape((-1, 2, 2))
    sizes = np.linalg.norm(edges[:, 1] - edges[:, 0], axis=1)
    length = float(sizes.max())
    if len(edges) < 3 or length < 0.6:
        return None
    variants = []
    for a, b in edges[np.isclose(sizes, length, rtol=0.003, atol=0.001)]:
        for p, q in [(a, b), (b, a)]:
            unit = (q - p) / np.linalg.norm(q - p)
            off = edges - p
            x = off @ unit / length
            y = off @ np.array([-unit[1], unit[0]]) / length
            for sign in (-1, 1):
                data = np.stack((x, y * sign), axis=2)
                records = []
                for pair in data:
                    # Endpoint order is immaterial. Geometry is quantised only to group templates.
                    points = sorted(tuple(float(v) for v in point) for point in pair)
                    row = tuple(v for point in points for v in point)
                    rev = (row[2], row[3], row[0], row[1])

                    def order(z):
                        return tuple(round(v / 0.018) for v in z)

                    row = min((row, rev), key=order)
                    records.append((order(row), row))
                records = sorted(set(records))
                signature = tuple(pair[0] for pair in records)
                variants.append((signature, tuple(pair[1] for pair in records)))
    signature, values = min(variants)
    return signature, values, length


def load_model(path):
    data = json.loads(Path(path).read_text()) if not isinstance(path, dict) else path
    if data.get("schema") != SCHEMA or not 0 <= data.get("cutoff", -1) <= 1:
        raise ValueError("Invalid private slide-template model")
    return data


def raw_candidates(lines, model):
    """Return deduplicated (source box, score) proposals. No label or ID is accepted."""
    if len(lines) < 3:
        return []
    edges = np.asarray(lines, dtype=float).reshape((-1, 2, 2))
    lengths = np.linalg.norm(edges[:, 1] - edges[:, 0], axis=1)
    edges = edges[lengths > 0.002]
    if len(edges) < 3:
        return []
    # Include both endpoint orders. The geometric query is invariant to the SVG drawing order.
    records = np.concatenate([edges, edges[:, ::-1]], axis=0).reshape((-1, 4))
    tree = cKDTree(records)
    starts = records[:, :2]
    directions = records[:, 2:] - starts
    sizes = np.linalg.norm(directions, axis=1)
    perps = np.column_stack([-directions[:, 1], directions[:, 0]])
    proposals = {}
    for template in model["templates"]:
        shape = np.asarray(template["shape"], dtype=float).reshape((-1, 2, 2))
        relative_lengths = np.linalg.norm(shape[:, 1] - shape[:, 0], axis=1)
        anchors = np.flatnonzero(
            (sizes >= max(0.55, template["shortest"] * 0.66))
            & (sizes <= template["longest"] * 1.5)
        )
        if not anchors.size:
            continue
        # Small caps alone frequently occur in other symbols. Require two separated supporting
        # lines beside the anchor before checking the entire constellation.
        midpoints = shape.mean(axis=1)
        anchor_id = int(
            np.argmin(
                np.linalg.norm(midpoints - [0.5, 0], axis=1) + abs(relative_lengths - 1)
            )
        )
        first = max(
            (i for i in range(len(shape)) if i != anchor_id),
            key=lambda i: np.linalg.norm(midpoints[i] - [0.5, 0])
            + 0.35 * relative_lengths[i],
        )
        second = max(
            (i for i in range(len(shape)) if i not in [anchor_id, first]),
            key=lambda i: np.linalg.norm(midpoints[i] - midpoints[first])
            + 0.25 * relative_lengths[i],
        )
        for sign in [-1, 1]:
            ids = anchors

            def transform(row):
                return np.stack(
                    [
                        starts[ids] + p[0] * directions[ids] + sign * p[1] * perps[ids]
                        for p in row
                    ],
                    axis=1,
                )

            for witness in [first, second]:
                projected = transform(shape[witness]).reshape((-1, 4))
                dist, _ = tree.query(
                    projected,
                    p=np.inf,
                    distance_upper_bound=0.016 * sizes[ids].max() + 0.008,
                )
                ids = ids[dist <= 0.016 * sizes[ids] + 0.007]
                if not len(ids):
                    break
            if not len(ids):
                continue
            expected = np.stack([transform(row) for row in shape], axis=1)
            dist, nearest = tree.query(
                expected.reshape((-1, 4)),
                p=np.inf,
                distance_upper_bound=0.016 * sizes[ids].max() + 0.008,
            )
            dist = dist.reshape((len(ids), len(shape))) / sizes[ids, None]
            nearest = nearest.reshape((len(ids), len(shape))) % len(edges)
            for i in range(len(ids)):
                ok = dist[i] <= 0.016 + 0.007 / sizes[ids[i]]
                distinct = len(set(nearest[i, ok]))
                coverage = distinct / len(shape)
                if coverage < 0.68 or distinct < 3:
                    continue
                points = expected[i].reshape((-1, 2))
                low, high = points.min(axis=0), points.max(axis=0)
                if min(high - low) < 0.008:
                    continue
                bounds = (*low, *high)
                fidelity = max(0.0, 1.0 - float(np.mean(dist[i, ok])) / 0.020)
                # Repeated fit shapes have stronger evidence of reproducibility; no class metadata at inference.
                complexity = min(1.0, (distinct - 2) / 6)
                score = round(
                    0.68 * coverage
                    + 0.16 * fidelity
                    + 0.12 * complexity
                    + 0.04 * min(1.0, template["observations"] / 3),
                    7,
                )
                signature = tuple(round(float(v), 2) for v in bounds)
                if signature not in proposals or proposals[signature][1] < score:
                    proposals[signature] = (tuple(float(v) for v in bounds), score)
    return list(proposals.values())


def selects(raw, model):
    return [(b, s) for b, s in raw if s >= model["cutoff"]]


def passing_candidates(lines, model):
    return selects(raw_candidates(lines, model), model)


def select_candidates(raw, model):
    """Threshold a cached raw scan and adapt to the benchmark's (score, box) protocol."""
    return [(score, box) for box, score in selects(raw, model)]
