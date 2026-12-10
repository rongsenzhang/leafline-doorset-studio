# Query the complete Swiss Dwellings v3 deposit

[Download the complete SQLite edition (1.03 GB ZIP)](https://github.com/rongsenzhang/leafline-doorset-studio/releases/download/v1.2.0/swiss-dwellings-v3-sqlite.zip). The database occupies 3.04 GB after extraction. The ZIP contains the licence attribution and a manifest. Every cell, column name and source record number in all four SQLite tables was checked against the original CSV records before release.

| File | SHA-256 |
| --- | --- |
| Release ZIP | `bdb266138533a71e73496886a2eddc6261ac346bf3324dd8e042aea9e7437c38` |
| SQLite database | `de2e21bc5ee6a3c78d458960d667d0a0ae06efdbe65b3697cf394b93320836cb` |

The standard-library importer reads every original CSV field in the four-table release. It verifies the publisher's ZIP checksum and SQLite consistency before publishing the local database file. Download the v3 archive from the publisher. Choose a new output path on a filesystem with several GiB available. [Zenodo record and licence](https://zenodo.org/records/7788422)

```sh
python3 research/swiss_dwellings/database.py /path/to/swiss-dwellings-v3.0.0.zip local-data/swiss-dwellings-v3.sqlite
python3 research/swiss_dwellings/database.py /path/to/swiss-dwellings-v3.0.0.zip local-data/swiss-dwellings-v3.sqlite --verify
sqlite3 local-data/swiss-dwellings-v3.sqlite
```

The verified local build contains the following complete source tables.

| Source table | Source fields | Records |
| --- | ---: | ---: |
| geometries | 13 | 3,255,905 |
| simulations | 369 | 367,678 |
| locations | 503 | 3,026 |
| location_ratings | 7 | 3,025 |

Inside SQLite, reproduce these totals.

```sql
SELECT table_name, source_columns, records FROM source_files ORDER BY table_name;
```

Original CSV cell values are preserved as text, including empty strings, numerical precision and WKT. The additional integer column `source_record` starts at 2 in each table, counting the header as record 1. Use `CAST(... AS REAL)` for numeric analysis after excluding blank fields. Verify the source data dictionary before interpreting any simulation unit. This query lists every original opening record on one specific floor.

```sql
SELECT source_record, entity_subtype, geometry
FROM geometries
WHERE site_id='210' AND building_id='399' AND plan_id='1054'
  AND floor_id='1588' AND entity_type='opening'
ORDER BY source_record;
```

The source includes building geometries, simulations, building locations and location ratings. The browser catalogue serves a door-focused derivative. The multi-gigabyte database is built on the researcher's machine. Swiss Dwellings is by Matthias Standfest et al. (Archilyse AG), published under CC BY 4.0. This copy changes the tabular storage format and adds source-record identifiers and indexes. [Full attribution and original archive fingerprint](README.md)
