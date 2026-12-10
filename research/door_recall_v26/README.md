# Replaying the sliding-door detector

Leafline v2.6 retains the v2.5 single and double detectors and adds a sliding-door candidate classifier. It consumes geometric line endpoints. Its local inference command produces a review receipt for a vector drawing. The [authored plan](../../site/sample/v26/reviewer-plan.svg), [independently stated plan intent](../../site/sample/v26/reviewer-plan.intent.json) and [actual inference receipt](../../site/sample/v26/reviewer-plan.observations.json) can be compared without obtaining any restricted drawing.

## Held-out result

On the exact 3,283 v2.5 test crops (14,607 annotations), v2.6 gained 1,047 correctly located and typed instances, retained all 8,391 earlier matches, and added 35 false proposals. All gains were sliding doors. Agreement is measured against the published annotations.

| Exact-type IoU ≥ 0.50 | True positive | False positive | False negative | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| v2.5, all six classes | 8,391 | 2,009 | 6,216 | 0.80683 | 0.57445 | 0.67109 |
| v2.6, all six classes | 9,438 | 2,044 | 5,169 | 0.82198 | 0.64613 | 0.72352 |
| v2.6, single | 5,487 | 1,819 | 2,311 | 0.75103 | 0.70364 | 0.72656 |
| v2.6, double | 2,904 | 190 | 1,871 | 0.93859 | 0.60817 | 0.73809 |
| v2.6, sliding | 1,047 | 35 | 943 | 0.96765 | 0.52613 | 0.68164 |
| v2.6, folding | 0 | 0 | 42 | undefined | 0 | 0 |
| v2.6, revolving | 0 | 0 | 1 | undefined | 0 | 0 |
| v2.6, rolling | 0 | 0 | 1 | undefined | 0 | 0 |

469 crops gained matches and 2,814 retained their previous match counts. Sliding predictions appeared on 480 crops, with a maximum of 9 additions on any crop. Across the 1,034 annotated crops with no labelled door of any type, both versions proposed the same 134 false boxes across the same 34 crops. All 35 extra false predictions occurred elsewhere. Estimators would still need to review 2,044 false proposals and find 5,169 missed labels in these crops. The 95% filename-group bootstrap interval for the change in micro F1 is +0.04503 to +0.06084.

The independent raw-proposal audit found sliding labels in 760 crops. Of 1,990 sliding labels, 1,714 had at least one pre-classification candidate at IoU ≥ 0.50 and 276 had none. Another 667 had a geometric candidate but did not obtain a final exact-type match after scoring, suppression and one-to-one matching. This partitions the 943 sliding misses. The raw coverage count permits one proposal to overlap multiple labels. [Complete results, calibration and public provenance](../../site/data/door-recall-v26.json)

## Method

1. Project straight-line endpoints into a local frame quantised to one degree. Nearly coextensive parallel edges form a possible narrow door leaf. Check its ends for closing segments. Pair nearly collinear leaves with comparable lengths. Also consider single leaves with evidence of a rail or a short oblique direction mark. A candidate box may include a nearby parallel track spanning the leaf or pair. These operations receive numerical coordinates, with no file names, layers, colours, text, semantic classes or instance labels.
2. Measure 21 geometric properties, including panel length and thickness, gap, separation, end caps, rail extent, oblique segments and nearby clutter. On 784 fitting crops, geometrical candidates overlapped 495 of the 603 annotated sliding doors at IoU ≥ 0.50. Of 123,540 candidate examples, 697 overlapped a sliding label at this threshold. Multiple candidate boxes can refer to the same instance. Fit 72 random-forest trees (maximum depth 14, minimum leaf size 3) with seed 2601. Confidence is the mean of the positive fractions in the selected tree leaves. These votes are model scores. Their calibration as probabilities is untested.
3. Search thresholds 0.10 through 0.95 in steps of 0.05 on the 134 calibration crops. Prefer the highest sliding F1 among thresholds achieving precision of at least 0.80. Ties favour higher precision, then a higher threshold. The fallback when no threshold qualifies is specified in the program. Of 105 sliding annotations, 76 had a raw proposal. At the chosen cutoff **0.90**, 53 matched, 11 predictions were false and 52 annotations were missed. Calibration precision was 0.82812, recall 0.50476 and F1 0.62722.
4. Freeze the entire forest, candidate geometry, cutoff and the original v2.5 scoring rules before evaluating the 3,283 held-out crops. Order sliding predictions by decreasing score and coordinates, suppressing overlapping sliding boxes above 0.40 IoU. The v2.5 single/double predictions are computed using the original labelled fit, frozen threshold of −2 and original suppression. Append sliding proposals after them. Evaluate exact type and box IoU ≥ 0.50 with greedy one-to-one matching. The published v2.5 overall, per-class and door-negative metrics must reproduce exactly. The held-out split is also shared with [the independent v2.5 raster experiment](../public_raster/).
5. For each target instance, report whether both versions matched it, a match was gained or lost, or the label remained missed. Add false predictions overall, including newly affected door-negative crops and extra false proposals on these crops. The F1-change interval resamples the 902 held-out filename groups 1,000 times (paired resampling, seed 2601). It quantifies within-dataset variability. Drawing families and repeated architectural conventions can cross group boundaries.

The streaming evaluator scores candidates in blocks of 4,096 per worker and transfers only those crossing the frozen threshold. The initial all-candidate test run was stopped before any test metric was produced because it retained too many intermediate arrays on dense linework. Across all 134 calibration crops, the reference and streaming engines examined 408,005 candidates. Every one of the 76 above-cutoff votes and its corresponding box agreed exactly before overlap suppression. A conservative tree-leaf sieve left 308 candidates for full scoring in a separate audit of those same calibration crops. All 76 retained coordinates, votes and their order agreed with the unsieved reference. A fresh four-worker fit reproduced the original five-worker model byte for byte. The held-out results were kept separate from model or cutoff selection.

For dense hatch patterns, the released scorer can rule out whole families of boxes before enumerating all rail combinations. Every tree leaf has a path of allowed feature intervals. The sieve intersects the intervals available from the measured features and preserves every still-possible leaf. Unknown features impose no restriction. For each tree it rounds the maximum remaining vote upward using shared fixed levels. It drops a family only when the sum of these upper bounds, with a rounding margin, falls strictly below the frozen ensemble cutoff. Feature comparisons use float32 (as in the fitted tree), split equality takes the left branch and a score equal to the cutoff is retained. A dense spatial index skips successor starts excluded by the original gap/length inequalities and preserves the source enumeration order. The independent check below also forces the sieve on small crops to test parity.

The original streaming evaluation without early rejection scored all 3,283 held-out crops. A separate eight-worker run used the conservative sieve and the same frozen model on the same 3,283 crops. After independently recounting raw proposal coverage, the complete aggregate JSONs matched byte for byte, including every class, paired gain/loss counts, negative-crop burden, bootstrap interval and source fingerprints. The published report SHA-256 is `147fb2471c8dc9f9b0d8a2bd5d2b716f90a64fbe471d1e6a27b0c10d626bfec3`.

## Sources and reuse

This research evaluates the normalized vector release provided by the CADTransformer authors. Source drawing crops and model weights are kept on the researcher’s machine. Public material consists of independent software, aggregate statistics and the separately authored sample. FloorPlanCAD’s authors Zhiwen Fan, Lingjie Zhu, Honghua Li, Siyu Zhu and Ping Tan licence their annotations under CC BY-NC 4.0 and state that they do not own the underlying drawing copyrights. Commercial use needs rights appropriate to the intended materials. [Publisher and terms](https://floorplancad.github.io/#license) · [Author download script](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/preprocess/download_data.py#L14-L45) · [ICCV dataset paper](https://openaccess.thecvf.com/content/ICCV2021/papers/Fan_FloorPlanCAD_A_Large-Scale_CAD_Drawing_Dataset_for_Panoptic_Symbol_Spotting_ICCV_2021_paper.pdf)

The parent [v2.5 reference](../public_geometry/README.md) specifies archive hashes, prefix isolation, duplicate removal and label audits. This evaluation uses exactly its 784 fit, 134 calibration and 3,283 test crops. The SHA-256 over canonical sorted split membership is `a0626ef577b7cef536a7e2dc05ffec4ad0aa1972e6a2b2165c25da01e26db698`. These are filename groups without verified site identities. Test membership stays the same when local JSON formatting changes.

## Reproduce on a CPU

The verified environment used CPython 3.12.16 and the versions in [requirements.txt](requirements.txt). Obtain the authors’ two archive files and, from the repository root, choose a local directory outside the public site for the private split manifest and fitted parameters.

```sh
python3.12 -m venv /tmp/leafline-recall
/tmp/leafline-recall/bin/python -m pip install -r research/door_recall_v26/requirements.txt
python3 research/public_geometry/cad.py /path/to/train.zip /path/to/test.zip /tmp/v25.json --local-split-index /tmp/split.json --workers 4
/tmp/leafline-recall/bin/python research/door_recall_v26/run.py fit /path/to/train.zip /tmp/split.json /tmp/private-model.json --workers 4
/tmp/leafline-recall/bin/python research/door_recall_v26/verify_calibration.py /path/to/train.zip /tmp/split.json /tmp/private-model.json
/tmp/leafline-recall/bin/python research/door_recall_v26/run.py evaluate /path/to/test.zip /tmp/split.json /tmp/private-model.json /tmp/benchmark.json --workers 4
/tmp/leafline-recall/bin/python research/door_recall_v26/ceiling.py /path/to/test.zip /tmp/split.json /tmp/proposal-coverage.json --workers 4 --attach /tmp/benchmark.json
cmp /tmp/benchmark.json site/data/door-recall-v26.json
/tmp/leafline-recall/bin/python research/door_recall_v26/run.py infer /tmp/private-model.json site/sample/v26/reviewer-plan.svg /tmp/observations.json
cmp /tmp/observations.json site/sample/v26/reviewer-plan.observations.json
python3 -m unittest discover -s research/door_recall_v26 -v
```

The frozen private-model JSON had SHA-256 `fb812bf61a998beb3027a95aeddc606698a9a61598cb980f8597cb23ea6b5ec2`. Fit accesses only the training ZIP. Evaluation accepts only the v2.5 author test ZIP and vetted member list. The separate proposal-coverage pass checks only the existence of a raw overlap for each sliding annotation, with no forest or threshold. It short-circuits crops once all their sliding annotations are covered.

## Inference on an authorised SVG

The CLI accepts a small drawing crop in the normalized source format. It supports a finite positive `viewBox` with origin `0 0`, groups, simple absolute M–L and M–A paths, circles or ellipses. The supported ellipse rotation is handled by the [v2.5 vector parser](../public_geometry/vector.py). Text elements, arbitrary Beziers, group transforms and native DWG files require a separate conversion. Input limits are 3 MB and 6,000 lines/arcs. Very dense parallel patterns can take longer to evaluate. Source coordinates have drawing units. A scale in millimetres is unnecessary for the detector and cannot be inferred from this receipt.

The local file’s SHA-256 and original view box accompany each receipt. Boxes are `[xMin,yMin,xMax,yMax]` in source SVG coordinates. Single/double scores use log-likelihood ratios. Sliding scores are mean tree votes. Each item requires human review. The plan intent describes three designed openings plus one window hard negative. A dense private drawing can yield more false positives or missing symbols. Use a held-out, authorised set of real enquiry packs to measure UK door conventions and the effect on estimator workload.
