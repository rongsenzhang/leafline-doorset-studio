import {fieldsFor,compareProject,verifyOriginal} from "./public-spec.mjs";
import {loadQuoteCase} from "./quote-case.mjs";
const el = id => document.getElementById(id);
const node = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
let data, model, current, activeFile = 0;
function show() {
  current = data.rows.find(r => r.typeCode === el("types").value);
  el("comparison").replaceChildren();
  const fields = fieldsFor(data,current.typeCode);
  el("fields").replaceChildren(...fields.map(f => {
    const r = document.createElement("div");
    r.append(node("dt",f.label),node("dd",f.display));return r;
  }));
  const medical = current.typeCode === "D01";
  el("condition").textContent = medical
    ? "The vision-panel cell says No. Footnote 4 qualifies that entry where Approved Document B or M requires a panel. The closer-note cell is marked n/a."
    : "The classroom closer condition in the source reads “" + current.closerNote + "”. Check the project fire strategy before recording a closer decision.";
  el("printed").src = "data/public-spec/" + current.preview;
  el("printed").alt = "Printed row values for type " + current.typeCode + ", " + fields.map(f => f.display).join(", ");
  el("print-label").textContent = "Type " + current.typeCode + " · original cropped cells, left to right in the same order as the five fields.";
  el("footnotes").textContent = "Footnotes 1–5 cover opening angle, both mechanical class references, the vision-panel qualification and the normal hygrothermal class.";
  el("pdf-row").href = data.pdf + "#page=128";
  el("pdf-notes").href = data.pdf + "#page=134";
}
el("types").addEventListener("change",() => { if(data) show(); });
el("compare").addEventListener("click", async () => {
  const selected = current;
  try {
    model ??= await loadQuoteCase();
    if (selected !== current) return;
    const check = compareProject(selected, model, "D02");
    const source = node("a","Read the project schedule row ↗");source.href = check.projectSource;
    const identity = check.matchingCharacters ? "Both records say D02. " : "The DfE type and project opening have different codes. ";
    el("comparison").replaceChildren(identity + "West Wing Rev B identifies D02 at " + check.location + ". Its schedule gives no mapping to this DfE type or authority to apply it. No project fields were assigned. ",source);
  } catch { el("comparison").textContent = "The West Wing source could not be loaded."; }
});
el("local-pdf").addEventListener("change",async event => {
  const run=++activeFile,file=event.target.files[0];el("verification").textContent="";
  if(!file)return;
  el("verification").textContent="Checking the PDF on this device…";
  try {
    const result = await verifyOriginal(file,data);
    if(run===activeFile) el("verification").textContent="Verified the original SHA-256 and all " + result.verifiedRows*result.fieldsPerRow + " selected cells on page 128.";
  } catch(error) { if(run===activeFile)el("verification").textContent = error.message; }
});
try {
  const response = await fetch(new URL("./data/public-spec/observations.json",import.meta.url));
  if(!response.ok)throw Error();
  data = await response.json();show();el("compare").disabled=false;el("local-pdf").disabled=false;
} catch { el("condition").textContent="The source observations could not be loaded. Use the publication record or download the observations."; }
