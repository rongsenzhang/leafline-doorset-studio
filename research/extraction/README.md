# Enquiry extraction evaluation

[Open the results and inspect the clauses](https://rongsenzhang.github.io/leafline-doorset-studio/extraction.html) · [Download the machine-readable assessment](../../site/data/enquiry-extraction-v28.json)

On 13 December 2026, we sent 18 original synthetic snippets once each, in order, to the studio’s existing `/extract` service. All 18 returned HTTP 200 with `mode: live`, `model: gpt-6.2-sol` and `revision: extract-v1.1`. These are the model alias and policy revision reported by the service. The payload contains the verified Worker output. Raw model generations, rejected candidate text, token consumption and exact model snapshots are unavailable.

## Reproduce the published numbers offline

Run these commands from the repository root with Node 22 or newer. They use only archived responses. The browser test takes the same QA environment as the other studio tests, including a local server or the published Pages URL. It intercepts the single submission and replays the E10 recording.

```sh
node research/extraction/build.mjs
git diff --exit-code -- site/data/enquiry-extraction-v28.json site/extraction.html
node --test tests/extraction.test.mjs tests/extract.test.mjs
node tests/extraction-browser.mjs
```

The [labels](corpus.mjs) were written before collection. The corpus hash is SHA-256 of the UTF-8 encoding of the compact JSON produced by `JSON.stringify(prepareCorpus())`. Each receipt records the hash, request start time in UTC, HTTP status and returned JSON. No headers, tokens or visitor submissions are included. The hash binds each receipt to the intended input set. It cannot by itself authenticate a service response.

## Interpret the scores

- **Strict match.** One correct field name, one accepted literal span at the exact labelled location, and the expected context (requested, superseded or uncertain). Each gold occurrence can be used once. Offsets are zero-based JavaScript UTF-16 code units and exclude the end. The predeclared alternatives allow a short mark or a full phrase, for example “D21” and “door D21”. Both point to the same occurrence.
- **Error accounting.** A wrong context or incomplete quote adds one false positive and one false negative. Traces have separate flags for unanchored text, unexpected spans, wrong context and misses. Span-only scoring ignores context. F1 is 2TP / (2TP + FP + FN). Undefined ratios are null. Missing responses remain outside the scoring denominators and are recorded separately.
- **Abstention.** A clause with no requested field counts as withholding a current instruction. This includes a response with only uncertain or superseded evidence. Completely empty responses are counted separately. An empty response can still miss an important unresolved target. API failures and provider refusals are separate events.
- **Attribution.** The service applies exact quotation checks, context rules and a literal fire-code scan after a structured model response. Five of the 48 excerpts came from that scan alone. Every returned excerpt matched source characters, including one clipped rating. These figures measure the published pipeline. They cannot establish how often the underlying model fabricated a suggestion.
- **Post-hoc browser check.** E10 returned “FD 60” for “FD 60 S”. The browser now holds the separated suffix for review and shows the source text. The archived Worker outcome remains intact. Replaying this change on the same data removed the one erroneous current claim. The incomplete span still fails strict scoring. Independent evaluation of the new guard on unseen documents remains outstanding.

The clauses test unit conventions, revisions, contradictory instructions, non-standard marks, unresolved targets and irrelevant text. The labels reflect one authored interpretation. The exercise provides no estimate of performance on real enquiry packs or evidence of product compliance.

## Optional new live measurement

Only the service operator should use this command with an agreed allowance. The script sends the 18 synthetic texts serially to the existing service. It can consume up to 18 of the 30 daily shared attempts. It stops on the first failed request and refuses to overwrite an existing capture. A fresh run may yield different answers. The second command scores that run to standard output and leaves the published study intact.

```sh
node research/extraction/collect.mjs --use-18-shared-attempts /tmp/leafline-new-capture.jsonl
node research/extraction/build.mjs /tmp/leafline-new-capture.jsonl > /tmp/leafline-new-results.json
```
