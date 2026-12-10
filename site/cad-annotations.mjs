// IDs are the raw and remapped label spaces in CADTransformer's AnnoList / RemapDict.
// Each instance may span several SVG primitives. Report only unambiguous IDs.
const doorNames = ["Single door", "Double door", "Sliding door", "Folding door", "Revolving door", "Rolling door"];
const svgNamespace = "http://www.w3.org/2000/svg";
const sizeLimit = 4 * 1024 * 1024;
const classSource = "https://github.com/VITA-Group/CADTransformer/blob/4cf93756642244e4cea35d99912b2d09b20f7387/config/anno_config.py";

export function readAnnotations(text, encoding) {
  if (!["raw", "remapped"].includes(encoding)) throw new Error("Choose the class IDs used by this export.");
  if (text.length > sizeLimit || /<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error("Use a plain SVG annotation file up to 4 MiB.");
  const xml = new DOMParser().parseFromString(text, "image/svg+xml");
  if (xml.documentElement.localName !== "svg" || xml.documentElement.namespaceURI !== svgNamespace || xml.querySelector("parsererror")) {
    throw new Error("The file is not a readable SVG drawing.");
  }
  const instances = new Map();
  const firstDoor = encoding === "raw" ? 3 : 1;
  let annotations = 0, ungrouped = 0;
  const counts = doorNames.map(() => 0);
  for (const part of xml.querySelectorAll("path,circle,ellipse,line,polyline,polygon,rect")) {
    if (part.namespaceURI !== svgNamespace) continue;
    const label = part.getAttribute("semantic-id") ?? part.getAttribute("semanticId");
    if (label === null || !/^\d+$/.test(label)) continue;
    annotations++;
    const semantic = Number(label);
    const id = part.getAttribute("instance-id") ?? part.getAttribute("instanceId");
    if (id === null || !/^\d+$/.test(id)) {
      if (semantic >= firstDoor && semantic < firstDoor + doorNames.length) ungrouped++;
      continue;
    }
    if (!instances.has(id)) instances.set(id, new Set());
    instances.get(id).add(semantic);
  }
  if (!annotations) throw new Error("No primitive-level semantic IDs were found. Choose an annotated SVG export.");
  let ambiguous = 0;
  for (const labels of instances.values()) {
    const matching = [...labels].filter(x => x >= firstDoor && x < firstDoor + doorNames.length);
    if (!matching.length) continue;
    if (labels.size !== 1) { ambiguous++; continue; }
    counts[matching[0] - firstDoor]++;
  }
  return {counts, annotations, ungrouped, ambiguous};
}

export function mountAnnotationReader(container) {
  if (!container) return;
  container.innerHTML = `<details><summary>Inspect a local annotated SVG</summary>
    <p>Choose a drawing you have permission to use. Only the annotation IDs are read in this tab. Counts describe supplied labels, not a detector score.</p>
    <form>
      <label class="field">Class encoding<select required><option value="">Select the encoding from your export</option><option value="raw">Source IDs · single door = 3</option><option value="remapped">CADTransformer remapped IDs · single door = 1</option></select></label>
      <label class="field">Annotated SVG · up to 4 MiB<input type="file" accept=".svg,image/svg+xml" required></label>
      <button class="button secondary" type="submit">Count labelled doors</button>
    </form>
    <p><a href="${classSource}">Check the class mapping ↗</a></p>
    <div role="status" aria-live="polite"></div></details>`;
  const form = container.querySelector("form");
  const output = container.querySelector('[role="status"]');
  let revision = 0;
  form.addEventListener("change", () => { revision++; output.replaceChildren(); });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const generation = ++revision;
    const file = form.querySelector("input").files[0];
    const encoding = form.querySelector("select").value;
    try {
      if (!file || file.size > sizeLimit) throw new Error("Choose a local annotated SVG up to 4 MiB.");
      const result = readAnnotations(await file.text(), encoding);
      if (revision !== generation) return;
      const total = result.counts.reduce((a, b) => a + b, 0);
      const heading = document.createElement("p");
      heading.textContent = `${total} labelled door instances · ${file.name}`;
      const list = document.createElement("ul");
      result.counts.forEach((count, i) => {
        const item = document.createElement("li");
        item.textContent = `${doorNames[i]} · ${count}`;
        list.append(item);
      });
      const note = document.createElement("p");
      note.textContent = `Excluded from the count: ${result.ungrouped} door primitives without a usable instance ID and ${result.ambiguous} instances with conflicting class labels.`;
      output.replaceChildren(heading, list, note);
    } catch (error) {
      if (revision === generation) output.textContent = error.message;
    }
  });
}
