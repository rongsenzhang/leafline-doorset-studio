# An official compartment diagram with two labelled doorset openings

[Open the interactive figure](../../site/fire-reference.html). The Ministry of Housing, Communities and Local Government’s Approved Document B applies to England. The source is Volume 2 for buildings other than dwellings, 2019 edition incorporating the 2020, 2022, 2025 and 2026 amendments, collated with the 2029 amendments. The GOV.UK listing was updated on 16 September 2026. The file was checked on 10 December 2026. The source diagram is an example of a refuge formed by compartmentation. It carries no project, floor, individual door reference, installation measurements or prescribed rating in minutes. [Official publication and history](https://www.gov.uk/government/publications/fire-safety-approved-document-b) · [Official PDF, Diagram 3.1](https://assets.publishing.service.gov.uk/media/6aa3bb7492e72b8ac437f145/AD_B2_2026.pdf#page=42)

## Source-to-clause trace

| Source | PDF / printed page | What can be traced |
| --- | --- | --- |
| §3.5(a) | 41 / 29 | The paragraph explicitly refers to Diagram 3.1 as an example of using a compartment as a refuge. |
| Diagram 3.1 | 42 / 30 | Two Fd marks appear in interruptions in the partition between compartments A and B. Its note explains the need for two openings in the illustrated arrangement. A third Fd mark appears in the legend. |
| §8.30(a–b) | 84 / 72 | Under a shared-building or separate-occupancy boundary scenario, the guidance addresses an escape doorset matching the wall performance and fitted in line with Appendix C. A compliant pipe is a separately listed opening. |
| §8.31(a–e) | 84 / 72 | For other compartment walls or compartment floors, item (a) refers doorsets to Appendix C. Different provisions cover non-door penetrations and other listed openings. |
| Table C1 row 1 | 179 / 167 | For a door in a compartment wall separating buildings, the table matches integrity to the wall and gives a minimum of 60 minutes. This value is displayed only under the separate-buildings hypothesis. The diagram supplies no wall rating or property boundary. |
| Future Table C1 | 183 / 171 | The PDF dates the later version from 2 September 2029. The earlier table is headed as effective through 1 September 2029. The UI keeps the future table outside the present evidence receipts. |

The default receipt cites only §3.5 and Diagram 3.1 and carries the note’s two-door requirement for this example. The index of clauses in Section 8 and Table C1 is a reviewer’s conditional cross-reference. The project fire strategy, occupancy boundaries, applicable edition, dates and transitional arrangements require their own evidence. The tool leaves project door mark, required rating, product and release authority unassigned for every choice. The presence of an escape route on this drawing cannot establish which Table C1 row applies to another project.

## Reproduce from the original bytes

The original file has **2,546,306 bytes**, 224 PDF pages and SHA-256 `106cfbd5d5cafdae8f38f12b93fc6f43ff08ef74533d9159f4981375b55ef927`. Run from the repository root:

```sh
python -m pip install -r research/fire_reference_v26/requirements.txt
curl --fail --location --output /tmp/adb2-2026.pdf https://assets.publishing.service.gov.uk/media/6aa3bb7492e72b8ac437f145/AD_B2_2026.pdf
python research/fire_reference_v26/extract.py /tmp/adb2-2026.pdf /tmp/adb2-figure
diff -rq site/data/fire-reference-v26 /tmp/adb2-figure
node --test tests/fire-reference.test.mjs
```

The Python reader checks source bytes before parsing. On PDF page 42 it selects the plan separately from the printed legend, identifies both A/B labels, finds exactly two Fd text marks in the plan and one in the legend, and reads three green filled vector rectangles along the wall. It verifies that each plan mark fits between the neighbouring wall segments and that its horizontal centre falls within both segment widths. All geometry is recorded in PDF points measured from the top left. Source coordinates describe the published graphic, with no project dimensions inferred. The extractor checks the note requiring both doorsets and the printed wall legend. It checks the European and national integrity cells in the specific Table C1 row for a wall separating buildings. The manifest includes the two wall gaps, the wall segments, word bounds, and normalized text checksums for seven source pages. The two PNGs are cropped from the PDF render. Original glyph extraction artefacts, including the missing i in some graphical “fire” labels, are tolerated only for this fingerprinted edition.

Visitors can select a locally saved original PDF. A second reader using PDF.js checks its checksum, both plan labels’ precise positions, the separate legend and clause markers on pages 41, 84, 179 and 183. The selected evidence downloads as JSON with its source and assumptions. Files stay on the visitor’s device. To run these checks on the actual PDF with Playwright, serve `site/` and set the root URL:

```sh
QA_BASE_URL=http://127.0.0.1:8000/ QA_ADB2_PDF=/tmp/adb2-2026.pdf QA_BROWSER=chromium node tests/fire-reference-browser.mjs
QA_BASE_URL=http://127.0.0.1:8000/ QA_ADB2_PDF=/tmp/adb2-2026.pdf QA_BROWSER=webkit node tests/fire-reference-browser.mjs
```

Tests exercise 320, 390 and 1,440 px widths, both the drawing and legend, all hypothetical contexts, receipt export, source-file rejection and zero third-party network calls. Set `PLAYWRIGHT_PATH` if the package lives outside the workspace. If using a dedicated Chromium executable in `QA_BROWSER_PATH`, unset it for WebKit.

## Attribution

Contains public sector information licensed under the Open Government Licence. Diagram 3.1 and legend © Crown copyright 2026. Source title and edition are given above. The distributed crops exclude the cover, page layout and logos. Leafline adds interactive selection rings and makes its interpretations identifiable. See the publisher’s reuse terms on PDF page 224. [Original reuse terms](https://assets.publishing.service.gov.uk/media/6aa3bb7492e72b8ac437f145/AD_B2_2026.pdf#page=224) · [Open Government Licence](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/)
