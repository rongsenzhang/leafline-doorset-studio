# Geometric recovery of sliding-door symbols

Some reference sliding symbols have no corresponding box in the v2.6 rail-and-panel proposal set. On the 784 fitting crops, this affected 108 of 603 labelled sliding instances. The new branch learns the relative positions of strokes from source symbols in this fitting corpus. Inference then searches anonymous line coordinates for those configurations. The model and the source drawing geometry stay local. The independently authored geometry in the unit tests may be redistributed with the software.

## Fit and inference

1. Read only the registered fit members from the authors’ training archive. Group their line segments by sliding-instance annotations. Compare each reference box with the complete v2.6 unscored candidate generator at IoU ≥ 0.50. All 603 fitting instances are composed of line segments. Counts vary from 3 to 24 lines per instance.
2. Describe each symbol in a coordinate system anchored on a longest line. Compare the orientations of near-tied longest lines, reversed endpoints and reflected axes. Quantise normalised coordinates to a grid of 0.018 anchor lengths to form groups. The private template stores median normalised coordinates and observed anchor lengths. Keep every group containing at least one v2.6 proposal miss and every other group with at least three observations. Of 149 fit groups, 71 remain.
3. At inference, search actual lines with lengths between 0.66 times the smallest fit anchor and 1.5 times the largest, with a minimum of 0.55 normalised drawing units. For each line, test both endpoint directions and both perpendicular directions. Two additional, spatially separated observed strokes must support the transformed template. A 4D endpoint index checks the complete transformed shape. The search tolerates a maximum coordinate error of 0.016 anchor lengths plus 0.007 drawing units. A raw proposal requires at least three distinct matched lines and at least 68% of template lines. Its box bounds the transformed template. One source stroke cannot count twice within that fraction.
4. The score combines distinct-line coverage (68%), agreement between observed and expected coordinates (16%), the number of distinct lines (12%, saturating at eight) and fit observations (4%, saturating at three). It is a similarity score, with no probability interpretation. The retained cutoff is 0.96. Multiple proposed templates with the same box at two coordinate decimal places retain the highest score. The caller performs overlap suppression at IoU > 0.40, with established predictions taking priority.
5. For calibration, hold the original v2.6 detections fixed, then append new candidates in descending score and coordinate order. Select the highest combined sliding F1 with combined precision ≥ 0.80 and a positive count gain. Ties favour precision, then the higher cutoff. The selected threshold was frozen before the held-out archive evaluation. A separate scoring branch in the integrated evaluation may match a door before the geometry branch.

## Complete calibration on 134 crops

| Sliding detection | v2.6 | v2.6 plus geometric recovery |
| --- | ---: | ---: |
| True positives | 53 | 71 |
| False positives | 11 | 15 |
| False negatives | 52 | 34 |
| Precision | 82.81% | 82.56% |
| Recall | 50.48% | 67.62% |
| F1 | 62.72% | 74.35% |

The calibration set includes all 105 labelled sliders and 26 crops without any of the six labelled door classes. Across all 134 crops the new branch emitted 3,859 raw proposals. Of the 29 reference sliders with no v2.6 candidate, 17 acquired at least one new raw box at IoU ≥ 0.50. Sixteen of these 29 were ultimately matched after scoring, suppression and one-to-one assignment. Two more matches came from reference sliders already covered by a v2.6 proposal. Four new false positives occurred on crops containing other labelled doors or sliding doors. No new false prediction occurred on the 26 door-negative crops.

Candidate coverage is an upper bound, whereas detections require unique assignment. A recurring symbol in the fitting set may be a window or another sliding-looking element elsewhere. Each candidate remains subject to review. These are calibration results, and their transfer to UK quote packs requires a separately sampled test on authorised material.

## Reproduction

The CLI verifies the training archive checksum and registered split signature before reading members. It never reads a test SVG. Use the same pinned dependencies as [v2.6](../door_recall_v26/requirements.txt) and the same local split manifest described in the [v2.6 benchmark](../door_recall_v26/README.md). The calibration run also needs its original frozen v2.6 model. The dataset publisher specifies annotation reuse and underlying drawing rights separately. [FloorPlanCAD terms](https://floorplancad.github.io/#license)

```sh
python research/door_recall_v27/geometry_fit.py fit /path/to/train.zip /tmp/split.json /tmp/geometry-fit.json --workers 4
python research/door_recall_v27/geometry_calibrate.py /path/to/train.zip /tmp/split.json /tmp/private-v26.json /tmp/geometry-fit.json /tmp/geometry-v27.json /tmp/geometry-calibration.json --workers 4
python -m unittest discover -s research/door_recall_v27 -p test_geometry.py -v
```

The verified private final model SHA-256 is `f9167df2be9106511615c7595938936978986024cc190b66069f96c89e7c38de`. Calibration used four CPU workers and single-threaded numerical libraries. The observed runtime on the development machine was about 2.3 seconds for the complete calibration and will vary with hardware and input density.

For integration, load private parameters once with `geometry.load_model(path)`. Pass only normalised line endpoints to `raw_candidates(lines, model)` to obtain `(box, score)` pairs. Call `select_candidates(raw, model)` on that result for thresholded `(score, box)` pairs for the benchmark. That second operation never revisits the drawing.

## Independent full-pipeline calibration check

The [public aggregate](../../site/data/sliding-geometry-calibration-v27.json) also includes a separate execution of the frozen integrated detector on the same 134 calibration crops. The verifier calls the benchmark’s production detection entry point, accumulates accepted boxes stage by stage and independently rematches them with the v2.6 one-to-one matcher. It requires the original archive, split and private fitted parameters.

| Stage | Sliding TP / FP / FN | Sliding F1 | All six door classes TP / FP / FN | Flagged door-negative crops / false boxes |
| --- | --- | ---: | --- | --- |
| v2.6 | 53 / 11 / 52 | 62.72% | 579 / 138 / 258 | 1 / 3 |
| Add rescoring | 71 / 18 / 34 | 73.20% | 597 / 145 / 240 | 1 / 3 |
| Then add geometric templates | 87 / 20 / 18 | 82.08% | 613 / 147 / 224 | 1 / 3 |

The final stage adds 16 uniquely matched sliders and two false sliding predictions beyond rescoring. Across the three stages, all 26 door-negative crops remained free of sliding predictions. Repeating the independent fit and calibration with two workers reproduced the four-worker model and standalone calibration report byte for byte.

```sh
python research/door_recall_v27/geometry_verify.py /path/to/train.zip /tmp/split.json /tmp/private-v26.json /tmp/existing-rescore.json /tmp/geometry-v27.json /tmp/geometry-calibration.json /tmp/public-calibration.json --workers 4
cmp /tmp/public-calibration.json site/data/sliding-geometry-calibration-v27.json
```
