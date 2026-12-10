"""Render the published summary tables for readers with JavaScript disabled."""

import json
import re
from pathlib import Path

site = Path(__file__).resolve().parents[2] / "site"
page = site / "sliding-doors.html"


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
