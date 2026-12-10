# Counting door annotations across FloorPlanCAD

The local batch reader counts door symbols already labelled in drawing crops. Each instance is counted once in its source drawing, even when many SVG primitives form the symbol. Results describe annotations; separate model predictions and a held-out comparison are needed to evaluate recognition accuracy. Counting unique physical doors across overlapping crops would require building-level identifiers. [Local CLI](floorplancad_batch.py) · [FloorPlanCAD paper, ICCV 2021](https://openaccess.thecvf.com/content/ICCV2021/papers/Fan_FloorPlanCAD_A_Large-Scale_CAD_Drawing_Dataset_for_Panoptic_Symbol_Spotting_ICCV_2021_paper.pdf)

## Three release archives

The publisher lists 11,602 drawings for August 2021 and 15,663 for the November 2021 update. We processed every root-level SVG in the three archives linked on its site, using the complete files from the public Kaggle version 1 mirror. All three names and byte lengths matched the publisher's downloads. For the test archive, a separate comparison with seven 16 MiB ranges, the first 300,001 bytes and the final 1,660 bytes served by the publisher found exact agreement. The hashes below identify the complete files inspected. The two training archives share 203 filename stems and the first training archive shares 175 with the test archive. Drawing IDs therefore include the archive name. [Publisher and three original downloads](https://floorplancad.github.io/) · [Kaggle mirror](https://www.kaggle.com/datasets/catwhisker/floorplancad-dataset/versions/1) · [Mirror file manifest](https://www.kaggle.com/api/v1/datasets/list/catwhisker/floorplancad-dataset)

| Split | Drawing IDs | Single | Double | Sliding | Folding | Revolving | Rolling | All doors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Train part 1 | 3,760 | 6,900 | 3,312 | 1,479 | 15 | 5 | 2 | 11,713 |
| Train part 2 | 6,401 | 8,451 | 4,799 | 2,147 | 27 | 1 | 4 | 15,429 |
| Test | 5,502 | 7,808 | 4,261 | 1,910 | 41 | 1 | 2 | 14,023 |
| **Total** | 15,663 | 23,159 | 12,372 | 5,536 | 83 | 7 | 8 | 41,165 |

Of 15,663 source drawing IDs, 435 had no labelled primitive and 5,829 had labels but no counted door. The parser recorded 0 door primitives without a usable instance ID and 0 instances carrying conflicting class labels. Across distinct drawing IDs, 302 SVGs repeated earlier bytes. Counting each byte digest once gives 41,085 door instances.

## CADTransformer distribution

The authors' pinned download script supplies three ZIPs. Every SVG in each `svg_gt` folder was processed. Filename stems recur across splits, so train, validation and test use separate drawing-ID namespaces. These figures describe a separate distribution; the two tables overlap. [Authors' download script](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/preprocess/download_data.py#L14-L45)

| Split | Drawing IDs | Single | Double | Sliding | Folding | Revolving | Rolling | All doors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Train | 6,965 | 19,585 | 10,623 | 4,404 | 74 | 7 | 11 | 34,704 |
| Validation | 810 | 2,334 | 1,173 | 527 | 1 | 0 | 0 | 4,035 |
| Test | 3,827 | 9,897 | 5,757 | 2,448 | 58 | 1 | 1 | 18,162 |
| **Total** | 11,602 | 31,816 | 17,553 | 7,379 | 133 | 8 | 12 | 56,901 |

Of 11,602 source drawing IDs, 9 had no labelled primitive and 3,262 had labels but no counted door. The parser recorded 0 door primitives without a usable instance ID and 0 instances carrying conflicting class labels. Across distinct drawing IDs, 109 SVGs repeated earlier bytes. Counting each byte digest once gives 56,853 door instances.

## Reproduce locally

Use Python 3.9 or newer and obtain the archives under the publisher's terms. The SVG parser reads one drawing at a time, discards coordinates, and writes aggregate JSON to standard output. It skips PNG previews and counts all six classes, including zeroes. An identical repeated ID within a split counts once. A conflicting file with the same split and ID stops the run.

```sh
python3 research/floorplancad_batch.py --encoding source --svg-folder . \
  --splits train-00,train-01,test train-00.tar.xz train-01.tar.xz test-00.tar.xz
python3 research/floorplancad_batch.py --encoding cadtransformer --svg-folder svg_gt \
  --splits train,validation,test train.zip val.zip test.zip
python3 -m unittest discover -s research -p 'test_floorplancad_batch.py'
```

The three TARs use `semantic-id` and `instance-id` on SVG primitives. Source door IDs 3–8 map to single, double, sliding, folding, revolving and rolling. In the CADTransformer ZIPs, `semanticId` and `instanceId` use the remapped door IDs 1–6. The authors' mapping sends source wall 1 to 33 and source single door 3 to 1. Their evaluator reads the remapped labels directly. [RemapDict and AnnoList](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/config/anno_config.py#L47-L95) · [SVG reader](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/preprocess/preprocess_svg.py#L90-L137) · [Evaluator](https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/eval.py#L17-L50)

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `train-00.tar.xz` | 1,455,987,572 | `02502270b69bab90b67c1a3c45e89afd31733cafe61a6389054a5d9d3122b8ef` |
| `train-01.tar.xz` | 2,126,618,512 | `a07c6f5786f6c7580fd05a41f3f3fc46ae622146c83582d25b9ba935b5c2243a` |
| `test-00.tar.xz` | 1,843,209,860 | `ecde58166e0202f980d37d6d130b92f5cdb1ad7922ad51e6daf05341f0b7ab9e` |
| `train.zip` | 84,889,684 | `d940e6838d4e1678b8ace431b5877ab117d6cb3a2ccbe9002448b66106be23a6` |
| `val.zip` | 10,156,480 | `cd6bc7c910d2563c00f70fda05b9deb548094aedbf1cde15ef93e0ee9282702f` |
| `test.zip` | 40,441,118 | `852913e44689de75c277d90cf28684a68aa967cceb30ebe566fe12bdcc18310f` |

## Browser spot check

Open the [public data page](https://rongsenzhang.github.io/leafline-doorset-studio/evidence.html#floorplancad), choose **Inspect a local annotated SVG** and use **CADTransformer remapped IDs** with `test/svg_gt/0001-0023.svg` from the test ZIP. The file is 1,202,977 bytes, SHA-256 `cd725bf5cf515d5901e738580306ac4dfaa37e0e625fda4693384a527fa3a1e2`. The first crop in lexical order containing at least three door classes has 42 single, 18 double and 18 sliding door primitives. Desktop Chromium, mobile-width WebKit and a separate ElementTree read all counted **8 single, 3 double and 2 sliding instances**, with all other door counts zero. With **Source IDs** selected, the same two browsers read `0000-0002.svg` from the root of `train-00.tar.xz` and counted 6 single door instances from 26 single-door primitives. The source member's SHA-256 is `373af124b14ead5355efe47f613ad6f9cb5ea8547af27bd5b4110445ba3deae9`. A separate ElementTree implementation also reproduced every per-class count for each of the six complete archives.

<details>
<summary>Repeat the single-crop cross-check with Python's ElementTree</summary>

```python
from collections import defaultdict
from xml.etree import ElementTree
from zipfile import ZipFile

with ZipFile("test.zip") as archive:
    svg = archive.read("test/svg_gt/0001-0023.svg")
classes = defaultdict(set)
for element in ElementTree.fromstring(svg).iter():
    instance = int(element.get("instanceId", "-1"))
    if instance >= 0 and "semanticId" in element.attrib:
        classes[instance].add(int(element.attrib["semanticId"]))
counts = [sum(labels == {number} for labels in classes.values()) for number in range(1, 7)]
assert counts == [8, 3, 2, 0, 0, 0]
```

</details>

Fan et al. license the annotations and website under CC BY-NC 4.0. The underlying drawings belong to their respective rights holders. This repository publishes code, provenance and aggregate results. Commercial product use requires permission covering the intended material. [Publisher's terms](https://floorplancad.github.io/#license)
