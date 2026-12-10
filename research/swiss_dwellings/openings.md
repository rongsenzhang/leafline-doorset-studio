# Door opening geometry for every floor

The browser can display all 346,079 ordinary door rows and 108,776 entrance door rows in `geometries.csv`, grouped by site, building, plan and floor. The complete geometry table covers 13,905 floors. Sixty-eight contain zero door rows. Select a floor, then choose **View door geometry**. Pick a source line to inspect its original subtype, local coordinates and polygon rings. The controls also support zooming to one opening. [Try floor 1588](https://rongsenzhang.github.io/leafline-doorset-studio/swiss-catalogue.html?siteId=210&buildingId=399&planId=1054&floorId=1588#floor-detail)

The drawing contains the two door opening subtypes. Windows and areas contribute to the separate floor catalogue and are visible with walls on the three illustrated example floors. Other archive tables cover simulations, locations and location ratings. Source doors are plan annotations. Product configurations, regulatory evidence and supplier costs require additional records. [Three floor diagrams](https://rongsenzhang.github.io/leafline-doorset-studio/evidence.html#swiss-dwellings) · [Original dataset](https://doi.org/10.5281/zenodo.7788422)

## Input and redistribution

Matthias Standfest, Michael Franzen, Yvonne Schröder, Luis Gonzalez Medina, Yarilo Villanueva Hernandez, Jan Hendrik Buck, Yen-Ling Tan, Milena Niedzwiecka and Rachele Colmegna (Archilyse AG), *Swiss Dwellings*, version 3.0.0, CC BY 4.0. We selected `opening/DOOR` and `opening/ENTRANCE_DOOR` polygons, preserved their local source coordinate frame, and rounded each XY coordinate to 0.001 m. The drawings display Y upward. Source line numbers refer to the original CSV with its header on line 1. The closing vertex of a polygon ring implicitly repeats the first. [Versioned release](https://zenodo.org/records/7788422) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

The 256 shard files together occupy **8,540,962 bytes (8.15 MiB)**. The largest single download is 45,498 bytes. Opening the catalogue requests the floor index. The visitor’s drawing request fetches one shard. The browser checks the complete floor key, ordinary count and entrance count against the catalogue before rendering. A zero-door or unmatched selection requires no geometry download.

## Rebuild and verify

Download the official ZIP, and retain the committed floor catalogue alongside the generator. The command verifies the publisher’s archive MD5, streams the full geometry member, checks each floor’s subtype totals and compares each shard byte for byte. Omit `--check` to regenerate the published files.

```sh
python3 research/swiss_dwellings/openings.py /path/to/swiss-dwellings-v3.0.0.zip --check
node --test tests/swiss-openings.test.mjs
```

The Node test independently decodes every floor. It checks that a source line appears once, that all coordinates decode to integers, and that both subtype counts agree. For three floors it compares every vertex and source line with the separate JSON extraction, covering 85 ordinary and entrance polygons combined. To test the public interaction locally, serve `site/` over HTTP, install Playwright and use the command below.

```sh
QA_BASE_URL=http://127.0.0.1:8000/ QA_BROWSER=chromium node tests/swiss-opening-browser.mjs
```

Use `QA_BROWSER=webkit` for the same checks in WebKit. The suite covers 320, 390 and 1,440 pixel viewports, selected row and zoom controls, a zero-door floor, the largest 436-door floor, an unmatched identifier and recovery from a damaged shard.

## Binary format

`floor_id % 256` selects a shard with a two-digit lower-case hexadecimal filename. Each begins with the ASCII bytes `LSO1` and contains floor records sorted by the same four-part key as the catalogue. Integers use unsigned base-128 varints unless specified below.

| Record | Fields |
| --- | --- |
| Floor | Site ID, building ID, plan ID, floor ID, count of door rows, four-byte little-endian unsigned payload length, then that many payload bytes |
| Door | Twice the delta from the previous source line on this floor plus the subtype bit (ordinary 0, entrance 1), followed by the number of polygon rings |
| Ring | Number of vertices excluding the repeated closing vertex, then signed X/Y deltas in millimetres, starting at local (0, 0) for each ring |

Signed deltas use zigzag encoding (`0, −1, 1, −2, 2` become `0, 1, 2, 3, 4`). The initial source line is zero on each floor. The payload length lets the browser skip neighbouring floor records without decoding their polygons. The compact files contain only source geometry, subtype, source line and floor keys. Original unrounded WKT for a complete floor can be reproduced with [export_floor.py](export_floor.py).
