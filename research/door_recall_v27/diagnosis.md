# Where the frozen v2.6 sliding-door detector lost instances

This read-only diagnostic replays the [v2.6 model and split](../door_recall_v26/README.md). It measures all 1,990 author-annotated sliding-door instances in 760 sliding-positive crops among the same 3,283 test crops. The score cutoff remains 0.90. Proposals count as covering a sliding door when their bounding-box IoU is at least 0.50. Within sliding predictions, an overlap strictly greater than 0.40 triggers non-maximum suppression. The experiment uses the existing 72-tree weights and existing score order. [Public aggregate results](../../site/data/door-diagnostics-v26.json)

| Mutually exclusive outcome | Instances | Meaning |
| --- | ---: | --- |
| No raw overlap | 276 | Even the unpruned generator produced no box at IoU ≥ 0.50 to the instance. |
| Every covering proposal scored below 0.90 | 665 | At least one raw box covered the source instance. The best vote across all of its covering boxes fell below the frozen cutoff. |
| All qualifying boxes suppressed | 2 | A box covered the source instance and passed the classifier. After score-ordered NMS, no surviving box covered that instance. |
| Lost in final one-to-one assignment | 0 | This bucket requires a surviving covering box, with each such box already credited to another sliding instance. |
| Matched | 1,047 | A surviving sliding box was credited to the original source instance. |

The coverage counts after each stage were **1,990 → 1,714 → 1,049 → 1,047 → 1,047**. Each count measures source instances. Among all unpruned proposals, 66 overlapped more than one instance at the matching threshold. No above-cutoff proposal overlapped more than one sliding target. In the other direction, 95 source instances had multiple covering boxes above the cutoff. Eight still had multiple covering boxes after NMS. Each instance and each prediction can be matched only once.

## How far the 665 best votes fell below the cutoff

| Per-instance highest vote, lower bound inclusive | Instances |
| --- | ---: |
| 0.00 to below 0.25 | 182 |
| 0.25 to below 0.50 | 126 |
| 0.50 to below 0.75 | 120 |
| 0.75 to below 0.90 | 237 |

The median was **0.52390**, with quartiles 0.23056 and 0.82166. P90 was 0.87888. Of these 665 instances, 428 had a best vote below 0.75. The forest vote is the mean positive fraction across the selected leaves of its 72 trees. Its calibration as a probability is untested. These post-hoc distributions describe only boxes covering labelled doors and therefore give no estimate of the extra false predictions at a different cutoff. The test set was not used to refit or select the cutoff.

## Why the two suppressions mattered

For each affected instance exactly one above-cutoff box covered it, with IoU 1.0 to its annotation. Its score was between 0.95914 and 0.98113. A higher-scoring retained proposal (0.99367) overlapped this box by 0.499250–0.499925, above the suppression threshold. The retained proposal’s IoU against the actual target fell in the same range, just below the 0.50 acceptance threshold. Neither retained suppressor was credited to another sliding instance. This explains the two outcomes under the registered rule. It supplies no estimate of whether changing NMS would improve overall precision.

## Reproduce

Use the [v2.6 dependency versions and commands](../door_recall_v26/README.md) to obtain the permitted author inputs, exact local split index and fitted model. The model SHA-256 is `fb812bf61a998beb3027a95aeddc606698a9a61598cb980f8597cb23ea6b5ec2`. Both programs validate the original test archive and split signatures. The following commands use an output directory outside the site. The first two commands produce and enrich the **same two files**.

```sh
mkdir -p /tmp/v26-diagnosis
python research/door_recall_v27/diagnose_v26.py /path/to/test.zip /tmp/split.json /tmp/private-model.json /tmp/v26-diagnosis/positive-ledger.json /tmp/v26-diagnosis/public.json --workers 4
python research/door_recall_v27/diagnose_scores.py /path/to/test.zip /tmp/split.json /tmp/private-model.json /tmp/v26-diagnosis/positive-ledger.json /tmp/v26-diagnosis/public.json --workers 4
cmp /tmp/v26-diagnosis/public.json site/data/door-diagnostics-v26.json
python research/door_recall_v27/diagnose_tests.py
```

The first pass compares every crop’s suppression and one-to-one results with the frozen v2.6 implementation. It records all above-threshold boxes on sliding-positive crops in original rank order. The separate score replay disables score-bound pruning and considers all 151,631 geometric candidates on those crops. Of them, 2,486 covered one or more sliding annotations. It evaluates every such candidate with the original forest, then verifies raw and above-cutoff reachability for every individual source instance. The false-positive and sensitivity metrics of the whole original pipeline remain available in the [v2.6 result](../../site/data/door-recall-v26.json).

The private ledger stores the original crop key and zero-based target index returned by the v2.6 source parser across all six door classes. It records geometric witnesses, maximum votes, passing and surviving ranks, credited indices and final predictions for each sliding-positive crop. These files are for reproduction and version-to-version pairing under the original data terms. Only aggregate counts, score statistics and suppression ranges are published. The same first-pass script supports `--negatives-only` to produce a separate private final-prediction map for all 2,523 crops with no sliding labels. Pass a different private ledger filename for that run. Its public output argument is unused.

To create and verify a private all-test prediction map (3,283 crops), run:

```sh
python research/door_recall_v27/diagnose_v26.py /path/to/test.zip /tmp/split.json /tmp/private-model.json /tmp/v26-diagnosis/complement.json /tmp/v26-diagnosis/public.json --negatives-only --workers 4
python research/door_recall_v27/diagnose_join.py /tmp/split.json /tmp/v26-diagnosis/positive-ledger.json /tmp/v26-diagnosis/complement.json /tmp/v26-diagnosis/all-predictions.json
```

The join requires disjoint and exhaustive crop membership and verifies the final sliding-box count, TP and FP against the v2.6 benchmark. A crop without a sliding annotation may contain other door types.
