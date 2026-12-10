# Finding door swing marks in a floor plan

The image stage reads monochrome geometry from a raster drawing. An estimator can inspect a detected swing alongside a line in the enquiry schedule. The drawing contributes a location and a possible door mark. Fire resistance, acoustic performance, dimensions, handing conventions and prices need separate evidence.

## Run the example

The [West Wing plan](../site/sample/plan.png) was drawn specifically for the prototype. Four single-leaf doors connect the corridor to the meeting room, consultation room, quiet room and store. Their marks face different quadrants. The [generator](generate.py) draws walls, openings, annotations and the arcs before rasterising the plan to 920 × 480 pixels.

[The browser module](../site/vision.mjs) decodes the image, composites transparent regions on white and converts pixels to grey. It searches seven radii from 19 to 43 analysis pixels across the four quadrants and both leaf orientations. Each template checks for a straight leaf, ink along a quarter-circle and clear space inside the swing. It suppresses overlapping candidates. A score of 1 means all sampled positions passed this geometric check. The score has no statistical calibration.

For the bundled artwork, the browser associates a candidate with a known door tag only if its centre lies within 13 pixels of an unused reference location. This explicit lookup uses the sample drawing register. Visitor images receive unlabelled candidates for manual review. PNG and JPEG inputs are limited to 12 MiB, 24 megapixels and 16,384 pixels on the longest side. The compressed file header is checked before bitmap decoding. The maximum analysis edge is 1,200 pixels. The function returns coordinates in the original image’s pixel space.

## Evaluation

The display plan is excluded from evaluation. Five separate, authored fixtures contain 14 annotated doors. Their locations were recorded during drawing generation. This small set uses the same drawing generator as the demonstration; it offers a repeatable comparison within that visual style.

Both methods examine the same pixels, scales and orientations. The straight-edge baseline treats a leaf against an orthogonal wall as a candidate. The arc method looks for the characteristic quarter-circle. Candidates are matched once, highest score first, to an unmatched annotated centre within 12 pixels. Metrics pool counts over all five images.

| Method | True detections | False detections | Missed doors | Precision | Recall | F1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Straight-edge baseline | 10 | 170 | 4 | 5.6% | 71.4% | 0.103 |
| Arc and leaf | 11 | 2 | 3 | 84.6% | 78.6% | 0.815 |

On the [partial-arc fixture](fixtures/partial-arcs.png), the arc method found one of three labelled doors and produced two false candidates. It missed one of four marks on the [scale fixture](fixtures/scale-range.png). On the [fixture without doors](fixtures/no-doors.png), the straight-edge baseline proposed 37 candidates, while the arc method proposed zero. [Per-image results and pooled metrics](../site/sample/vision-evaluation.json) · [Ground truth](fixtures/annotations.json)

Operational performance still needs independent CAD exports, scans and de-identified jobs from multiple architects. Dense annotations, faint or interrupted lines, rotated plans, double or sliding leaves and large drawings at an unsuitable analysis scale can generate false detections or missed doors. File review and schedule reconciliation remain necessary when the detector finds zero candidates.

## Reproduce

Use Node.js and Python 3 with Pillow. From the repository root, run the following. Set the PYTHON environment variable if Pillow is installed in a specific interpreter.

```sh
node vision/check-sample.mjs
node vision/evaluate.mjs
```

The sample check verifies four associated IDs, unlabelled visitor detections and an empty result on blank paper. The evaluation checks the published JSON against the committed PNGs. To redraw the fixtures and sample, run `python3 vision/generate.py`. Local font availability can change rendered text. To record a deliberate detector or fixture change, run `node vision/evaluate.mjs --write` and review the resulting count differences.
