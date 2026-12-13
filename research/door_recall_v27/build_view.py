"""Render the published summary tables for readers with JavaScript disabled."""

import json
import re
from pathlib import Path

site = Path(__file__).resolve().parents[2] / "site"
page = site / "sliding-doors.html"


def residuals(stage):
    classes, total = stage["perClass"], stage["micro"]
    swings = {
        field: classes["single"][field] + classes["double"][field]
        for field in ("fn", "fp")
    }
    label = {"single": "Single swing", "double": "Double swing"}
    rows = [
        f'<tr><th scope="row">{label.get(kind, kind.title())}</th>'
        f'<td>{scores["fn"]:,}</td><td>{scores["fp"]:,}</td></tr>'
        for kind, scores in classes.items()
    ]
    return (
        f'<p class="finding">Swing doors account for {swings["fn"]:,} of {total["fn"]:,} misses '
        f'({swings["fn"]/total["fn"]:.1%}) and {swings["fp"]:,} of {total["fp"]:,} false boxes '
        f'({swings["fp"]/total["fp"]:.1%}).</p>'
        '<table class="bench"><caption>Remaining errors on the shared holdout</caption>'
        '<thead><tr><th scope="col">Door type</th><th scope="col">Missed</th>'
        '<th scope="col">False boxes</th></tr></thead><tbody>'
        + "\n".join(rows)
        + f'</tbody><tfoot><tr><th scope="row">Total</th><td>{total["fn"]:,}</td>'
        f'<td>{total["fp"]:,}</td></tr></tfoot></table>'
    )


def swing_tables(report):
    single, double = (report["perClass"][k] for k in ("single", "double"))
    swing = report["combined"]
    missing = swing["misses"]["noTypedProposal"]
    blockers = swing["topCandidateBlockerWithinSuppressed"]

    def table(title, group, rows):
        cells = "".join(
            f'<tr><th scope="row">{name}</th><td>{single[group][key]:,}</td>'
            f'<td>{double[group][key]:,}</td></tr>'
            for key, name in rows
        )
        return (
            f'<table class="bench"><caption>{title}</caption>'
            '<thead><tr><th scope="col">Stage</th><th scope="col">Single</th>'
            f'<th scope="col">Double</th></tr></thead><tbody>{cells}</tbody></table>'
        )

    coverage = table("Labelled doors still covered after each step", "coverage", [
        ("labels", "Labelled doors"), ("typedProposal", "Same-type box at IoU ≥ 0.50"),
        ("scorePass", "Score ≥ −2"), ("afterSuppression", "After suppression"),
        ("matched", "One-to-one match"),
    ])
    misses = table("Where each missed door was lost", "misses", [
        ("noTypedProposal", "No qualifying box"), ("belowScore", "All scores below −2"),
        ("suppressed", "All passing boxes suppressed"), ("lostAssignment", "Assignment competition"),
    ])
    false_boxes = table("Each false box by predicted door type", "falseBoxes", [
        ("alreadyUsed", "Already matched label"), ("otherSwing", "Other swing type"),
        ("otherDoor", "Another door type"), ("noDoorOverlap", "No label at IoU ≥ 0.50"),
    ])
    return (
        f'<p>For {missing:,} of the {swing["fn"]:,} missed swing doors ({missing/swing["fn"]:.1%}), '
        'no box of the right type reached 50% overlap with the label. Lowering the score threshold '
        'alone cannot recover these doors.</p>'
        f'<p>In {double["otherTypeRawOnlyWithinNoTypedProposal"]:,} of those cases, two leaves were '
        'labelled but only a single-swing proposal reached that overlap. Check the second leaf and its '
        'hinge before accepting a single-door count.</p>'
        f'<details id="swing-trace"><summary>Trace swing-door misses and false boxes</summary>{coverage}{misses}'
        f'<p>Of {swing["misses"]["suppressed"]:,} doors lost in suppression, the best qualifying box for '
        f'{blockers["sharedArcOtherType"]:,} lost a shared arc to the opposite swing type. '
        'The score is a log-likelihood ratio. Single and double proposals compete for the same arcs.</p>'
        f'{false_boxes}<p>Each unmatched prediction is counted once, using the first applicable row '
        'at IoU ≥ 0.50. Multiple false boxes can overlap one label, so box and door counts differ.</p>'
        '<a href="data/swing-diagnostics-v28.json" download>Download the full swing diagnosis</a></details>'
    )


def render():
    report = json.loads((site / "data/door-recall-v27.json").read_text())
    diag = json.loads((site / "data/door-diagnostics-v26.json").read_text())
    old, new = (report["stages"][s]["perClass"]["sliding"] for s in ("v26", "v27"))
    cells = []
    for title, k in [
        ("Matched doors", "tp"),
        ("False positive boxes", "fp"),
        ("Missed doors", "fn"),
        ("Recall", "recall"),
        ("Precision", "precision"),
        ("F1", "f1"),
    ]:
        values = [
            (f"{x[k]:,}" if k in ("tp", "fp", "fn") else f"{x[k]:.1%}")
            for x in (old, new)
        ]
        cells.append(
            f'<tr><th scope="row">{title}</th><td>{values[0]}</td><td>{values[1]}</td></tr>'
        )
    trace = [
        ("Labelled sliding doors", "source"),
        ("Box overlaps label", "rawOverlap"),
        ("Pass score", "scorePass"),
        ("Survive suppression", "nmsSurvivor"),
        ("Final matches", "finallyMatched"),
    ]
    steps = "".join(
        f"<li><strong>{diag['stageCoverage'][k]:,}</strong><span>{title}</span></li>"
        for title, k in trace
    )
    names = {
        "below_score": "Below the old score threshold",
        "suppressed_nms": "Lost in duplicate suppression",
        "assignment_competition": "Lost in one-to-one matching",
        "no_raw": "No overlapping v2.6 box",
    }
    rows = []
    for k, title in names.items():
        b = report["cohorts"][k]
        counts = [
            ("By rescoring", b["afterRescore"] - b["matchedBefore"]),
            ("By new geometry", b["matchedFinal"] - b["afterRescore"]),
            ("Still missed", b["labels"] - b["matchedFinal"]),
        ]
        body = "".join(
            f"<div><dt>{label}</dt><dd>{n:,}</dd></div>" for label, n in counts
        )
        rows.append(
            f'<div class="group-record" data-cohort="{k}"><h3>{title} <small>({b["labels"]:,})</small></h3><dl>{body}</dl></div>'
        )
    bands = diag["belowCutoffBestVote"]["intervals"]
    band_rows = "".join(
        f'<tr><th scope="row">{row["lowerInclusive"]:.2f} to below {row["upperExclusive"]:.2f}</th><td>{row["instances"]}</td></tr>'
        for row in bands
    )
    regions = {
        "RESIDUAL": residuals(report["stages"]["v27"]),
        "SWING": swing_tables(json.loads((site / "data/swing-diagnostics-v28.json").read_text())),
        "BANDS": '<table class="bench"><caption>Best overlapping-box vote, before suppression</caption><thead><tr><th scope="col">v2.6 vote</th><th scope="col">Doors</th></tr></thead><tbody>'
        + band_rows
        + "</tbody></table>",
        "MEASURE": "\n".join(cells),
        "DIAGNOSIS": '<ol class="trace" aria-label="v2.6 coverage at each stage">'
        + steps
        + "</ol>",
        "COHORT": "\n".join(rows),
        "GAIN": f"{new['tp'] - old['tp']:,} additional matches · {new['fp'] - old['fp']:,} additional false boxes.",
    }
    text = page.read_text()
    for name, html in regions.items():
        pattern = f"(<!-- {name}_START -->).*?(<!-- {name}_END -->)"
        text, n = re.subn(pattern, lambda m: m[1] + html + m[2], text, flags=re.DOTALL)
        if n != 1:
            raise ValueError(f"Missing or repeated {name} template section")
    page.write_text(text)


if __name__ == "__main__":
    render()
