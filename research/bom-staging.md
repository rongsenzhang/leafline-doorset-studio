# Import a production review BOM into SQLite

The staging loader takes the JSON downloaded under **Production review BOM → Download BOM JSON** in the team handover. It runs locally with Python 3.9+ and the standard library. It preserves the evidence an estimator or production reviewer received. Manufacturing release, component SKU, component quantity and machining dimensions must retain their unapproved or unknown values. [Open team handover](https://rongsenzhang.github.io/leafline-doorset-studio/handover.html)

From the repository root, substitute the path to the downloaded file.

```sh
python3 research/bom_staging.py --db staging.sqlite import ./my-production-review.json
python3 research/bom_staging.py --db staging.sqlite status
```

Each status row shows one project, floor and opening in a particular snapshot. Use the trace ID printed by the command to select one opening.

```sh
python3 research/bom_staging.py --db staging.sqlite status --trace DEMO-3F6B93C9D5E07185-002
```

The example ID belongs to the published D02 repriced case. Its three review categories share that opening trace. On a visitor enquiry, the same door mark on two floors has two distinct traces. Nullable floor values remain unknown for standalone component examples. A recorded width such as “926 mm” retains its original type and text alongside separate nominal and manufacturing fields. Budget unit allowances use integer pence and the exporter’s rate ID.

Every successful import creates an immutable snapshot or recognises the existing identical export. Key order and whitespace in the input JSON do not affect this comparison. A new upstream case digest creates another snapshot, even if a revision label repeats. Changed content claiming an existing digest is rejected. Validation and insertion share one SQLite transaction, including the row-to-source links. The digest supplied by the exporter identifies an upstream case. This loader independently hashes the BOM content and checks local consistency. Authenticating a partner’s identity or checking external source documents requires a separate process.

## Inspect the source of a review row

The original semantic JSON is in `bom_snapshots.payload_json`. Individual review categories, ordered source references and exact locators can also be queried as ordinary tables. The composite join below keeps sources scoped to the imported snapshot. Replace the trace ID with the required opening.

```sql
SELECT s.revision, l.project, l.level, l.opening, l.category,
       e.title, e.locator, e.document_sha256, e.quote
FROM bom_lines AS l
JOIN bom_snapshots AS s USING (snapshot_id)
JOIN bom_line_sources AS j USING (snapshot_id, line_number)
JOIN bom_sources AS e USING (snapshot_id, source_id)
WHERE l.trace_id = 'DEMO-3F6B93C9D5E07185-002'
ORDER BY l.line_number, j.ordinal;
```

Six tests cover real browser-export contracts, version history, concurrent retries, source scope, preservation of unknowns and rollback after a bad later row. The integration test uses the project’s Node runtime to exercise the same export function as the download button. The loader itself only uses Python. Production ERP mappings and system authorisation remain partner integration work.

```sh
python3 -m unittest discover -s research -p test_bom_staging.py
```
