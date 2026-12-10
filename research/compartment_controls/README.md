# IFC compartment controls

Bowie T. R. Steutel’s TU Eindhoven thesis publishes two versions of one research office. They are controlled author-designed models. The public research inputs and SHACL reports are pinned to [author revision cf818cb](https://github.com/BowieSteutel/acc-nlp-firecodes/tree/cf818cb3a5cd3f21a5f2a4c782ddc130914586a6) ([MIT licence](https://github.com/BowieSteutel/acc-nlp-firecodes/blob/cf818cb3a5cd3f21a5f2a4c782ddc130914586a6/LICENSE)). The [thesis](https://pure.tue.nl/ws/portalfiles/portal/369253007/Steutel_1251546_CME_Pauwels_MSc_thesis.pdf) describes the experiment. Leafline distributes its own code and extracted records. It links to the original IFC, shapes and thesis.

With IfcOpenShell installed, run the following from the repository root.

```sh
python -m pip install ifcopenshell==0.8.4.post1
python research/compartment_controls/extract.py --cache /tmp/leafline-ifc-controls
git diff --exit-code -- site/data/compartment-controls.json
```

The extractor checks source digests. For every door it traverses the fill and void records to a unique host wall. Physical space boundaries identify adjacent rooms. A room's explicitly coded area must resolve uniquely to a named compartment or sub-compartment area in the same IFC file. Displayed identifiers and IFC STEP references are specific to that model version.

The author’s rule for article 4.92(2) checks a reaction-to-fire class list. The extractor reads that list from the pinned shape. It compares the missing compartment assignments and door-class exceptions against the focus nodes in the author’s published SHACL reports. All four doors and five adjacent rooms are covered. The separate FireResistance model properties are also displayed. The doors change from 30 to 15 modelled minutes. The article 4.92(2) shape does not check that duration. The comparison exercises the class and room-assignment properties on this controlled pair. It establishes neither project specification applicability, required fire-resistance minutes, nor certified UK assembly performance.
