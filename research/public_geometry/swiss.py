"""Site-held-out subtype classification from anonymised opening polygons, with no site/label features."""

import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import re
import sqlite3

NAMES = ("DOOR", "ENTRANCE_DOOR", "WINDOW")
NUM = re.compile(r"[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?", re.I)
SITE_SALT = "leafline-swiss-site-v1/"
FEATURES = (
    ("length_m", 0.10, 80),
    ("thickness_m", 0.02, 50),
    ("rectangular_fill", 0.05, 20),
)
DATASET = "https://zenodo.org/records/7788422"


def fold(site):
    return (
        int.from_bytes(hashlib.sha256((SITE_SALT + site).encode()).digest()[:8], "big")
        % 5
    )


def shape(wkt):
    """Reference frame follows the longest exterior segment. No class, ID, elevation or height input."""
    rings = re.fullmatch(r"POLYGON\s*\(\s*\((.+)\)\s*\)", wkt)
    if not rings:
        raise ValueError("Unsupported opening WKT")
    points = []
    area = 0.0
    for i, ring in enumerate(re.split(r"\)\s*,\s*\(", rings[1])):
        numbers = [float(n) for n in NUM.findall(ring)]
        if len(numbers) % 2:
            raise ValueError("Odd coordinate count")
        xy = list(zip(numbers[::2], numbers[1::2]))
        if len(xy) < 4 or xy[0] != xy[-1]:
            raise ValueError("Invalid polygon ring")
        ring_area = abs(
            sum(x * y2 - y * x2 for (x, y), (x2, y2) in zip(xy, xy[1:])) / 2
        )
        area += (-1 if i else 1) * ring_area
        if not i:
            points = xy[:-1]
    edges = [
        (x2 - x, y2 - y) for (x, y), (x2, y2) in zip(points, points[1:] + points[:1])
    ]
    dx, dy = max(edges, key=lambda p: p[0] * p[0] + p[1] * p[1])
    norm = math.hypot(dx, dy)
    if norm == 0:
        return (0, 0, 0)
    dx /= norm
    dy /= norm
    px = [x * dx + y * dy for x, y in points]
    py = [-x * dy + y * dx for x, y in points]
    a, b = sorted([max(px) - min(px), max(py) - min(py)], reverse=True)
    return a, b, min(1, max(0, area / (a * b))) if a * b > 0 else 0


def bins(wkt):
    return tuple(
        min(max_bucket, max(0, math.floor(value / size + 1e-7)))
        for value, (_, size, max_bucket) in zip(shape(wkt), FEATURES)
    )


def report(confusion):
    total = sum(sum(row) for row in confusion)
    metrics = {}
    for i, name in enumerate(NAMES):
        tp = confusion[i][i]
        actual = sum(confusion[i])
        predicted = sum(row[i] for row in confusion)
        metrics[name] = {
            "support": actual,
            "predicted": predicted,
            "recall": round(tp / actual, 5) if actual else None,
            "precision": round(tp / predicted, 5) if predicted else None,
            "f1": round(2 * tp / (actual + predicted), 5)
            if actual + predicted
            else None,
        }
    return {
        "matrix": confusion,
        "accuracy": round(sum(row[i] for i, row in enumerate(confusion)) / total, 5),
        "macroF1": round(sum(m["f1"] or 0 for m in metrics.values()) / len(NAMES), 5),
        "perClass": metrics,
    }


def run(path):
    rows = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    groups = [Counter() for _ in NAMES]
    holdout = [Counter() for _ in NAMES]
    train_sites = set()
    test_sites = set()
    for site, subtype, wkt in rows.execute(
        "SELECT site_id,entity_subtype,geometry FROM geometries WHERE entity_type='opening'"
    ):
        y = NAMES.index(subtype)
        test = fold(site) == 0
        (test_sites if test else train_sites).add(site)
        (holdout if test else groups)[y][bins(wkt)] += 1
    # A separate SQL aggregation verifies the split denominators without reading polygon geometry.
    reference = [Counter(), Counter()]
    for site, subtype, count in rows.execute(
        "SELECT site_id,entity_subtype,COUNT(*) FROM geometries WHERE entity_type='opening' GROUP BY site_id,entity_subtype"
    ):
        reference[int(fold(site) == 0)][subtype] += count
    for split, observed in zip(reference, (groups, holdout)):
        if any(
            split[name] != sum(observed[i].values()) for i, name in enumerate(NAMES)
        ):
            raise ValueError(
                "SQL subtype totals disagree with the polygon scoring denominators"
            )
    rows.close()
    counts = [sum(g.values()) for g in groups]
    n = sum(counts)
    marginals = [[Counter() for _ in FEATURES] for _ in NAMES]
    for y, g in enumerate(groups):
        for features, weight in g.items():
            for j, v in enumerate(features):
                marginals[y][j][v] += weight
    baseline = max(range(3), key=counts.__getitem__)
    null = [[0] * 3 for _ in NAMES]
    matrix = [[0] * 3 for _ in NAMES]
    decisions = {}
    for y, g in enumerate(holdout):
        for values, weight in g.items():
            if values not in decisions:
                scores = [
                    math.log(counts[c] / n)
                    + sum(
                        math.log(
                            (marginals[c][j][v] + 1) / (counts[c] + FEATURES[j][2] + 1)
                        )
                        for j, v in enumerate(values)
                    )
                    for c in range(3)
                ]
                decisions[values] = max(range(3), key=scores.__getitem__)
            matrix[y][decisions[values]] += weight
            null[y][baseline] += weight
    total = n + sum(sum(g.values()) for g in holdout)
    if total != 714936 or not train_sites.isdisjoint(test_sites):
        raise ValueError("Unexpected v3 opening coverage or split")
    return {
        "schemaVersion": 1,
        "dataset": "Swiss Dwellings v3.0.0",
        "source": DATASET,
        "license": "CC BY 4.0",
        "licenseUrl": "https://creativecommons.org/licenses/by/4.0/",
        "credit": "Matthias Standfest et al. (Archilyse AG), Swiss Dwellings v3.0.0. Leafline calculated aggregate subtype metrics from the opening polygons.",
        "sourceArchiveMd5": "3b7915ecd5bf8e492a3e78c598b74123",
        "denominatorAudit": "Independent SQL counts by site and subtype agree for all three classes in both folds.",
        "task": "Subtype classification of supplied opening polygons",
        "classOrder": list(NAMES),
        "split": {
            "unit": "site_id",
            "trainingSites": len(train_sites),
            "testSites": len(test_sites),
            "sharedSites": 0,
            "trainingOpenings": n,
            "testOpenings": total - n,
            "allOpenings": total,
            "trainingSupport": dict(zip(NAMES, counts)),
            "rule": "first 8 SHA-256 bytes of leafline-swiss-site-v1/ + site_id, modulo 5; fold 0 held out",
        },
        "model": "Laplace-smoothed histogram naïve Bayes over polygon length, thickness and rectangular fill",
        "baselineType": "Most frequent training subtype",
        "baseline": report(null),
        "geometryModel": report(matrix),
        "limits": "Opening polygons are provided. This evaluates subtype recognition, not finding openings in a drawing or proving product performance.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = run(args.database)
    args.output.write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    print(
        json.dumps(
            {
                "split": data["split"],
                "accuracy": data["geometryModel"]["accuracy"],
                "macroF1": data["geometryModel"]["macroF1"],
            }
        )
    )
