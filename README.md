# Leafline · Doorset review studio

[Open the live studio](https://rongsenzhang.github.io/leafline-doorset-studio/) · [Walk the D02 enquiry](https://rongsenzhang.github.io/leafline-doorset-studio/#case-D02) · [Check D05 hardware](https://rongsenzhang.github.io/leafline-doorset-studio/#case-D05) · [Explore public floor geometry](https://rongsenzhang.github.io/leafline-doorset-studio/evidence.html) · [Inspect the methods](https://rongsenzhang.github.io/leafline-doorset-studio/#methods)

Leafline follows a bespoke timber doorset from a floor-plan mark to an internal budget line. It is an independent, AI-assisted application project for the University of Leeds / Decrobond Knowledge Transfer Partnership, vacancy CSRIS1410. A reviewer can use it on a phone or computer without signing in.

## Review v2.8

[Choose a review path](https://rongsenzhang.github.io/leafline-doorset-studio/#workflow) · [17 capabilities and outstanding evidence](https://rongsenzhang.github.io/leafline-doorset-studio/audit.html#matrix) · [中文审核与验证记录](docs/v2.8-audit.zh-CN.md)

- **Estimating and operations.** Follow [five project marks across two levels](https://rongsenzhang.github.io/leafline-doorset-studio/intake.html#mixed-marks), then try the separate [L1-04 technical review](https://rongsenzhang.github.io/leafline-doorset-studio/assembly.html#combined). Change the closer or threshold and send the findings to handover. [Compare workshop sequences](https://rongsenzhang.github.io/leafline-doorset-studio/trial.html#capacity) to see why a smaller lot can help or hurt delivery.
- **Research and evaluation.** Review [four sliding doors](https://rongsenzhang.github.io/leafline-doorset-studio/door-recall.html?example=v27#review), investigate [4,182 missed swing doors](https://rongsenzhang.github.io/leafline-doorset-studio/sliding-doors.html#residual) and inspect [18 synthetic extraction cases](https://rongsenzhang.github.io/leafline-doorset-studio/extraction.html). The field-level evaluation uses archived service responses. Opening these results does not call an AI provider.
- **Scope.** The [combined review](docs/assembly-review.md) tests one documented configuration and keeps the human decision open. Workbook exports are for review. Prices, workshop times and savings scenarios are illustrative.

## Verify the architecture on public records

The [v2.7 sliding-door check](https://rongsenzhang.github.io/leafline-doorset-studio/sliding-doors.html) follows the earlier misses through scoring, suppression and matching. Compare boxes recovered by rescoring and by new geometry, and review a measured example. [中文验证记录](docs/v2.7-validation.zh-CN.md)

The [v2.6 drawing review](https://rongsenzhang.github.io/leafline-doorset-studio/door-recall.html) compares missed doors and false positives on a frozen holdout, opens a detector receipt and traces fire evidence on public drawings and IFC controls. [中文验证记录](docs/v2.6-validation.zh-CN.md)

The [v2.5 evidence audit](docs/v2.5-audit.zh-CN.md) distinguishes usable v2.4 features, sample-only validation and missing capabilities. Try the [door detection holdouts](https://rongsenzhang.github.io/leafline-doorset-studio/public-geometry.html), [205-door IFC/BCF handover](https://rongsenzhang.github.io/leafline-doorset-studio/public-bim.html), [real drawing revisions and site tasks](https://rongsenzhang.github.io/leafline-doorset-studio/field-evidence.html), [the official UK school specification](https://rongsenzhang.github.io/leafline-doorset-studio/public-spec.html) and [supplier rates](https://rongsenzhang.github.io/leafline-doorset-studio/public-rates.html). The [Chinese itemised audit](docs/v2.5-audit.zh-CN.md) lists what each partner team must supply before industrial acceptance.

## Read an enquiry pack

Use [Intake](https://rongsenzhang.github.io/leafline-doorset-studio/intake.html) for real PDF text and path geometry, native Excel sheets and controlled text clauses. Select the current and earlier sheet to compare cell values. The reader joins by project, floor and mark and preserves duplicates for review. The same interface reads a structured DXF, IFC or OCR receipt. [Local conversion and verified fixtures](research/drawing-sources.md)

## From product question to evidence

Open the [assembly reviews](https://rongsenzhang.github.io/leafline-doorset-studio/assembly.html) for D03 acoustics, D08 FD90 hardware and D11 installation scope. Each exercise links to its public sources and records the question that needs an accountable technical decision. The [dated source register](https://rongsenzhang.github.io/leafline-doorset-studio/register.html) distinguishes certificate listings, individual report references and controlled project evidence.

## Cross-team handover

Open [Team handover](https://rongsenzhang.github.io/leafline-doorset-studio/handover.html) from a worked D02 revision, a D05 check, an assembly finding or a reconciled intake. Choose Estimating, Technical or Commercial, save a decision and record why it changed. Download the estimator/RFI draft, a review-only BOM in JSON or CSV, or a traceability record with eight unassessed installation questions. A locally generated QR carries an anonymous opening locator. A second browser needs the matching traceability file to display that opening and its history.

## Evaluate the operating model

The [operations trial](https://rongsenzhang.github.io/leafline-doorset-studio/trial.html) replays real detector outputs from five authored drawings. Adjust the first-pass template cutoff to see workload and outstanding marks. Change explicit time and cost assumptions to explore capacity, rework and material exposure. A separate two-stage workshop model schedules batches subject to available stations and keeps the D02 technical hold out of the queue. A local paired-pilot CSV compares manual, rules-only and assisted reviews by project and pack.

The [release blueprint](docs/blueprint.md) maps each architecture layer to working software, tests and partner evidence needed for an industrial pilot. The [first 90 days and 32-month work packages](https://rongsenzhang.github.io/leafline-doorset-studio/trial.html#transfer) describe prospective acceptance checks.

## Public data and assisted review

The [full Swiss floor catalogue](https://rongsenzhang.github.io/leafline-doorset-studio/swiss-catalogue.html) indexes all 13,905 floor keys in the v3 geometry table. It includes 346,079 ordinary-door and 108,776 entrance-door records. A [local SQLite importer](research/swiss_dwellings/full-database.md) also preserves every original field from all four published CSV tables, including simulations and location ratings.

The [public evidence viewer](https://rongsenzhang.github.io/leafline-doorset-studio/evidence.html) opens three floors from **Swiss Dwellings v3**. Select a floor and a door to see its original CSV row and polygon coordinates. The 518 retained polygons include **62 ordinary doors and 23 entrance doors**. Leafline redraws the publisher's geometry and credits the authors under CC BY 4.0. These are ground-truth geometry records. Detection performance is measured separately on the five drawing fixtures. [Source, selection and exact reproduction](research/swiss_dwellings/README.md)

A local [FloorPlanCAD batch reader and full counts](research/floorplancad.md) processed all 15,663 drawing crops in the updated release. It found 41,165 labelled door instances across six classes. A drawing crop may overlap content elsewhere in the source. The count describes annotations per drawing, not unique physical doors across construction projects. The public repository distributes the reader and aggregate results.

The FloorPlanCAD area explains six door classes and lets a visitor count labelled instances in a locally held annotated SVG. The reader groups primitives by instance and reports ambiguous or missing IDs. In a single author-distributed test crop, the browser reader and an independent XML count both found 8 single, 3 double and 2 sliding-door instances. [Reproduce this check](research/floorplancad.md). Select the raw or remapped encoding from the export. The site distributes its own reader and links to the research source. The publisher applies CC BY-NC 4.0 to its annotations and website and reserves the underlying drawings to their respective owners. [FloorPlanCAD terms](https://floorplancad.github.io/#license) · [Class mapping](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/config/anno_config.py)

On the original West Wing pack, select a door and ask the optional OpenAI reviewer for a clarification or a handover question. The reply shows its source lines and whether it was newly generated or retrieved from the shared cache. The server accepts a published example door ID and a review task. Visitor files, notes and rates stay in the browser. The key is stored as a secret on the separate Leafline Cloudflare Worker. Rule checks and budget calculations run locally and retain control of every hold. [Worker source and deployment](worker/README.md)

On the [enquiry extraction page](https://rongsenzhang.github.io/leafline-doorset-studio/#enquiry), visitors can write an example of their own. After explicit consent, the Worker sends that excerpt to OpenAI. Each accepted field links to a verbatim span and distinguishes a current request, superseded wording or uncertainty. A local pass checks literal FD mentions even when the model overlooks one. A recorded run on the public D07 example can be inspected without using the live allowance. Uploaded files are never used to fill this form. The Worker keeps usage counters and discards excerpt content after processing. The live workflows request GPT-6.2 Sol. All visitors share 30 custom extraction attempts per UTC day, resetting at 00:00 UTC. No cumulative version limit applies.

The commercial walkthrough starts at the specific D02 discrepancy and leads to its pricing consequence. The research walkthrough opens the benchmark, its baseline and its failures. The charcoal navigation, light surfaces, limited red accent and original architectural photograph reflect Decrobond’s public visual language. These are design choices informed by the two supervisors’ professional responsibilities. [Professional evidence](docs/supervisor-research.md)

## A three-minute review

1. Open **Review D02 enquiry**. Compare the Rev B door schedule (FD30S) and specification (FD60S). The worked budget covers two of the four openings shown on drawing W-101. D01 contributes £220.00 and D02 is held.
2. Select **Raise clarification RFI**, then **Record reply and apply Rev C**. Inspect the fictional customer reply and switch between the two source revisions. The change resolves the requested rating. D02 stays outside the subtotal until the estimator applies the dated sample rate.
3. Select **Recalculate provisional budget**. D01 retains £220.00, D02 adds £343.75 and the provisional subtotal becomes £563.75. Technical assembly review remains open. Download the RFI and budget CSVs or the JSON handover with all four snapshots, source locators and exclusions. The case saves its step in this browser. Use **Restart this case** to replay it.
4. Open **D05 hardware**. The authored leaf dimensions of 1,150 mm and 86 kg exceed the ZDC0024 catalogue maxima by 50 mm and 6 kg. Try 1,100 mm and 80 kg, clear the weight, or change the width basis to structural opening. Each outcome links to the [manufacturer’s sheet, page 1](https://decrobond.co.uk/wp-content/uploads/2023/04/Ironmongery.pdf#page=1).

Both cases run in the browser without an API request. The [case source pack](site/sample/v2) includes a searchable vector drawing, a two-revision Excel schedule, a customer reply, the budget policy and dated training rates. The worked D02 JSON uses `leafline.worked-quote.v2`. **Workspace** remains available for visitor-supplied packs and exports the `leafline.handover.v1` record consumed by the SQLite importer.

For a revision exercise, use **Revise source text** and record the reason for a change to the fictional specification. The prior texts and rates remain in the handover and the revised openings require pricing again. For a new pack, download the sample files from **Import pack**. A visitor drawing starts with unlabelled candidates. The reviewer can link, exclude or manually add a mark. The optional English input mode recognises the example sentence patterns.

## How the studio demonstrates the eight duties

| Duty from the brief | Inspect in Leafline | Evidence requiring an industrial pilot |
| --- | --- | --- |
| Lead the integrated technical build | One path from raster detection to a nominal door elevation, specification reconciliation, cost build-up and budget export. | Approved assembly configuration, company data and permission to issue a quotation. |
| Analyse the business process | [Business research](docs/company-and-market.md) and [discovery and delivery map](docs/pilot-and-transfer.md). | Observe real handoffs and establish a manual baseline. |
| Develop and evaluate appropriate methods | Pixel-template baseline vs arc detector, source-preserving parser and rules, supervised team routing vs a majority baseline. [Evaluation](https://rongsenzhang.github.io/leafline-doorset-studio/#methods) | Project-separated drawings and enquiries labelled independently by specialists. |
| Extract, match and validate | Select D02 and D03, follow the discrepancy and see which team needs to act. [Rule definitions](docs/rules.md) | Verify the particular tested assembly, permitted scope and actual product evidence. |
| Integrate formats with traceability | PNG/JPEG, CSV, TXT, JSON, Python and SQL. Per-line source locations, revision snapshots, candidate coordinates, drawing SHA-256 when available, explicit rates and budget exclusions. | Native CAD/PDF, ERP and document-control integrations. |
| Work with researchers and industry to establish viability | Reproduce measured failures, inspect the public-source ambiguity and review the proposed pilot design. [Supervisors’ published work](docs/supervisor-research.md) | Joint acceptance thresholds, cost of review, benefit and operating cost. |
| Engage estimating, sales, compliance and production | Role-attributed notes, clarification CSV, held-line register and handover record. [Role-based trial](docs/pilot-and-transfer.md) | Staff participation, sign-off authority, adoption and changes requested by users. |
| Manage delivery, communicate and transfer knowledge | Versioned release, technical route, tests, data contracts, reproduction steps and staged transfer plan. | Training, ownership, operating support and sustained use in the business. |

## What the evidence supports

| Test | Observed result |
| --- | --- |
| Pixel detection on five authored challenge drawings, 14 labelled doors | Leaf-and-arc method 11 true detections, 2 false detections, 3 misses. Straight-edge baseline 10 true detections, 170 false detections, 4 misses. [Case data](site/sample/vision-evaluation.json) |
| Team routing on 24 held-out authored messages | Multinomial naïve Bayes matched 20 labels. The majority baseline matched 6. Four cases were misrouted, including two of six Compliance enquiries. [Labels, scores and errors](research/README.md) |
| Interactive sample | Four marks on the display drawing. D01 and D04 have aligned checked fields. D02 has a fire-rating conflict. D03 lacks an acoustic target and a supporting reference. [Sample sources](site/sample) |

The West Wing project, identifiers, rates entered for testing and labelled evaluation data are exercise material. The architectural hero is an original AI-generated material study. Public company projects, product pages and certification documents are separately cited in the field research. Leafline checks data consistency. Approval of fire/acoustic performance or a buildable design needs the applicable configuration-specific evidence and a competent decision. The public demo contains no Decrobond price book, partner enquiry or measured company ROI. The core workspace runs locally. The optional sample review uses a server-side OpenAI integration.

Visitor-supplied workspace data lasts for the browser tab. The browser reads visitor files locally. The eight public sample-review tasks share validated answers across visitors. Enquiry excerpts are a separate opt-in operation and their answers are never shared or cached by the app. Export a handover to retain your review and keep the original drawing alongside it. The JSON describes the drawing and its marks. The original image is a separate file. Role selections are exercise labels.

## Run and reproduce

Serve the static files over HTTP with Python 3, then open <http://localhost:8000>.

```sh
python3 -m http.server 8000 --directory site
```

Run code and research checks with Node.js 22+ and Python 3.9+. The image checks additionally require Pillow. Set the PYTHON environment variable for the vision tools if your Pillow installation is in another interpreter.

```sh
node --test tests/*.test.mjs
python3 -m unittest discover -s research -v
python3 -m unittest discover -s research/swiss_dwellings -v
node vision/check-sample.mjs
node vision/evaluate.mjs
```

The browser smoke test launches a local static server, exercises desktop and mobile viewports, downloads the budget and handover, then runs the SQLite importer. It requires Playwright and Chromium. An existing installation can be pointed to with PLAYWRIGHT_PATH and QA_BROWSER_PATH. QA_BASE_URL runs the same test against a published site.

```sh
node tests/browser-smoke.mjs
QA_BASE_URL=http://localhost:8000/ node tests/v2-browser.mjs
python3 research/handover.py import leafline-handover.json --db leafline.sqlite
python3 research/handover.py issues --db leafline.sqlite
```

The [vision study](vision/README.md) describes image limits, scale and matching. The [Python and SQL guide](research/README.md) explains model fitting, archived snapshots and queries. GitHub Pages serves the site directory. The optional API runs on Cloudflare Workers. Research files, originals and [the release](https://github.com/rongsenzhang/leafline-doorset-studio/releases/tag/v2.7.0) live in this repository.

## Research and implementation notes

- [Leeds vacancy, appointment and selection criteria](docs/role-and-evidence.md)
- [Company, market, site coverage and competing offers](docs/company-and-market.md)
- [Supervisors, academic work and design implications](docs/supervisor-research.md)
- [Technical route](docs/technical-route.md) and [pilot and knowledge transfer](docs/pilot-and-transfer.md)
- [中文岗位分析与演示指南](docs/application-guide.zh-CN.md)
- [Artwork provenance](docs/artwork.md)
