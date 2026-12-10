# Reproduce the text model and inspect a handover

Both exercises run locally with Python 3.9 or later and its standard library. From the repository root, run the regression checks with `python3 -m unittest discover -s research -v`.

## Enquiry routing

The classifier suggests the first team to read a short incoming message. A coordinator can choose Estimating, Sales, Compliance or Production. In particular, assigning a message to Compliance says nothing about the performance of the opening in question.

```sh
python3 research/triage.py
```

The script fits multinomial naïve Bayes with add-one smoothing to 48 author-written messages. It uses 12 examples and three wording families per team in training. It evaluates on a further 24 messages across eight new families. Each family belongs to a single split, and duplicate normalised messages are rejected. The fixed records and splits can be inspected in [the enquiry dataset](data/enquiries.csv). These English examples were written by a single author for this project. Similar vocabulary occurs across families, as it would in messages about the same product.

| Intended team | Correct / held out | Precision | Recall |
| --- | ---: | ---: | ---: |
| Estimating | 5 / 6 | 1.00 | 0.83 |
| Sales | 6 / 6 | 0.67 | 1.00 |
| Compliance | 4 / 6 | 1.00 | 0.67 |
| Production | 5 / 6 | 0.83 | 0.83 |

Overall the model suggested the authored label for 20 of 24 held-out messages (83.3%, macro F1 0.8356). A majority-class baseline suggested Estimating on every test example and matched 6 of 24 (25%). All four classes tie for the largest training count, so the baseline breaks that tie using the documented class order. Two of the six Compliance messages, about evidence expiry and validity, were sent to Production and Sales. A package-cost comparison and a replacement-leaf request also went to Sales. The full error messages and confusion matrix are in the [model export](../site/sample/triage-model.json).

A field evaluation would need independently labelled incoming enquiries, multi-intent messages, project-level separation between training and test data, and a record of which referrals staff accepted or changed. The held-out set has six messages per class. Its four errors already show why a person reviews suggestions. The measured accuracy belongs to this fixture set only.

### Browser inference contract

The export's `format` is `leafline.triage.v1`. `classes` lists the four teams. `logPrior[label]` and `tokenLogProb[label][token]` contain natural logarithms rounded to nine decimal places. Lowercase the text, extract ASCII letter sequences with `/[a-z]+/g`, then sum the prior and each known token's weight for each class. Repeated words contribute repeatedly. Unseen words add zero to every class. If there are no known words, or the two highest scores differ by less than 1e-9, ask a person to choose a team. The scores are for ranking. They have no calibrated probability interpretation here. The browser can run the model from its downloaded parameters without a hosted AI service.

## Query an exported handover

Export a JSON handover from the browser's Handover view and save it in the working directory. The filename below is an example.

```sh
python3 research/handover.py import leafline-handover.json --db leafline.sqlite
python3 research/handover.py issues --db leafline.sqlite
python3 research/handover.py issues --db leafline.sqlite --snapshot 1
```

An import creates an immutable logical snapshot. The identifier printed in the terminal is the database's local snapshot number. Reimporting an identical semantic JSON document returns the same number. A changed document gets its own snapshot, including when only the original export timestamp changes. The issues command defaults to the most recently imported snapshot.

The archive stores the full JSON, original source records, rates, opening fields, linked specification evidence, row-level issues and review events. The primary key for an opening is its position within a snapshot, so duplicate or missing door IDs remain inspectable. A note or acknowledgement is retained independently of the status of a source issue. The issues command returns pack-wide holds first, followed by row-level issues. An empty list means the export recorded zero pack-wide holds. A null value means that an older or independently produced snapshot omitted this field. A pack-wide hold can block a budget even when every individual row has zero issues. Original source text, auxiliary fields and the complete archive are accessible from the full JSON.

For example, this query follows an open row issue to the schedule line and its matched specification records. Multiple specification records produce multiple result rows for that issue.

```sql
SELECT i.door_id, i.source_line, i.owner, i.message, e.spec_json
FROM open_issues AS i
LEFT JOIN spec_evidence AS e
  ON e.handover_id = i.handover_id AND e.position = i.position
WHERE i.handover_id = 1
ORDER BY i.position, i.seq, e.seq;
```

The importer uses parameterised statements, enforces foreign keys, serialises concurrent writers and stores each snapshot in one transaction. It checks the schema, timestamps, essential types and bounds, rejects repeated JSON keys and limits file reads to 48 MiB. It preserves user-entered material as data. External links and source attachments in an export are never fetched or executed by the importer. The archive is an ordinary local SQLite file. Its protections against later editing are those of the filesystem. Its digest detects repeated payloads and supplies no evidence of authorship or external approval.
