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
