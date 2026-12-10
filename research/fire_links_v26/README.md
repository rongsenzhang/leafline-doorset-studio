# A door in a documented residential fire-area boundary

The Current / Cannery Trail Residences in Wisconsin provides a small, cross-document test of how an estimator would read a fire-area requirement. Seven actual project PDFs are pinned in [sources.json](sources.json). The drawings and specifications are by OpeningDesign and the entire team associated with The Current. The cropped figures and adapted evidence are shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Leafline selected local opening regions, cropped and resized them, transcribed schedule facts and added its review notes. The original terms are in the [project README](https://github.com/OpeningDesign/CTR/blob/8bd6f2a27715c863ff729457a2dc433de75b5005/README.md).

## Independent readings of the project documents

[Manual review](manual-review.json) records the three preselected cases, source sheets and open questions. Each case has a first-floor scope. A person must read the room adjacencies, wall leaders, graphic legend and schedules together. These are separate documents from the same project team. There was one review of the sheets, with no second reviewer or installed-assembly survey.

| First-floor mark | Project evidence | Decision |
| --- | --- | --- |
| 101A | A411-C opening and adjacent wall tag W6P1D. A800 places the rating in position four and lists 1 as one hour. A020 shows an interruption in a red rated line and a fire-area hatch terminating at the opening. A021 assigns room 101 to A-2(1) and 103.N to R-2(1). The A700 door schedule gives 1HR. Section 087100 §1.4.D on PDF p. 157 (printed 087100-4) applies to hardware for the indicated fire-rated door types and sizes. | Opening in a designated project fire-area boundary. A700 describes a metal leaf and also gives WD in the material field. Resolve the discrepancy and obtain the applicable assembly and listing. |
| 113.A | A411-C tags the opening. The hatch on A020 continues across it. A021 places both rooms, 113 and 101, in A-2(1). A700 has no rating value in this row. | Same fire area on both sides. Preserve the missing schedule value. |
| 101B | A411-A and A411-C each print this mark in overlapping views. A700 has one first-floor entry with a 1HR rating. | One scheduled mark, two drawing references. The repeated tag and the rating give insufficient evidence for a boundary between designated fire areas. |

The English term “fire area” comes from the Wisconsin project's own legend and schedules. Jurisdiction, evidence and terminology would have to be checked anew for any UK compartment claim.

## Replay on the original sheets

Run from the repository root with Python 3.10 or later. The downloader verifies SHA-256 before accepting a document. An existing cache with all seven downloaded files can be replayed offline by omitting `--download`.

```sh
python3 -m venv /tmp/leafline-fire-env
/tmp/leafline-fire-env/bin/python -m pip install 'PyMuPDF==1.26.7'
/tmp/leafline-fire-env/bin/python research/fire_links_v26/replay.py --download --cache /tmp/leafline-fire-input --output /tmp/leafline-fire-result
diff -u site/data/fire-links-v26/review.json /tmp/leafline-fire-result/review.json
node --test tests/fire-links-source.test.mjs
```

The replay aligns the *printed first-floor view* at 3/32 inch per foot on A020 with the 3/8 inch per foot detail on A411-C. Two visually picked non-target hinge-side jambs, 113.A and 115.A, estimate the translation at that fixed 1:4 scale. Independently marking the held-out 101A on the same two sheets leaves a 1.282 PDF-point distance on the smaller plan. The tolerance is 2 PDF points. A point has 1/72 inch on the rendered sheet. The jambs, cropped windows and thresholds are recorded in [replay.py](replay.py).

At the 101A swing the original PDF vector paths give one connected chain of 17 straight segments on A411-C and 8 on A020. The local filter accepts dark stroked segments whose endpoints lie in the visually annotated swing quadrant and radius band. It deduplicates endpoints at 0.01 PDF points and checks that adjacent segments connect. Three geometric windows at 4× rasterisation on A020 give 67.5%, 0% and 97.9% of image columns with a red mark to the left of, in and to the right of the aperture. A020 uses red for multiple rated lines. The wall code, schedules and room assignments supply the design context.

Each PDF sheet is read in its original display orientation. Fire cells are read from the first-floor header column and selected row. Null denotes a blank printed cell. The replay also checks the room table, wall legend, project clause, mark counts and rotated source strokes at the six manually digitised control/target points. This is a source replay on selected examples. Whole-building detection accuracy, installed products, UK equivalence and manufacturing approval are outside its measured scope.

The [public review](../../site/fire-links.html) contains four small opening crops, one cropped legend and a downloadable JSON evidence record. No whole-building plans are bundled. The browser exercise supports Chromium and WebKit, two viewport widths and static reading without JavaScript. With `site/` served locally, set `QA_BASE_URL` and run `node tests/fire-links-browser.mjs`.
