# Independently replay the v2.7 paired comparison

`verify_pairs.py` accepts a completed benchmark, its run-keyed private prediction caches, the original test archive and the frozen v2.6 sliding-door ledger. It reopens **each original SVG** and reconstructs all six target classes using the v2.6 parser. It checks the cached class, source-order index and exact box against those reconstructed values. It replays the three complete prediction lists with the original v2.6 one-to-one matcher. The verifier is independent of the v2.7 benchmark’s matching and aggregation functions.

The verifier checks the decoded source archive and split against their published fingerprints, recovers the cache run key from the reported code and model hashes, and requires all 3,283 cache members. It checks every original sliding prediction and vote against the separately generated v2.6 all-crop map. It then recomputes the six-class counts and rates, the old-reason cohorts, all-crop and door-free effects, and the prefix-group paired recall interval. For the new geometry coverage column, it runs the registered template generator on each sliding-positive crop’s original linework using the submitted geometry model. This last step uses the published v2.7 proposal implementation. New classifier scores are read as submitted predictions. The test does not retrain either model.

After the original [v2.6 private ledgers and complete prediction map](diagnosis.md) and v2.7 benchmark caches are available, run from the root with the pinned reproduction environment:

```sh
python research/door_recall_v27/verify_pairs.py \
    --test /path/to/test.zip --index /tmp/split.json \
    --ledger /tmp/v26-diagnosis/positive-ledger.json \
    --v26-predictions /tmp/v26-diagnosis/all-predictions.json \
    --geometry /path/to/private-geometry-model.json \
    --cache /path/to/paired-cache-parent \
    --report site/data/door-recall-v27.json \
    --receipt /tmp/v27-pair-verification.json --workers 4
```

The optional receipt contains hashes and aggregate counts. Prediction caches, source crop keys, per-instance evidence, model weights and source drawings remain private. Verifying the recorded held-out comparison does not measure performance on a second external dataset.

## Recorded result

The [published independent replay receipt](../../site/data/sliding-paired-replay-v27.json) covers 3,283 original SVG crops and 14,607 labelled openings, including 1,990 sliding doors. The three stages reproduced the following counts.

| Prediction stage | Sliding TP | Sliding FP | Sliding FN | Six-class TP | Six-class FP | Six-class FN |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Frozen v2.6 | 1,047 | 35 | 943 | 9,438 | 2,044 | 5,169 |
| Add rescoring | 1,446 | 136 | 544 | 9,837 | 2,145 | 4,770 |
| Add new geometry | 1,569 | 151 | 421 | 9,960 | 2,160 | 4,647 |

Of the 665 earlier misses below the score threshold, rescoring recovered 399 and the geometry stage recovered a further 12. New geometry also recovered 111 of the 276 openings without an overlapping v2.6 proposal. Both earlier NMS misses remained unresolved. The 522 additional matches came with 116 extra false detections. One previously quiet door-free crop acquired a false detection.
