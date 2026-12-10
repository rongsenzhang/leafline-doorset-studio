# Public school doorset type evidence

The Department for Education published its employer’s requirements for England’s School Buildings Construction Framework 2025 on 11 February 2026. This check uses one document from that publication, the January 2026 *Technical Manual*, edition C01. Table 6 spans pages 128–133. The two selected rows are on page 128 and their numbered notes are on page 134. Page 587 states the Crown copyright and Open Government Licence v3.0 terms. Contains public sector information licensed under the Open Government Licence v3.0. [Publication record](https://www.gov.uk/government/publications/design-standards-employers-requirements) · [Original PDF, page 128](https://assets.publishing.service.gov.uk/media/6971f649d8adeaf266040501/ER-DFE-XX-XX-T-X-0201-Technical_Manual-A-C01.pdf#page=128) · [Licence](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/)

## What the check establishes

| Source type | Effective clear width | Durability class | Strength class | Vision-panel cell | Ironmongery set | Evidence to retain |
| --- | ---: | ---: | ---: | --- | --- | --- |
| D01, medical, sick and therapy rooms | 825 mm | 5 | 3 | No | a | Note 4 adds a qualification involving Approved Documents B and M. The closer-note cell is marked “n/a”. |
| D02, general teaching and other listed rooms | 825 mm | 5 | 3 | Yes | a | The area cell lists exceptions and additional rooms. The closer note applies to classroom doors and depends on the fire strategy. |

The room descriptions above are shortened. The source register provides the full area cell’s coordinates and normalized-text SHA-256. The superscript 5 beside each type points to the hygrothermal class on page 134. It is distinct from the mechanical durability value in the fourth column. The effective clear width concerns usable passage. Nominal leaf and structural opening dimensions would require their own source and measurement basis.

West Wing has an authored project opening D02. Its project schedule supplies a mark, location and revision, and supplies no reference linking it to DfE type D02. The UI reads the real Rev B project record and checks the identifier collision. The result leaves the assigned field list empty and grants no pricing or production authority. This benchmark samples two generic type rows and five notes. It does not establish a contract’s applicability, ingest NBS content, infer a fire rating or validate a manufactured door.

## Rebuild the observations

From the repository root, with Python 3.11+ and curl:

```sh
python -m pip install -r research/public_spec/requirements.txt
curl --fail --location --output /tmp/dfe-manual-c01.pdf 'https://assets.publishing.service.gov.uk/media/6971f649d8adeaf266040501/ER-DFE-XX-XX-T-X-0201-Technical_Manual-A-C01.pdf'
python research/public_spec/extract.py /tmp/dfe-manual-c01.pdf /tmp/dfe-two-rows
diff -rq site/data/public-spec /tmp/dfe-two-rows
node --test tests/public-spec.test.mjs
```

The original has 6,706,453 bytes and SHA-256 `f29a54e4ab630a5b5d95e6c8c1c0c52a730f8c7a2cfef3314924f83bf155ed21`. The extractor checks that fingerprint before opening the PDF. It validates the printed column headers, reads both type rows by their actual table-cell boundaries, records top-left coordinates in PDF points, identifies five numbered notes, and crops two strips directly from rendered page 128. The source text digests normalize whitespace only. The two PNGs are unaltered cell-image crops. Their pixels can vary slightly with the graphics runtime. The supplied dependency versions produced the distributed manifest and images.

The [interactive page](../../site/public-spec.html) displays the source values and rendered evidence before any file is selected. A visitor may select a locally saved copy of the same PDF to verify its fingerprint and independently extract fourteen cells with PDF.js. Each row contributes the type code with its superscript, five field values and the closer-note cell. Files stay on the device, and the checker accepts only the fixed source edition. To run the same check in a browser, serve `site/` and install Playwright:

```sh
QA_BASE_URL=http://127.0.0.1:8000/ QA_DFE_MANUAL=/tmp/dfe-manual-c01.pdf QA_BROWSER=chromium node tests/public-spec-browser.mjs
QA_BASE_URL=http://127.0.0.1:8000/ QA_DFE_MANUAL=/tmp/dfe-manual-c01.pdf QA_BROWSER=webkit node tests/public-spec-browser.mjs
```

An external Chromium executable can be supplied through `QA_BROWSER_PATH`. Leave it unset for Playwright WebKit. The browser suite checks the same project mark, the alternate type, a rejected file, the printed evidence image and optionally the actual 587-page PDF on 320, 390 and 1,440 px viewports.
