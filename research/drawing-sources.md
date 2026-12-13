# Reading a CAD, BIM or scanned source

The [intake page](https://rongsenzhang.github.io/leafline-doorset-studio/intake.html) reads native PDF marks and Excel cells on the device. Its sample selector also loads three prepared drawing-mark files from a DXF, IFC or scan. Each was produced by the same local reader available for visitor files.

Use a Python 3.12 environment for the local conversion.

```sh
python3.12 -m venv .venv-drawings
. .venv-drawings/bin/activate
pip install -r research/drawing-requirements.txt
python research/drawing_sources.py site/sample/drawings/west-wing.dxf --project "West Wing" --level "Ground floor" --layer DOOR_MARKS --out dxf-marks.json
python research/drawing_sources.py site/sample/drawings/west-wing.ifc --project "West Wing" --out ifc-marks.json
python research/drawing_sources.py site/sample/drawings/west-wing-label-scan.png --project "West Wing" --level "Ground floor" --out scan-marks.json
python -m unittest discover -s research -p 'test_drawing_sources.py'
```

Select the resulting JSON as the drawing input in Intake. Retain the original drawing next to the exported review. Its SHA-256 identifies the bytes processed. The JSON and its declared hash describe the chosen source. Independent verification requires the original bytes.

| Input | Read by the adapter | Review boundary |
| --- | --- | --- |
| DXF | Modelspace TEXT, MTEXT and selected INSERT attributes on the named door-mark layer. Modelspace handle and insertion coordinates locate each tag. | Choose the correct layer and floor. Blocks without named tags, paper-space layouts and arbitrary geometry need a separate interpretation. |
| IFC | IfcDoor occurrences, Tag or door-like Name, GlobalId and spatial storey. | A recognised Tag takes precedence. A conflicting recognised Name or a missing floor needs review. A GUID identifies an element and conveys no assembly approval. |
| Scan | Local RapidOCR reading tiled image regions with overlap. Scanned PDFs use PDFium for page rendering. JSON retains page, pixel rectangle and reader score. | Results depend on resolution, orientation and font. Only standalone door-like words are retained. Check the image for missed tags and ambiguous letters. Split multi-floor scans before conversion. |

The [source fixtures and their receipts](../site/sample/drawings) are authored examples with four expected marks. The DXF also contains D77 on a notes layer to test scope. The IFC is an occurrence and spatial-containment example. The raster intentionally isolates four printed labels for an OCR regression. These fixtures establish reproducibility for the supported paths. Field accuracy and IFC geometric interpretation need separate benchmarks.

## Project-specific marks

The default reader looks for standalone D or DR identifiers such as D01. To include marks such as G01, 01.12, 101A, L1-04 and 113.A, copy the **Mark** values for one project and floor from the current schedule into a UTF-8 text file. Keep one value per line, without a heading. Preserve leading zeros and punctuation. The two-floor [worked browser example](https://rongsenzhang.github.io/leafline-doorset-studio/intake.html#mixed-marks) uses these five identifiers.

For example, the lower floor of the Rook exercise uses this list.

```text
G01
01.12
101A
```

Supply the list alongside the corresponding drawing. The filenames below stand for your local inputs.

```sh
python research/drawing_sources.py lower.dxf --project Rook --level Lower --layer DOOR_MARKS --mark-list lower-marks.txt --out lower-receipt.json
```

DXF, IFC and OCR accept the same optional argument. The list extends the built-in grammar by exact full-label matches, ignoring case and surrounding whitespace. An entry such as G01 does not authorise G011 or a note containing G01. Blank lines and duplicate entries in the list are ignored. Duplicate occurrences in the drawing remain visible for reconciliation. For IFC the list applies to the whole converted file. Check each matching storey separately or export one floor at a time. For scans an OCR engine must first read the complete label correctly.

The list accepts up to 1 MiB and 5,000 distinct values. Each value must include a digit and contain up to 32 ASCII letters, digits, full stops, hyphens or underscores, with single separators between alphanumeric groups. Common fire ratings, dimensions with units and ISO dates are rejected. An invalid line stops conversion and reports its line number. Control what enters the list, since room numbers and other annotations can still resemble opening marks.

Preserve the original list with the drawing. The receipt records the SHA-256 of the exact input bytes in `source.markListSha256` alongside the drawing’s separate `source.sha256`. The list carries no independent evidence that a label identifies a door. Confirm the project, storey and opening against the plan and worksheet in Intake.

The regression suite writes a DXF containing TEXT, MTEXT and INSERT attributes, then invokes the CLI with five extra marks. It checks repeated labels, near matches, a room attribute, an excluded notes layer and both source hashes. A separate IFC test exercises Tag priority and Name fallback. These authored checks measure reader behaviour. The OCR fixture covers conventional D marks only.
