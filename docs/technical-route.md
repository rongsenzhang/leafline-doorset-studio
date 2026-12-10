# Leafline 1.0 · technical route

Design recorded on 10 December 2026 before implementation. Leafline is an independent application demonstrator for Leeds vacancy CSRIS1410. English is the working language for the public demo.

## Decision and scope

Follow a single estimator from receipt of a drawing pack to a reviewable internal quotation. Use a controlled, fictional West Wing pack so a reviewer can reproduce both a clean line and a disagreement. Procurement rates belong to the visitor. Company product literature provides context and a genuine example of ambiguity. Each source has an explicit identity. No partner drawing, live quotation, customer information or certificate is bundled.

## Delivery sequence

| Stage | Implementation and acceptance test |
|---|---|
| Discovery | Inspect the company sitemap, product ranges, public project evidence and competitors. Verify the supervisors’ stated professional roles. Trace the eight duties in the candidate brief to demonstrations and on-site work. |
| Ingest | Ship an authored PNG drawing, CSV schedule and line-oriented text specification. Parse quoted CSV and line numbers. Keep raw input alongside derived rows. Offer a browser-local pack importer and downloadable originals. |
| Interpret | Detect door-swing geometry from raster pixels. On the authored drawing only, associate candidates to known label positions. For a visitor plan, let a reviewer explicitly link a candidate to a schedule ID. Extract fields from controlled English and show the corresponding schedule and specification evidence. |
| Validate and design | Compare requirements and flag missing, unsupported, conflicting and orphan information. Show nominal door dimensions and finish as schedule data. Separate design intent and actual assembly evidence. Rerun after a documented source correction. |
| Estimate | Ask for per-unit leaf, frame, hardware, labour hours, hourly cost and markup. Calculate separate materials, labour, cost and quote-line totals. Identify excludes/holds and give the scope of every subtotal. Issue an internal budget draft only. |
| Transfer | Let estimating, compliance, production and sales record decisions locally. Export a handover JSON with the input documents, review trail, rates, exclusions and rule findings. Import that file into a SQLite database using Python for an independent traceability query. |
| Evaluate | Compare pixel detection with a simpler baseline against separately labelled authored cases. Compare a small supervised text-routing model with a simple baseline on held-out authored enquiries. Report denominators, failures and limits. Exercise the real browser entry points on desktop and narrow touch viewports. |
| Release | Publish source, docs, fixtures and reproducible tests in the applicant’s public repository. Serve the static site with GitHub Pages and mark the tested version v1.0.0. |

## Deployment and runtime

A buildless ES-module web application on GitHub Pages keeps inputs in the browser tab. A Python standard-library research package provides SQL persistence and repeatable analysis without requiring a publicly exposed server. The study uses a fitted enquiry-routing model, geometric vision and deterministic document reconciliation. Hosted language-model inference is outside v1.0. The same evidence checks would be required for any later extraction method.

## Candidate visit

1. Open the workspace and inspect the West Wing pack.
2. Select the door with the fire-rating conflict, compare source values and record a clarification.
3. Inspect an aligned line, enter rates, and see what is included in the internal budget draft.
4. Review the evaluation and public-source example, then export the handover and reproduce the SQL query.

## Field pilot after recruitment

The workflow is a discovery hypothesis. Map observed handoffs with the estimating, sales, compliance and production teams and agree the owner of each field. Secure permission to use revisioned historical enquiries, redact identifiers and split evaluation by project and revision family. Measure manual touch time, omissions, false clearances, extraction precision/recall and quoted-line variance against double-reviewed references. Record rework and the time spent reviewing exceptions. Test in shadow mode, staffed by a responsible reviewer, before any ERP or production release. Partner-specific drawings, product approvals, current evidence scope, price lists, integrations, adoption and benefits require partner validation.

## Released evidence

The [v1.0 walkthrough and duty matrix](../README.md) identifies each working feature. The [trial and transfer plan](pilot-and-transfer.md) proposes stage gates for the 32-month appointment. The source importer also supports an explicitly selected English-sentence mode for narrow performance and dimension declarations. Unrecognised qualifications return to review.

## Version 1.1 implementation

1. **Bring in public geometry.** Verify the Swiss Dwellings v3 archive checksum, extract source rows from three distinct sites, and publish the attributed subset together with a byte-for-byte reproduction command. Add a local FloorPlanCAD annotation reader with an explicit encoding choice. [Data and reproduction](../research/swiss_dwellings/README.md)
2. **Provide two review routes.** Open the D02 conflict directly for a commercial review and put baseline comparisons and missed cases one click from the landing page. Use a charcoal header, a restrained red accent and original architectural imagery. [Professional and company sources](supervisor-research.md)
3. **Introduce optional language-model assistance.** Serve the public application from GitHub Pages. A Cloudflare Worker with a server-side secret sends explicit requests to the OpenAI Responses API. The public case review cites exact source lines. A separate enquiry form takes one explicitly submitted excerpt, checks returned text spans and shows their revision context. SQLite-backed Durable Objects bound inference usage. Prices, review holds and file imports stay in the browser. [Worker deployment and data handling](../worker/README.md)
4. **Verify and release.** Exercise both browser engines locally at phone and desktop sizes, test request guards against SQLite, verify links and check the deployed application and inference endpoints. Publish the version alongside its source and research notes.
