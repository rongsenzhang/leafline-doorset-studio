# Swiss Dwellings geometry exhibit

The three floor diagrams represent geometry digitised from real Swiss building plans. They can be used to examine opening counts, source IDs, and how a door and its neighbouring spaces are represented. The exhibit retains the source floor coordinate frame. It does not supply the architectural scans, door swing graphics, a UK door schedule, a tested doorset configuration, a supplier price or an issued quotation.

## Source and permitted reuse

Matthias Standfest, Michael Franzen, Yvonne Schröder, Luis Gonzalez Medina, Yarilo Villanueva Hernandez, Jan Hendrik Buck, Yen-Ling Tan, Milena Niedzwiecka and Rachele Colmegna (Archilyse AG), *Swiss Dwellings*, version 3.0.0. The authors describe digitisation and manual quality review of client plans. The deposited data is released under Creative Commons Attribution 4.0 International. The subset and diagrams carry this attribution and identify the changes applied. [Data and licence](https://zenodo.org/records/7788422) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

| Input | Versioned identifier |
| --- | --- |
| DOI | 10.5281/zenodo.7788422 |
| Archive | `swiss-dwellings-v3.0.0.zip`, 931,868,205 bytes |
| Publisher's archive MD5 | `3b7915ecd5bf8e492a3e78c598b74123` |
| Source member | `swiss-dwellings-v3.0.0/geometries.csv`, 1,093,732,415 bytes |
| Original member CRC32 | `1be5b7b9` |

The extractor selects the first encountered floor for each of the first three distinct sites in the original CSV record order. It then scans the entire geometry member and includes matching records even if they occur later in the file. The selection is a small exhibit; its case mix was not designed to represent UK buildings. A single plan may be reused on multiple floors. Separating sites for this exhibit avoids showing repeats from the same property.

## Extracted floors

| Site / building / plan / floor | Area polygons | Wall polygons | Ordinary doors | Entrance doors | Windows |
| --- | ---: | ---: | ---: | ---: | ---: |
| 210 / 399 / 1054 / 1588 | 21 | 69 | 14 | 5 | 15 |
| 127 / 164 / 42759 / 49464 | 14 | 66 | 10 | 5 | 2 |
| 1042 / 2144 / 5945 / 9706 | 55 | 179 | 38 | 13 | 12 |

Across these three floors, the extraction retains 518 source polygons, including 62 ordinary doors and 23 entrance doors. Each diagram presents the retained geometries from its own floor.

The published subset is 87,989 bytes. Rebuilding from the publisher-checksummed archive yields SHA-256 `e68e0370ffd74c7b759798214e92470ba7360b27369158b6d22e9a09b845d923`.

## Published fields and transformations

* Floor keys identify the original site, building, plan and floor. Each feature retains its original CSV line number, including the header as line 1, and the source unit identifier when populated.
* All `area` polygons are retained. The UI describes these as areas because the source includes circulation and service spaces. `separator/WALL` is included as wall geometry. Other separators and fixed features are omitted.
* Opening subtypes `DOOR`, `ENTRANCE_DOOR` and `WINDOW` are counted separately. A combined door count adds the first two. Each source row is counted once. This is an opening count for a floor, not the number of individual leaves or a priced quantity.
* Each WKT polygon becomes a list of rings. The first is the exterior and subsequent rings are holes. Coordinates remain metres relative to the original local origin and are rounded to 0.001 m for the display. Subtype and source coordinates establish the geometry. Any screen colours, highlights and labels are part of Leafline's rendering. The study does not infer handing or fire/acoustic ratings from geometry.
* `sourceEntityCounts` counts **all** original rows for the selected floor by entity type, including omitted feature and non-wall separator records. The `counts` fields apply only to retained geometry. Original floor and unit identifiers support reproducing the record selection. No addresses, apartment identifiers, simulation results or quote amounts are exported.

## Reproduce against the official release

Download the versioned ZIP from the authors' Zenodo record. From the repository root, run the standard-library extractor with Python 3.9 or newer. It verifies the archive MD5 and reads the entire source CSV through its ZIP stream, which also verifies the member CRC. Running with `--check` compares the complete regenerated JSON byte for byte with the [committed exhibit](../../site/data/swiss-dwellings.json).

```sh
python3 research/swiss_dwellings/extract.py /path/to/swiss-dwellings-v3.0.0.zip --check
python3 -m unittest discover -s research/swiss_dwellings -v
```

To regenerate the file, run the same extraction command without `--check`. The downloadable ZIP can be kept outside the repository. The diagram's labels are directly sourced except for the displayed sequence of floors and the human-readable opening type names.

## All-floor catalogue

The [floor catalogue](../../site/swiss-catalogue.html) groups all 3,255,905 source records in `geometries.csv`. Every row contributes once to a four-part key consisting of site, building, plan and floor. The catalogue contains 13,905 floors, 8,941 plans within buildings, 3,184 buildings within sites and 1,466 sites. Multiple floors may refer to one plan.

| Source geometry | Records |
| --- | ---: |
| Area | 522,183 |
| Separator, including 1,519,546 walls | 1,700,813 |
| Fixed feature | 317,973 |
| Opening | 714,936 |
| All geometry rows | 3,255,905 |

The opening total comprises 346,079 `DOOR` records, 108,776 `ENTRANCE_DOOR` records and 260,081 `WINDOW` records. There are 454,855 ordinary and entrance door records combined. The authors report 45,176 apartments for v3.0.0. A source area can describe a circulation space or a kitchen, and the archive includes public, residential, janitor and commercial unit usages. Aggregating rows does not establish the number of manufactured doorsets, leaves or items to price. The source location, location rating and simulation tables represent different kinds of evidence. These tables are outside the geometry catalogue. [Release changelog and data dictionary](https://zenodo.org/records/7788422)

The [compact catalogue](../../site/data/swiss-catalogue.json) includes every floor key, its first geometry CSV line, its entity counts and the breakdown of doors, entrance doors and windows. The JSON `columns` field defines the order of the numbers in each floor record. Global counts for every original entity/subtype pair appear in `sourceSubtypes`. First source lines are locators for the first appearance, with the CSV header counted as line 1. Rows for a given floor may appear later in the file. The catalogue contains 804,816 bytes with SHA-256 `8a0d9a8ccad6a4ae80ec56bb97d8d63de69b9dc03f80b96f43b518d481c7b050`.

The catalogue page loads the selected floor's door polygons when the visitor chooses **View door geometry**. The separate display files cover all 454,855 ordinary and entrance door records, preserve their original CSV line references and use coordinates rounded to one millimetre. The three sample diagrams add walls, windows and areas for context. The [full database workflow](full-database.md) makes all four original CSV tables queryable locally.

Rebuild the catalogue, or pass `--check` to compare its complete bytes with the published file. Python 3.9+ and the versioned source archive are required.

```sh
python3 research/swiss_dwellings/catalogue.py /path/to/swiss-dwellings-v3.0.0.zip --check
python3 -m unittest discover -s research/swiss_dwellings -v
```

To recover every original WKT on any given floor, obtain the four identifiers from the catalogue, then run the floor export. For example, the command below exports all 140 original geometry rows for floor 1588, including its 34 openings. The CSV retains the original WKT, elevation and height strings, source line numbers and spatial identifiers for each geometry, including entities omitted from the three-floor exhibit. Apartment IDs are omitted. Retain the attribution above when sharing derived CSVs.

```sh
python3 research/swiss_dwellings/export_floor.py /path/to/swiss-dwellings-v3.0.0.zip 210 399 1054 1588 --output floor-1588.csv
```

The build verifies the publisher's ZIP checksum and streams the complete geometry member to EOF. Checks compare every floor's partitioned row counts with independent aggregated source-label totals and cross-check all three geometry exhibits. During release verification, a separate AWK aggregation also compared all 14 values for every one of the 13,905 floor keys against the generated catalogue.
