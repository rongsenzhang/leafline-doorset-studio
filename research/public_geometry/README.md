# Door recognition on public geometry

Two experiments use separate tasks and denominators. The CAD task locates and types symbols on drawings after masking their semantic annotations. The Swiss task starts from supplied opening polygons and predicts one of three subtypes. Recorded results are available in the [interactive comparison](../../site/public-geometry.html), [CAD JSON](../../site/data/public-geometry/cad.json) and [Swiss JSON](../../site/data/public-geometry/swiss.json).

## CAD detection

Zhiwen Fan, Lingjie Zhu, Honghua Li, Siyu Zhu and Ping Tan introduced FloorPlanCAD at ICCV 2021. This experiment uses the vectors in the CADTransformer authors’ training and test ZIPs. Their SVGs use remapped classes 1–6 for single, double, sliding, folding, revolving and rolling doors. The authors’ validation archive is unused. The project’s separate [source-archive census](../floorplancad.md) covers the 15,663-crop November release. These distributions contain overlapping material and their counts cannot be added. [FloorPlanCAD and terms](https://floorplancad.github.io/#license) · [ICCV paper](https://openaccess.thecvf.com/content/ICCV2021/papers/Fan_FloorPlanCAD_A_Large-Scale_CAD_Drawing_Dataset_for_Panoptic_Symbol_Spotting_ICCV_2021_paper.pdf) · [Author download script](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/preprocess/download_data.py#L14-L45) · [Remapping](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/config/anno_config.py#L47-L95)

The authors license the annotations and website under CC BY-NC 4.0. They state that they do not own the drawing copyrights. Obtain the two archives from the authors under their terms. This directory publishes independent code, aggregate measurements and authored toy tests. It contains no source drawings, labels, per-crop results or learned weights. Review rights separately for an intended commercial dataset. [Publisher’s terms](https://floorplancad.github.io/#license)

### Split and leakage controls

* The prefix of the filename stem before the first hyphen groups related crops. Remove every training crop with a prefix present anywhere in the test ZIP. Of the 6,965 author-provided training SVGs, 935 survive. Hash the prefix with the salt in the script to allocate approximately one fifth of groups to threshold selection. Test prefixes 0000 and 0001, inspected in earlier exploratory work, are excluded.
* Fingerprint the view box and sorted geometric primitive representations, independently of colours, semantic/instance IDs and layer names. Within each split, discard all copies if their door annotations disagree. For consistent copies retain one. Exclude crops with no supplied annotation at all. Keep labelled crops with no labelled door, including these in false-alarm evaluation. Remove any later split copy whose geometry fingerprint has occurred in an earlier split.
* The two archive files, containing 6,965 training and 3,827 test SVGs respectively, are verified against SHA-256 fingerprints before processing. Prefix groups proxy source drawings. Related sites, overlapping crops, translated copies or alternative serialisations may survive. Building identities cannot be reconstructed from this check.

| Stage | Input after prefix filters | Retained crops | Retained prefix groups | Door instances |
| --- | ---: | ---: | ---: | ---: |
| Fit | 796 | 784 | 203 | 4,204 |
| Select threshold | 139 | 134 | 43 | 837 |
| Held-out evaluation | 3,819 | 3,283 | 902 | 14,607 |

The test filter removed 112 copies of development geometries, 225 crops in internally inconsistent copies, 198 other repeated geometries and one unlabelled crop. A separate Expat reader, which sees no coordinates, checked every scored crop’s class-instance counts against the evaluation parser. All six counts agreed on every crop, including 1,034 with no labelled door.

### Inference and scoring

1. The SVG reader extracts geometry numerically. Candidate generation receives only line segments and arcs. It cannot access a file path, colour, group label, instance ID, semantic ID or annotation bounding box. The test suite removes and permutes the labels and changes the paint on a toy vector drawing, checking that all candidate types, boxes and features are identical. Normalise each crop’s long side to 140 drawing units.
2. The fixed baseline proposes single doors at plausible quarter-circle arcs. The fitted scorer also proposes double doors where a compatible arc pair shares an endpoint. Fit separate Laplace-smoothed histogram likelihood ratios for positive/negative single and double candidates, using arc radius, angle, alignment to a possible radial leaf, support count, ellipse roundness or pair symmetry and joint fit. A training candidate is positive when its type matches a labelled box at IoU ≥ 0.50. Select the common score threshold on the calibration split over the integers −5 through 5. The chosen threshold was −2 with typed F1 of 0.70604.
3. On each held-out crop, rank candidates, discard predictions reusing the same arc(s) or overlapping a retained box by more than 0.55 IoU, then match each prediction to the highest-IoU remaining ground-truth box at IoU ≥ 0.50. The six-type primary comparison requires a type match. Each annotation is counted once. The secondary localisation measure scores the same predictions while allowing a match across door types. This is a box-matching experiment with a lightweight supervised scorer. It differs from the authors’ panoptic task and from neural detectors fitted to drawing pixels.

| Held-out result | Matched | False predictions | Missed labels | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Quarter-arc baseline, six-type scoring | 5,089 | 10,188 | 9,518 | 0.33312 | 0.34839 | 0.34058 |
| Fitted scorer, six-type scoring | 8,391 | 2,009 | 6,216 | 0.80683 | 0.57445 | 0.67109 |
| Same fitted boxes, location only | 8,968 | 1,432 | 5,639 | 0.86231 | 0.61395 | 0.71724 |

The fitted detector matched 5,487 of the 7,798 single doors and 2,904 of the 4,775 double doors. The only candidate types it supports are single and double. All 1,990 sliding, 42 folding, one revolving and one rolling label count as misses in six-type scoring. Out of the 1,034 annotated door-negative crops, 34 triggered at least one false alarm with the fitted model (134 boxes), and 117 with the baseline (467 boxes). The 95% percentile intervals for all-type micro F1 are 0.65735–0.68774 fitted and 0.31453–0.36525 baseline. These intervals resample the 902 held-out filename groups, with replacement, 500 times at seed 2501. They describe variation across these groups. Tests on UK plans and their title blocks, walls, compartment boundaries, fire ratings or quotation impact require separate data and outcome measures.

## Swiss opening subtype classification

Swiss Dwellings v3.0.0 is by Matthias Standfest, Michael Franzen, Yvonne Schröder, Luis Gonzalez Medina, Yarilo Villanueva Hernandez, Jan Hendrik Buck, Yen-Ling Tan, Milena Niedzwiecka and Rachele Colmegna (Archilyse AG). Leafline used the authors’ geometry polygons to derive measurements and aggregate classifier statistics. The source archive has publisher MD5 `3b7915ecd5bf8e492a3e78c598b74123`. [Source and full credit](https://zenodo.org/records/7788422) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) · [Verified local source database](../swiss_dwellings/full-database.md)

All 714,936 labelled opening rows were eligible. Hash the original site ID once to assign all its openings to fitting (1,172 sites, 570,566 opening polygons) or testing (294 sites, 144,370 polygons). The site ID and subtype never enter the feature extractor. Using the polygon’s longest exterior segment as a local axis, calculate maximum length, transverse thickness and polygon area (subtracting holes) as a fraction of its enclosing rectangle. Discretise those values into fixed bins and fit a Laplace-smoothed naïve Bayes classifier on training counts. Compare with always choosing the most common training subtype. Separate SQL counts grouped by site and source subtype verified every train/test class denominator.

| Actual held-out subtype | Predicted ordinary door | Predicted entrance door | Predicted window |
| --- | ---: | ---: | ---: |
| Ordinary door | 55,929 | 5,769 | 8,390 |
| Entrance door | 7,046 | 11,997 | 2,826 |
| Window | 7,204 | 1,677 | 43,532 |

Accuracy is 0.77203, against a majority baseline of 0.48547. Equal-weight mean F1 across the three classes is 0.73024, against 0.21788. Only 54.86% of held-out entrance doors are correctly identified. These measures describe classification of previously located Swiss residential openings. Source polygons can repeat between floors within a site. Site grouping keeps these within one fold, but does not ensure architectural designs are unique across sites. The task supplies neither wall segmentation performance nor swing-symbol detection accuracy.

## Reproduce

From the repository root, Python 3.9+ and the standard library are sufficient. The database importer verifies the original archive checksum. The CAD evaluator verifies both author ZIP SHA-256 values before reading them. The optional local split index contains file names for reproducing other experiments on precisely the same splits. Keep the index with your lawful local archive copies.

```sh
python3 research/public_geometry/cad.py /path/to/train.zip /path/to/test.zip /tmp/cad.json --workers 4 --local-split-index /tmp/leaf-cad-split25.json
python3 research/swiss_dwellings/database.py /path/to/swiss-dwellings-v3.0.0.zip /path/to/swiss.sqlite
python3 research/public_geometry/swiss.py /path/to/swiss.sqlite /tmp/swiss.json
cmp /tmp/cad.json site/data/public-geometry/cad.json
cmp /tmp/swiss.json site/data/public-geometry/swiss.json
python3 -m unittest discover -s research -p 'test_public_geometry.py' -v
```

For the interactive controls, serve the site and run the Chromium and WebKit checks with Playwright installed. Each runner covers 320, 390 and 1440 px, all CAD result denominators and cohort controls, Swiss subtype and method switching, page errors, horizontal overflow and requests.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory site
# In another terminal:
QA_BASE_URL=http://127.0.0.1:8000/ node tests/public-geometry-browser.mjs
QA_BASE_URL=http://127.0.0.1:8000/ QA_BROWSER=webkit node tests/public-geometry-browser.mjs
```
