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
| IFC | IfcDoor occurrences, Tag or door-like Name, GlobalId and spatial storey. | Conflicting Tag/Name and missing storeys produce review notes. Labels similar to D01 are supported. A GUID identifies an element and conveys no assembly approval. |
| Scan | Local RapidOCR reading tiled image regions with overlap. Scanned PDFs use PDFium for page rendering. JSON retains page, pixel rectangle and reader score. | Results depend on resolution, orientation and font. Only standalone door-like words are retained. Check the image for missed tags and ambiguous letters. Split multi-floor scans before conversion. |

The [source fixtures and their receipts](../site/sample/drawings) are authored examples with four expected marks. The DXF also contains D77 on a notes layer to test scope. The IFC is an occurrence and spatial-containment example. The raster intentionally isolates four printed labels for an OCR regression. These fixtures establish reproducibility for the supported paths. Field accuracy and IFC geometric interpretation need separate benchmarks.
