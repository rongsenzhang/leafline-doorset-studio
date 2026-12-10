# FloorPlanCAD annotation reader check

Leafline's local SVG reader counted **13 annotated door instances** in drawing crop `0001-0023.svg` from the CADTransformer authors' FloorPlanCAD test distribution. One symbol can span several primitives, so counting paths individually would overstate the result. This check measures agreement between two readers of the supplied annotations. Model accuracy and doorset specifications require separate evidence.

| CADTransformer class ID | Annotation | SVG primitives | Distinct instances |
| --- | --- | ---: | ---: |
| 1 | Single door | 42 | 8 |
| 2 | Double door | 18 | 3 |
| 3 | Sliding door | 18 | 2 |
| 4 | Folding door | 0 | 0 |
| 5 | Revolving door | 0 | 0 |
| 6 | Rolling door | 0 | 0 |

## Identify the file and class encoding

The authors' download script identifies the test ZIP by Google Drive file ID `1Hc4-ggsUMoB_5uqJdqYRn9K73QS8rOgG`. The archive checked here contains 3,827 SVGs. The selected member is the first in lexical filename order containing at least three of the six door classes. [Pinned download script](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/preprocess/download_data.py#L22-L45)

| Input | SHA-256 |
| --- | --- |
| Downloaded `test.zip` | `852913e44689de75c277d90cf28684a68aa967cceb30ebe566fe12bdcc18310f` |
| Member `test/svg_gt/0001-0023.svg`, 1,202,977 bytes | `cd725bf5cf515d5901e738580306ac4dfaa37e0e625fda4693384a527fa3a1e2` |

Use **CADTransformer remapped IDs** for this archive. The authors' pipeline copies the test SVGs, reads each primitive's integer `semanticId` directly and evaluates those class numbers using `AnnoList`. In that table, single through rolling door are IDs 1–6 and wall is 33. As a cross-check within this member, all 222 primitives with class 33 carry the ungrouped instance ID −1, while each of its 78 door primitives carries a nonnegative instance ID. [Test SVG copy step](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/preprocess/svg2png.py#L119-L127) · [Primitive reader](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/preprocess/preprocess_svg.py#L90-L137) · [Class tables](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/config/anno_config.py#L47-L95) · [Evaluator](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/eval.py#L17-L50)

## Reproduce the count

1. Obtain the authors' test ZIP and compare its SHA-256 to the table. Extract the specified member locally if your use is covered by the publisher's terms.
2. On the [public data page](https://rongsenzhang.github.io/leafline-doorset-studio/evidence.html#floorplancad), expand **Inspect a local annotated SVG**, choose **CADTransformer remapped IDs**, choose the extracted file and press **Count labelled doors**. Playwright reproduced all six counts in Chromium at 1,440 px and WebKit at 390 px, with zero ungrouped door primitives and zero conflicting door instances.
3. Independently count the grouped annotations using Python's XML parser. Run the following in the directory containing `test.zip`.

```sh
python3 - <<'PY'
from collections import defaultdict
from hashlib import sha256
from xml.etree import ElementTree
from zipfile import ZipFile

with ZipFile("test.zip") as archive:
    svg = archive.read("test/svg_gt/0001-0023.svg")
assert sha256(svg).hexdigest() == "cd725bf5cf515d5901e738580306ac4dfaa37e0e625fda4693384a527fa3a1e2"
labels = defaultdict(set)
for shape in ElementTree.fromstring(svg).iter():
    instance = int(shape.get("instanceId", "-1"))
    if instance >= 0 and "semanticId" in shape.attrib:
        labels[instance].add(int(shape.attrib["semanticId"]))
assert all(len(classes) == 1 for classes in labels.values())
counts = [sum(classes == {number} for classes in labels.values()) for number in range(1, 7)]
assert counts == [8, 3, 2, 0, 0, 0]
print(counts, sum(counts))
PY
```

Fan et al. license the annotations and website under CC BY-NC 4.0. The underlying drawings belong to their respective rights holders. The shared materials here are limited to provenance, hashes, the counting method and aggregate results. [Publisher's terms](https://floorplancad.github.io/#license) · [FloorPlanCAD paper, ICCV 2021](https://openaccess.thecvf.com/content/ICCV2021/papers/Fan_FloorPlanCAD_A_Large-Scale_CAD_Drawing_Dataset_for_Panoptic_Symbol_Spotting_ICCV_2021_paper.pdf)
