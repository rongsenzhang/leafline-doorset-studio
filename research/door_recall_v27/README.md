# Why sliding doors were missed

[Open the interactive comparison](https://rongsenzhang.github.io/leafline-doorset-studio/sliding-doors.html). This study separates detection failures into geometry, score, suppression and assignment. The unit of analysis is a single annotated door in the exact same FloorPlanCAD crop in each version.

## Read the evidence

* [Frozen v2.6 diagnosis](../../site/data/door-diagnostics-v26.json) contains the exclusive outcomes and best-overlapping-box vote distribution. The private ledger retains the original target index and the numerical evidence for each classification.
* [Rescoring protocol](existing-rescore.md) learns from local line arrangements around v2.6 candidates. Its calibration includes a comparison with simply lowering the old vote threshold.
* [New geometry protocol](geometry.md) fits line configurations on training annotations and searches anonymous line endpoints at inference time. It includes calibration of the combined stages.
* [Paired test results](../../site/data/door-recall-v27.json) report per-stage TP/FP/FN, performance on entirely door-free crops, recovered doors by original reason, and the paired change in overall recall. The middle stage is evaluated explicitly. Extra matches are counted in prediction order to avoid double counting between branches.

## Reproduce the full comparison

Use an authorised copy of the CADTransformer training and test archives. Follow the [v2.6 reproduction steps](../door_recall_v26/README.md) to obtain the same environment, split manifest and baseline model. The commands below assume local environment variables for these four paths and a private working directory. Keep this directory outside the published site. The source annotations are offered for non-commercial use; drawing rights remain with their respective holders. [FloorPlanCAD data and licence](https://floorplancad.github.io/#license)

```sh
work=/tmp/leafline-recall-study
mkdir -p "$work"
python research/door_recall_v27/diagnose_v26.py "$test_archive" "$split_manifest" "$baseline_model" "$work/ledger.json" "$work/diagnosis.json"
python research/door_recall_v27/diagnose_scores.py "$test_archive" "$split_manifest" "$baseline_model" "$work/ledger.json" "$work/diagnosis.json"
python research/door_recall_v27/diagnose_v26.py "$test_archive" "$split_manifest" "$baseline_model" "$work/complement.json" "$work/unused.json" --negatives-only
python research/door_recall_v27/diagnose_join.py "$split_manifest" "$work/ledger.json" "$work/complement.json" "$work/v26-boxes.json"
python research/door_recall_v27/scorer.py "$train_archive" "$split_manifest" "$baseline_model" "$work/rescore.json" "$work/rescore-calibration.json"
python research/door_recall_v27/geometry_fit.py fit "$train_archive" "$split_manifest" "$work/geometry-fit.json"
python research/door_recall_v27/geometry_calibrate.py "$train_archive" "$split_manifest" "$baseline_model" "$work/geometry-fit.json" "$work/geometry.json" "$work/geometry-calibration.json"
python research/door_recall_v27/benchmark.py evaluate --test "$test_archive" --index "$split_manifest" --ledger "$work/ledger.json" --cache "$work/cache" --base "$baseline_model" --rescue "$work/rescore.json" --geometry "$work/geometry.json" --output "$work/holdout.json"
cmp "$work/holdout.json" site/data/door-recall-v27.json
python research/door_recall_v27/verify_pairs.py --test "$test_archive" --index "$split_manifest" --ledger "$work/ledger.json" --v26-predictions "$work/v26-boxes.json" --geometry "$work/geometry.json" --cache "$work/cache" --report "$work/holdout.json"
python -m unittest discover -s research/door_recall_v27 -p 'test*.py'
```

Dense repeated linework can produce millions of geometric candidates in a single crop. The CPU evaluator streams candidates and reuses up to 4,096 local neighbourhood measurements per drawing. It does not drop a crop or cap the number of candidates in the registered comparison. The evaluator caches each completed crop locally under the input model, code and split fingerprints. It replays all six v2.6 class totals and the door-free crop counts against the v2.6 register. The held-out diagnostic labels are read after predictions have been generated. They attribute the changes. The model-loading and detection APIs receive no test labels or file names. The 95% interval resamples filename groups as a proxy for drawings.

## Review a drawing

```sh
python research/door_recall_v27/benchmark.py infer --svg site/sample/v27/slider-detail.svg --base "$baseline_model" --rescue "$work/rescore.json" --geometry "$work/geometry.json" --output "$work/observations.json"
cmp "$work/observations.json" site/sample/v27/slider-detail.observations.json
```

The [original three-door exercise](https://rongsenzhang.github.io/leafline-doorset-studio/door-recall.html?example=v27-original#review) was drawn for v2.7 and selected after the models were frozen. Its [opening key](../../site/sample/v27/slider-detail.intent.json) identifies the original detection A, the rescored detection B and a manual correction C.

The [four-door exercise](https://rongsenzhang.github.io/leafline-doorset-studio/door-recall.html?example=v27#review) adds a single sliding leaf with a travel arrow at D. We varied the dimensions of this authored symbol after model freeze to make the geometry branch observable. These examples are excluded from performance estimates. A and B preserve the original scores and boxes. C still requires manual confirmation. For D the best earlier raw box has 0.421053 intersection over union with the authored opening. The geometry-only stage produces a box with 0.989869 IoU. Its template similarity score of 0.960138 just clears the 0.96 cutoff and is distinct from overlap.

The Python detector generated the recorded proposals offline. The browser verifies the SVG against the receipt, displays the boxes and records the reviewer’s decision. The manual step suggests the authored centre for C and requires an explicit action to add it. Recreate the four-door receipt with the same private parameters and compare the [stage replay](../../site/sample/v28/slider-detail.replay.json) against both releases.

```sh
python research/door_recall_v27/benchmark.py infer --svg site/sample/v28/slider-detail.svg --base "$baseline_model" --rescue "$work/rescore.json" --geometry "$work/geometry.json" --output "$work/four-doors.json"
cmp "$work/four-doors.json" site/sample/v28/slider-detail.observations.json
python research/door_recall_v27/verify_workshop.py --base "$baseline_model" --rescue "$work/rescore.json" --geometry "$work/geometry.json" --report "$work/workshop.json"
cmp "$work/workshop.json" site/sample/v28/slider-detail.replay.json
```

## Diagnose the remaining swing-door errors

The [all-class view](https://rongsenzhang.github.io/leafline-doorset-studio/sliding-doors.html#residual) and [aggregate diagnosis](../../site/data/swing-diagnostics-v28.json) replay only the single and double swing branch on all 3,283 registered crops. The routine checks the test archive, split and model hashes. Inference receives numerical geometry. The diagnostic compares the complete ordered selections with the incumbent selector on every crop, checks matching against the reference matcher and reconciles each class with the original three evaluation stages.

| Swing doors | Labels | Typed raw overlap | At score ≥ −2 | After suppression | Matched |
|---|---:|---:|---:|---:|---:|
| Single | 7,798 | 5,969 | 5,519 | 5,513 | 5,487 |
| Double | 4,775 | 3,090 | 2,962 | 2,912 | 2,904 |

Each row counts labels still covered by at least one same-type box at IoU ≥ 0.50, followed by one-to-one matching. The first failing stage accounts for each miss exactly once. Of 4,182 misses, 3,514 had no qualifying raw box, 578 fell below the log-likelihood cutoff, 56 lost all their qualifying boxes in suppression and 34 lost the final assignment. For 602 double-door labels, only a single-door proposal achieved sufficient overlap. In 54 of the 56 suppression cases, the highest-ranked eligible box lost a shared arc to the other swing type.

The 2,009 false **boxes** use a separate denominator. Each unmatched prediction is assigned to the first applicable category at IoU ≥ 0.50. Three overlapped an already matched same-type label, 575 overlapped the other swing type (573 predicted single, two predicted double), two overlapped another door class, and 1,429 had insufficient overlap with any labelled door. Several predictions may overlap the same label. The next experiment should evaluate pairing unequal leaves and checking a second hinge on the fit and calibration groups before scoring another fixed comparison.

```sh
python research/door_recall_v27/diagnose_swing.py --test "$test_archive" --index "$split_manifest" --base "$baseline_model" --output "$work/swing.json" --workers 4
cmp "$work/swing.json" site/data/swing-diagnostics-v28.json
python research/door_recall_v27/build_view.py
```

Inference accepts the v2.6 vector primitive conventions, a finite zero-origin SVG viewBox and one crop within the documented size limits. The browser matches a source drawing to the receipt by SHA-256 and downloads the review locally. There is no project-specific product approval or pricing inference.
