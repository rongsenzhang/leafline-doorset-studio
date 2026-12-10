# Schependomlaan IFC occurrence review

[Open the public model review](https://rongsenzhang.github.io/leafline-doorset-studio/public-bim.html). Choose a storey or search an IFC name, tag, space or GlobalId. Select **Selected in a BCF topic** to see the six linked records. Send one occurrence or all 205 to Handover. The 615 resulting BOM rows represent three review categories for each IFC occurrence. Every line retains its source identity and holds for the missing independent door schedule, specification, price basis and technical review.

## Provenance and licence

Stijn van Schaijk collected this Dutch residential project dataset with Hendriks Bouw en Ontwikkeling, ROOT, TNO and RAAMAC at TU Eindhoven. ROOT bv prepared the Archicad design model. The separate BCF archive records a Solibri check of that design model. The public receipt selects occurrence attributes, property-set references, explicit space boundaries and selected BCF components; it contains no geometry, BCF images or names of reviewers. © original owners. The archive licenses the source work under CC BY 4.0. The identifier, property and issue extracts are attributed adaptations under that licence. [Project description](https://github.com/openBIMstandards/Archive-DataSetSchependomlaan/blob/e6971d897b60f04ea28b4e3f2acf80d05f269197/README-old.md) · [Archive licence](https://github.com/openBIMstandards/Archive-DataSetSchependomlaan/blob/e6971d897b60f04ea28b4e3f2acf80d05f269197/LICENSE.MD) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

| Source file at archive commit e6971d897b60f04ea28b4e3f2acf80d05f269197 | Bytes | SHA-256 |
| --- | ---: | --- |
| [IFC Schependomlaan.ifc](https://github.com/openBIMstandards/Archive-DataSetSchependomlaan/blob/e6971d897b60f04ea28b4e3f2acf80d05f269197/Design%20model%20IFC/IFC%20Schependomlaan.ifc) | 49,286,967 | `2c3565ca1904f2aa61adab92024cf3755b2c5b21a498144d3094d7cb58cebec7` |
| [ROOT-Compleet interne modelkwaliteit.bcfzip](https://github.com/openBIMstandards/Archive-DataSetSchependomlaan/blob/e6971d897b60f04ea28b4e3f2acf80d05f269197/Design%20model%20IFC/ROOT-Compleet%20interne%20modelkwaliteit.bcfzip) | 177,722 | `53e7387665ea929adbad063d3ad1d55871d7491017af3c467a022b761dba65d4` |

## Findings and scope

- The IFC2X3 project contains 205 distinct IfcDoor occurrences. Across four storeys, 31 distinct occurrence names are used. Of the 205 records, 166 share a name with at least one other door on the same storey. The intake key uses each case-sensitive IFC GlobalId. Project, storey and the name from the source travel with it. Names include 65 `stelkozijn` and 36 `liftdeur`. A model occurrence is a review item. Inclusion in the supply package is unresolved.
- Source OverallWidth and OverallHeight are both populated on 104 records. Both are absent on 101. The project length unit is millimetres. Model dimensions alone cannot supply a leaf machining size.
- The 205 occurrences each carry Pset_DoorCommon.IsExternal. Of 30 FireRating entries, 15 are empty. The other 15 contain Dutch descriptions, including “Geen” and “Zelfsluitend”. No automatic UK FD rating is assigned. All 30 AcousticRating entries are empty, with the field absent on the other 175 objects. The review distinguishes an absent property, an empty property value and a stated value.
- There are 73 explicit IfcRelSpaceBoundary links to 52 of the 205 door occurrences. A space is displayed only when the model contains an explicit relationship. Missing links establish no room adjacency.
- The BCF archive contains six topics. One open topic for door/slab intersections selects six distinct IFC door GlobalIds. The remaining 199 occurrences have no selected-door match in this particular archive. Each of the six paired records retains the IFC file hash, the BCF file hash, the topic identifier and its viewpoint member. Records without a match carry no BCF finding.
- This cross-file check verifies selected-component references in a contemporaneous model review. It does not independently confirm the full door inventory, a fire classification, construction, contractor pricing or installation. The benchmark contains no independent door schedule or issued specification. Lower downstream uncertainty requires those separate sources.

### Two raw spot checks

| STEP item | Source field or relationship | Trace |
| --- | --- | --- |
| IfcDoor #63563 | Name `stelkozijn`, Tag `928064A0-5A6C-49CC-941C-97F06599627C`, dimensions unset | GlobalId `2IW6IWMcn9p9GSb$1bcM9y`. IfcRelSpaceBoundary #1049166 identifies IfcSpace #287348, named `1.03`. |
| IfcDoor #209817 | Name `liftdeur`, under `00 begane grond` | GlobalId `1uxuNhGl5C28Agr6eD5Bmj` appears as a selected component in BCF member `1d6b8eb4-ada1-45ca-b669-8978385ce436/viewpoint.bcfv`. Its published status is Open. |

## Rebuild from the two original files

Run from the repository root. Python extraction uses IfcOpenShell 0.8.4.post1. An independent Python standard-library reader checks all 205 raw STEP declarations for ID, name, tag, width and height and independently re-reads BCF selected-component references from the ZIP. Both passes read the same source IFC. Their agreement measures processing fidelity.

```sh
python3 -m venv /tmp/leafline-ifc
/tmp/leafline-ifc/bin/python -m pip install ifcopenshell==0.8.4.post1
/tmp/leafline-ifc/bin/python research/public_bim_extract.py --download-schependomlaan /tmp/leafline-bim --output /tmp/schependomlaan.json
cmp /tmp/schependomlaan.json site/data/public-bim/schependomlaan.json
python3 research/public_bim_check.py /tmp/schependomlaan.json "/tmp/leafline-bim/IFC Schependomlaan.ifc" "/tmp/leafline-bim/ROOT-Compleet interne modelkwaliteit.bcfzip"
QA_BIM_IFC="/tmp/leafline-bim/IFC Schependomlaan.ifc" node --test research/public_bim_test.mjs
```

Open **Cross-check the original IFC file** on the public model page to verify its SHA-256 and independently compare the STEP number / GlobalId pairs in the browser. A manual fetch of the 49.3 MB model or a local file selection runs this check. Local checks are included in the exported intake metadata. The full model stays at its original publisher.

## Use another design model

```sh
/tmp/leafline-ifc/bin/python research/public_bim_extract.py --ifc own-design.ifc --bcf own-review.bcfzip --output local-receipt.json
```

Omit `--bcf` for an IFC-only enquiry. Open **Review a local IFC receipt** on the web page. The reader accepts a single named IFC project, 1–5,000 distinctly identified door occurrences, and source files up to 128 MiB. BCF selections use the BCF 2.0 viewpoint component flag. Qualifying type properties and occurrence overrides retain their scope. The independent raw STEP comparator is tailored to this pinned IFC2X3 layout. Other IFC encodings may require IfcOpenShell for complete identity extraction. A browser comparing a different layout explicitly reports incomplete raw-line coverage where applicable.

For browser regression, serve `site/` over HTTP and install Playwright with a browser engine. Both narrow (320 px) and desktop views exercise filtered selection, full intake, one-door handover, separate IFC and BCF sources, and the downloaded unpriced BOM.

```sh
QA_BASE_URL=http://127.0.0.1:8000/ node research/public_bim_browser.mjs
```

## Opening hosts and declared wall properties

The separate [host graph](../site/data/public-bim/host-graph.json) follows explicit IFC relationships in the same design model. A complete path runs from an IfcDoor through IfcRelFillsElement to its IfcOpeningElement, then through IfcRelVoidsElement to the host. The script cross-checks every complete path against the two relationship endpoints in the original STEP declarations.

| Door occurrences | Explicit host result | Source example |
| ---: | --- | --- |
| 24 | IfcWallStandardCase, 22 distinct wall objects | Door #73073 → fills #73076 → opening #72054 → voids #72057 → wall #72010. |
| 10 | IfcBuildingElementProxy, 10 distinct proxies | Door #264611 → fills #264614 → opening #263955 → voids #263958 → proxy #263912. |
| 171 | No IfcRelFillsElement in the source | Door #63563 has an explicit space boundary and no opening host. |

The archive contains 934 IfcWall occurrences. Across their occurrence and type Pset_WallCommon sets, the only property names found were LoadBearing and IsExternal. Each occurred 934 times. For example, wall #72010 has LoadBearing = false (IfcBoolean, property #72109) and IsExternal = true (IfcBoolean, property #72110), both from property set #72111. None of the 22 linked walls has a FireRating declaration in that set. The missing field differs from an empty or placeholder FireRating value. Neither boolean describes fire resistance. Visual recognition of fire compartment boundaries would require independent drawings and annotations. BCF review topics and IfcSpace boundaries remain separate evidence.

```sh
/tmp/leafline-ifc/bin/python research/public_bim_hosts.py "/tmp/leafline-bim/IFC Schependomlaan.ifc" /tmp/host-graph.json
cmp /tmp/host-graph.json site/data/public-bim/host-graph.json
```
