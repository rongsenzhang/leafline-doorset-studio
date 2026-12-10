const byId = id => document.getElementById(id);
const numeric = new Intl.NumberFormat("en-GB");
const count = value => numeric.format(value);
const percentage = value => value === null ? "n/a" : (100 * value).toFixed(1) + "%";
const swissNames = {DOOR: "Ordinary door", ENTRANCE_DOOR: "Entrance door", WINDOW: "Window"};
const excludedNames = {
  conflictingCopies: "crops in conflicting copies",
  exactGeometryCopies: "repeated copies",
  geometrySeenInDevelopment: "copies of earlier geometry",
  noSuppliedLabels: "crops without supplied labels"
};
function element(tag, value) {
  const node = document.createElement(tag);
  if (value !== undefined) node.textContent = value;
  return node;
}
function stat(label, value) {
  const item = element("dl");
  item.append(element("dt", label), element("dd", percentage(value)));
  return item;
}
function showDetection(name, kind, metrics) {
  const select = byId(name + "-class");
  byId(name + "-heading").textContent = kind === "all" ? "All door types" : select.selectedOptions[0].text + " doors";
  const {tp, fp, fn, precision, recall, f1} = metrics;
  const predicted = tp + fp;
  byId(name + "-metrics").replaceChildren(stat("Precision", predicted ? precision : null), stat("Recall", recall), stat("F1", f1));
  byId(name + "-counts").textContent = count(tp) + " matched out of " + count(tp + fn) + " labelled doors. " + count(fn) + " missed. " + count(fp) + " false predictions.";
  byId(name + "-hard").textContent = predicted ? "" : "This method did not emit this type. Precision is undefined. The missed doors count towards overall recall.";
}
function drawCad(cad) {
  const method = byId("cad-method").value;
  const kind = byId("cad-class").value;
  const result = cad[method];
  const m = kind === "all" ? result.micro : result.perClass[kind];
  byId("cad-method-note").textContent = method === "fitted"
    ? "The supervised scorer uses the size and shape of each arc, its alignment with possible door leaves and the symmetry of paired arcs. It can propose single and double doors."
    : "The baseline nominates a single door at each qualifying quarter arc and suppresses overlapping boxes.";
  showDetection("cad", kind, m);
  const n = result.negativeCrops;
  byId("cad-negative").textContent = "Across all types, " + count(n.withFalseAlarm) + " of " + count(n.crops) + " crops with no labelled door triggered a false alarm, with " + count(n.falseAlarmCandidates) + " predicted boxes on those crops.";
  const [lower, upper] = result.groupBootstrapF1Interval95;
  byId("cad-interval").textContent = "All-type micro F1 for the selected method is " + percentage(result.micro.f1) + ". The 95% interval from 500 filename-group bootstrap samples is " + percentage(lower) + " to " + percentage(upper) + ".";
}
function drawSplit(cad) {
  const value = byId("cad-split").value;
  const s = cad.split[value];
  const extras = Object.entries(s.excluded).filter(([, v]) => v).map(([k, v]) => count(v) + " " + excludedNames[k]);
  byId("cad-cohort").textContent = count(s.scoredCrops) + " of " + count(s.inputCrops) + " input crops retained across " + count(s.prefixGroups) + " filename groups, with " + count(s.annotatedDoors) + " door instances. Exclusions include " + extras.join(", ") + ".";
}
function drawRaster(result) {
  const kind = byId("raster-class").value;
  showDetection("raster", kind, kind === "all" ? result.micro : result.perClass[kind]);
  const {split, selectedCutoff} = result;
  byId("raster-protocol").textContent = count(result.parameters) + " parameters trained for " + result.epochs + " epochs on " + count(split.fit) + " crops. The selected cutoff of " + selectedCutoff.toFixed(2) + " was tested on the same " + count(split.test) + " held-out crops as the vector model, with exact-type matching at box IoU ≥ 0.50.";
  byId("raster-negative").textContent = "Across all door types, " + count(result.negativeCropsWithProposal) + " of " + count(result.negativeCrops) + " crops with no labelled door triggered at least one false alarm.";
}
function drawCalibration(result) {
  const cutoff = Number(byId("raster-threshold").value);
  const item = result.calibration.find(row => row.cutoff === cutoff);
  const selection = cutoff === result.selectedCutoff ? "This cutoff was selected for the test." : "The held-out results use " + result.selectedCutoff.toFixed(2) + ".";
  byId("raster-calibration").textContent = "Micro F1 on the " + count(result.split.calibration) + " calibration crops was " + percentage(item.f1) + " at cutoff " + cutoff.toFixed(2) + ". " + selection;
}
function outcome(name, predicted, total) {
  const row = element("div");
  row.className = "result-bar";
  const label = element("div");
  const fraction = predicted / total;
  label.append(element("span", name), element("small", count(predicted) + " · " + percentage(fraction)));
  const bar = element("progress");
  bar.max = total;
  bar.value = predicted;
  bar.setAttribute("aria-label", "Predicted as " + name);
  row.append(label, bar);
  return row;
}
function drawSwiss(swiss) {
  const result = swiss[byId("swiss-method").value];
  const kind = byId("swiss-class").value;
  const total = result.perClass[kind].support;
  const row = result.matrix[swiss.classOrder.indexOf(kind)];
  byId("swiss-heading").textContent = "Predictions for " + count(total) + " " + swissNames[kind].toLowerCase() + "s";
  byId("swiss-predictions").replaceChildren(...swiss.classOrder.map((name, i) => outcome(swissNames[name], row[i], total)));
  byId("swiss-all").textContent = "Across all held-out openings, accuracy is " + percentage(result.accuracy) + " and macro F1 is " + percentage(result.macroF1) + ".";
  const s = swiss.split;
  byId("swiss-cohort").textContent = count(s.trainingOpenings) + " openings from " + count(s.trainingSites) + " sites for fitting. " + count(s.testOpenings) + " openings from " + count(s.testSites) + " separate sites for testing.";
}
async function readResult(name) {
  const response = await fetch("data/public-geometry/" + name + ".json");
  if (!response.ok) throw new Error("Result file unavailable");
  return response.json();
}
function connect(ids, render) {
  ids.forEach(id => {
    byId(id).disabled = false;
    byId(id).addEventListener("change", render);
  });
  render();
}
try {
  const [cad, swiss] = await Promise.all([readResult("cad"), readResult("swiss")]);
  connect(["cad-method", "cad-class"], () => drawCad(cad));
  connect(["cad-split"], () => drawSplit(cad));
  connect(["swiss-method", "swiss-class"], () => drawSwiss(swiss));
} catch {
  byId("geo-status").textContent = "The interactive results could not load. Open a result file under Sources and reuse or reload this page.";
}
try {
  const raster = await readResult("raster");
  const threshold = byId("raster-threshold");
  threshold.replaceChildren(...raster.calibration.map(row => {
    const option = element("option", row.cutoff.toFixed(2) + (row.cutoff === raster.selectedCutoff ? " (selected)" : ""));
    option.value = String(row.cutoff);
    return option;
  }));
  threshold.value = String(raster.selectedCutoff);
  connect(["raster-class"], () => drawRaster(raster));
  connect(["raster-threshold"], () => drawCalibration(raster));
} catch {
  byId("raster-status").textContent = "The raster results could not load. Open the linked JSON file or reload the page.";
}
