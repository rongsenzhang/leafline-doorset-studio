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

The example was drawn for this release and selected after the models were frozen. The [author’s opening key](../../site/sample/v27/slider-detail.intent.json) describes three sliding doors. One is picked up by v2.6, one by rescoring and one is left to the reviewer. The public drawing is an interface example. The registered holdout provides the evidence for the new geometry branch.

Inference accepts the v2.6 vector primitive conventions, a finite zero-origin SVG viewBox and one crop within the documented size limits. The browser matches a source drawing to the receipt by SHA-256 and downloads the review locally. There is no project-specific product approval or pricing inference.
