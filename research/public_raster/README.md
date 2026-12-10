# Whole-crop raster detector

This independent experiment contrasts a small learned pixel detector with the vector baseline and fitted vector model. It uses exactly the [same drawings and split rules](../public_geometry/README.md). Each 144 × 144 image is rendered from geometry alone with a uniform stroke. Semantic/instance IDs, layer names, colours and filenames do not reach the network. Ground-truth boxes and classes are read separately. All six door types remain in the evaluation, including the rare classes.

Ten fixed training epochs learn six centre heatmaps and a shared box regressor from scratch. The 784 fitting crops are distinct from 134 calibration crops. Calibration chooses one score threshold from a fixed list using typed detection F1. The 3,283 held-out crops are scored once after this choice. A predicted box can match one reference of the same class at IoU ≥ 0.50. Overlapping same-cell objects and small doors at this resolution are difficult for this architecture. Exact deduplication does not establish independence by construction project. The published vector benchmark headline was already known when this additional protocol was designed. Held-out CNN scores were not used to select the model, epochs or cutoff.

Using Python 3.12 and the original author archives, from the repository root:

    python -m pip install -r research/public_raster/requirements.txt
    python research/public_geometry/cad.py /path/train.zip /path/test.zip /tmp/vector-results.json --local-split-index /tmp/split.json
    python research/public_raster/train.py /path/train.zip /path/test.zip /tmp/split.json /tmp/raster-results.json --weights /tmp/raster-model.pt
    python research/public_raster/predict.py /tmp/raster-model.pt /path/to/drawing.png

The [published measurements](../../site/data/public-geometry/raster.json) contain per-class counts, negative-crop false alarms, calibration scores, split digest, parameter count and seed. The optional checkpoint and drawing crops stay local. Results may vary slightly by numerical backend. The prototype does not issue dimensions, classifications, quantities for purchase or approval from a detection. Training uses the FloorPlanCAD authors’ research distribution and [dataset terms](https://floorplancad.github.io/#license). Assess rights before deploying a model commercially.
