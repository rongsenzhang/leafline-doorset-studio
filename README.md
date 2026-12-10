# Leafline · Doorset review studio

[Open the live studio](https://rongsenzhang.github.io/leafline-doorset-studio/) · [Try the drawing workspace](https://rongsenzhang.github.io/leafline-doorset-studio/#workspace) · [Inspect the methods](https://rongsenzhang.github.io/leafline-doorset-studio/#methods)

Leafline follows a bespoke timber doorset from a floor-plan mark to an internal budget line. It is an independent, AI-assisted application project for the University of Leeds / Decrobond Knowledge Transfer Partnership, vacancy CSRIS1410. A reviewer can use it on a phone or computer without signing in.

## A three-minute review

1. Open **Drawing review** and choose **D02 · Consultation room**. Compare the drawing mark, CSV line 3 (FD30S) and specification line 2 (FD60S). Add a note asking Compliance which revision governs. The question remains open until the source changes.
2. Open **Budget draft**. Select **D01 · Meeting room** and enter six estimates of your own. Inspect materials, labour, markup and the included subtotal. Entering rates on D02 still leaves that line outside the budget. The CSV includes held and unpriced lines with their status.
3. Open **Handover** and export the clarifications or the full JSON review record. The Python importer preserves the text, drawing fingerprint, positions, draft, decisions and review history in SQLite.
4. Open **Methods** to inspect all five vision cases, compare routing against a baseline, and try a held-out message the classifier misroutes. **Field notes** connects the exercise to the published company context.

For a revision exercise, use **Revise source text** and record the reason for a change to the fictional specification. The prior texts and rates remain in the handover and the revised openings require pricing again. For a new pack, download the sample files from **Import pack**. A visitor drawing starts with unlabelled candidates. The reviewer can link, exclude or manually add a mark. The optional English input mode recognises the example sentence patterns.

## What each responsibility looks like in v1.0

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

The West Wing project, identifiers, rates entered for testing and labelled evaluation data are exercise material. The architectural hero is an original AI-generated material study. Public company projects, product pages and certification documents are separately cited in the field research. Leafline checks data consistency. Approval of fire/acoustic performance or a buildable design needs the applicable configuration-specific evidence and a competent decision. The public demo contains no Decrobond price book, partner enquiry or measured company ROI. No hosted model or API key is needed.

Work in the tab is temporary. Files are read by the browser, with no upload endpoint, account, analytics or shared workspace. Export a handover to retain your review and keep the original drawing alongside it. The JSON describes the drawing and its marks. The original image is a separate file. Role selections are exercise labels.

## Run and reproduce

Serve the static files over HTTP with Python 3, then open <http://localhost:8000>.

```sh
python3 -m http.server 8000 --directory site
```

Run code and research checks with Node.js 22+ and Python 3.9+. The image checks additionally require Pillow. Set the PYTHON environment variable for the vision tools if your Pillow installation is in another interpreter.

```sh
node --test tests/*.test.mjs
python3 -m unittest discover -s research -v
node vision/check-sample.mjs
node vision/evaluate.mjs
```

The browser smoke test launches a local static server, exercises desktop and mobile viewports, downloads the budget and handover, then runs the SQLite importer. It requires Playwright and Chromium. An existing installation can be pointed to with PLAYWRIGHT_PATH and QA_BROWSER_PATH. QA_BASE_URL runs the same test against a published site.

```sh
node tests/browser-smoke.mjs
python3 research/handover.py import leafline-handover.json --db leafline.sqlite
python3 research/handover.py issues --db leafline.sqlite
```

The [vision study](vision/README.md) describes image limits, scale and matching. The [Python and SQL guide](research/README.md) explains model fitting, archived snapshots and queries. Only the site directory is deployed to GitHub Pages. Research files, originals and [the release](https://github.com/rongsenzhang/leafline-doorset-studio/releases/tag/v1.0.0) live in this repository.

## Research and implementation notes

- [Leeds vacancy, appointment and selection criteria](docs/role-and-evidence.md)
- [Company, market, site coverage and competing offers](docs/company-and-market.md)
- [Supervisors, academic work and design implications](docs/supervisor-research.md)
- [Technical route](docs/technical-route.md) and [pilot and knowledge transfer](docs/pilot-and-transfer.md)
- [中文岗位分析与演示指南](docs/application-guide.zh-CN.md)
- [Artwork provenance](docs/artwork.md)
