const byId = id => document.getElementById(id);
const format = n => n.toLocaleString("en-GB");
const percent = n => n == null ? "—" : (100 * n).toFixed(1) + "%";
const labels = {all:"All door types",sliding:"Sliding",single:"Single swing",double:"Double swing",folding:"Folding",revolving:"Revolving",rolling:"Rolling"};
async function read(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error("File unavailable");
  return response;
}
async function comparison() {
  const data = await (await read("data/door-recall-v26.json")).json();
  const select = byId("kind");
  function render() {
    const k = select.value;
    const pair = k === "all" ? data.paired : data.paired.byClass[k];
    const [before, after] = [data.baseline, data.enhanced].map(m => k === "all" ? m.micro : m.perClass[k]);
    byId("paired").textContent = format(pair.gained) + " newly matched · " + format(pair.lost) + " previously matched doors lost · " + format(pair.stillMissed) + " missed by both.";
    byId("caption").textContent = labels[k] + " · " + format(after.tp + after.fn) + " labelled doors";
    byId("scores").replaceChildren(...[
      ["Recall","recall",percent],["False predictions","fp",format],["Matched doors","tp",format],
      ["Missed doors","fn",format],["Precision","precision",percent],["F1","f1",percent]
    ].map(([name,key,display]) => {
      const row = document.createElement("tr");
      const label = document.createElement("th");
      label.scope = "row"; label.textContent = name; row.append(label);
      for (const value of [before,after]) row.insertCell().textContent = display(value[key]);
      return row;
    }));
    const a = data.baseline.negativeCrops, b = data.enhanced.negativeCrops;
    byId("negatives").textContent = "Across all types, " + format(a.withFalseAlarm) + " → " + format(b.withFalseAlarm) + " of " + format(b.crops) + " door-free crops triggered an alarm. They contained " + format(a.falseAlarmCandidates) + " → " + format(b.falseAlarmCandidates) + " false boxes. A dash indicates undefined precision when the model emitted no boxes.";
    const coverage = data.proposalAudit;
    byId("remaining").textContent = k === "sliding" && coverage ?
      "Of the missed sliders, " + format(coverage.withoutCandidate) + " had no raw box at the required overlap. " + format(coverage.coveredButUnmatched) + " had an overlapping candidate but no final match after scoring and duplicate removal." : "";
    byId("protocol").textContent = "The swing-door outputs were frozen. The sliding-door scorer used " + format(data.split.fit) + " fit crops and a separate " + format(data.split.calibration) + " for threshold selection. The selected score threshold was " + data.calibration.selectedThreshold + ". Both versions were then scored on " + format(data.split.test) + " unchanged test crops.";
  }
  const calibration = data.calibration, threshold = byId("threshold");
  for (const point of calibration.points) {
    threshold.add(new Option(point.threshold.toFixed(2) + (point.threshold === calibration.selectedThreshold ? " · frozen on calibration" : ""), point.threshold));
  }
  threshold.value = String(calibration.selectedThreshold);
  function showCalibration() {
    const selected = calibration.points.find(p => p.threshold === Number(threshold.value));
    byId("calibration-detail").textContent = format(selected.tp) + " of " + format(calibration.sourceSliding) + " sliding doors matched, " + format(selected.fp) + " false boxes. Across all generated candidates, " + format(calibration.withCandidate) + " labelled sliding doors had at least one overlapping candidate. These are calibration results. The held-out table always uses the frozen threshold.";
  }
  threshold.disabled = false;
  threshold.onchange = showCalibration;
  showCalibration();
  const [low,high] = data.paired.groupBootstrapMicroF1Delta95;
  byId("uncertainty").textContent = "The paired 95% bootstrap interval for the overall F1 change is " + (100*low).toFixed(1) + " to " + (100*high).toFixed(1) + " percentage points, resampling filename groups.";
  select.disabled = false;
  select.addEventListener("change", render);
  render();
}
comparison().catch(() => {byId("paired").textContent = "The benchmark could not load. Retry the page or open the results JSON below.";});

const svgNS = "http://www.w3.org/2000/svg";
function node(tag, props) {
  const el = document.createElementNS(svgNS,tag);
  for (const [key,value] of Object.entries(props)) el.setAttribute(key,value);
  return el;
}
const sheet = byId("sheet"), proposals = byId("proposal"), verdict = byId("verdict");
const reviewStatus = text => {byId("review-status").textContent = text;};
let authorIntent = null;
let workshop = null;
let locatingMiss = false;
let observation, backgroundUrl = null, decisions = [], missed = [], sample = false, zoomed = false, revision = 0, drawingRevision = 0;

const stages = {swing:"v2.6 swing geometry",original:"v2.6 sliding detector",rescored:"v2.7 rescored candidate",geometry:"v2.7 new geometry"};
const tour = byId("stage-tour");
const tourNames = {original:"Original", rescored:"Rescored", geometry:"New geometry"};

function buildTour() {
  const buttons = authorIntent.openings.map(opening => {
    const result = workshop.openings[opening.id];
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.mark = opening.id;
    button.textContent = opening.id + " · " + (tourNames[result.stage] || "Manual review");
    button.onclick = () => {
      locatingMiss = result.detectionIndex === null;
      zoomed = !locatingMiss;
      if (locatingMiss) {
        proposals.selectedIndex = -1;
        byId("author-key").open = true;
        byId("missed-form").open = true;
        const [x, y, right, bottom] = opening.box;
        byId("miss-kind").value = opening.type;
        byId("miss-x").value = (x + right) / 2;
        byId("miss-y").value = (y + bottom) / 2;
      } else {
        proposals.selectedIndex = result.detectionIndex;
        byId("missed-form").open = false;
        byId("author-key").open = false;
      }
      draw();
    };
    return button;
  });
  tour.querySelector(".stage-picker").replaceChildren(...buttons);
}

function updateTour(selected) {
  tour.hidden = !(sample && backgroundUrl && workshop && workshop.drawingSha256 === observation.source.sha256);
  byId("jump-to-miss").hidden = tour.hidden || !locatingMiss;
  if (tour.hidden) return;
  for (const button of tour.querySelectorAll("button")) {
    const mark = button.dataset.mark;
    const result = workshop.openings[mark];
    const current = locatingMiss ? result.detectionIndex === null : result.detectionIndex === selected;
    button.setAttribute("aria-pressed", String(current));
    if (!current) continue;
    const messages = {
      original: "The original sliding detector found this two-panel door.",
      rescored: "A candidate existed. Local track and panel evidence brought it back at rescoring.",
      geometry: "The best original box overlapped the key by " + percent(result.bestRawV26IoU) +
        " (IoU), below the 50% match threshold. A new template found the single leaf and travel arrow at " +
        percent(result.matchedIoU) + " IoU."
    };
    byId("stage-note").textContent = mark + " · " + (messages[result.stage] ||
      "The detector missed this opening. Check the dashed outline and confirm its centre under “Record a missed door”.");
  }
}
function validScore(d, newer) {
  if (!newer) return d.scoreKind === (d.type === "sliding" ? "forest-vote" : "log-likelihood-ratio");
  if (d.type !== "sliding") return d.stage === "swing" && d.scoreKind === "log-likelihood-ratio";
  const scores = {original:"forest-vote",rescored:"rescue-score",geometry:"geometry-score"};
  return Object.hasOwn(scores,d.stage) && d.scoreKind === scores[d.stage];
}
function validObservation(o) {
  const quad = a => Array.isArray(a) && a.length === 4 && a.every(Number.isFinite);
  const v = o?.source?.viewBox;
  const newer = o?.schema === "leafline.door-observations.v27" && o.method === "v2.7.0-vector";
  const earlier = o?.schema === "leafline.door-observations.v26" && o.method === "v2.6.0-vector";
  return (newer || earlier)
    && o.coordinateSpace === "source-viewBox" && o.status === "review-required"
    && typeof o.source?.sha256 === "string" && /^[a-f0-9]{64}$/.test(o.source.sha256)
    && quad(v) && v[2] > 0 && v[3] > 0 && Number.isFinite(v[0]+v[2]) && Number.isFinite(v[1]+v[3])
    && Array.isArray(o.detections) && o.detections.every(d => d && ["single","double","sliding"].includes(d.type)
      && quad(d.box) && d.box[2] > d.box[0] && d.box[3] > d.box[1] && Number.isFinite(d.score)
      && validScore(d,newer) && d.status === "review-required");
}
function changeBackground(url) {
  if (backgroundUrl) URL.revokeObjectURL(backgroundUrl);
  backgroundUrl = url;
}
function draw() {
  if (!observation) return;
  const [left,top,width,height] = observation.source.viewBox;
  const selected = proposals.selectedIndex;
  const selectedBox = observation.detections[selected]?.box;
  let region = [left, top, width, height];
  if (zoomed && selectedBox) {
    const [x1,y1,x2,y2] = selectedBox;
    const side = Math.max(x2-x1,y2-y1);
    const w = Math.min(width,side*1.5), h = Math.min(height,Math.max(side*.56,(y2-y1)*1.5));
    region = [Math.min(left+width-w,Math.max(left,(x1+x2-w)/2)),Math.min(top+height-h,Math.max(top,(y1+y2-h)/2)),w,h];
  }
  sheet.setAttribute("viewBox", region.join(" "));
  byId("zoom").disabled = !selectedBox;
  byId("zoom").hidden = locatingMiss;
  byId("zoom").setAttribute("aria-pressed",String(zoomed));
  byId("zoom").textContent = zoomed ? "Show full drawing" : "Zoom to selected door";
  sheet.replaceChildren();
  const image = backgroundUrl && node("image",{href:backgroundUrl,x:left,y:top,width,height,preserveAspectRatio:"none"});
  if (image) sheet.append(image);
  for (const [i, detection] of observation.detections.entries()) {
    const [x,y,right,bottom] = detection.box;
    const focus = !locatingMiss && selected === i;
    const rect = node("rect",{x,y,width:right-x,height:bottom-y,stroke:focus?"#a3332c":"#456655",fill:focus?"#bd4a3030":"#395e4914"});
    rect.addEventListener("click",() => {if (!byId("missed-form").open) {locatingMiss=false; proposals.selectedIndex = i; draw();}});
    const typeSize = Math.max(region[3]*.036, region[2]*.031);
    const text = node("text",{x,y:Math.max(top+typeSize,y-typeSize*.5),"font-size":typeSize,"pointer-events":"none"});
    text.textContent = String(i+1);
    sheet.append(rect,text);
  }
  for (const mark of missed) sheet.append(node("circle",{cx:mark.centre[0],cy:mark.centre[1],r:height*.012,fill:"#753887"}));
  const keyPanel = byId("author-key");
  keyPanel.hidden = !(sample && backgroundUrl && authorIntent?.source.sha256 === observation.source.sha256);
  if (!keyPanel.hidden && keyPanel.open) {
    for (const item of authorIntent.openings) {
      const [x,y,end,bottom] = item.box;
      sheet.append(node("rect",{x,y,width:end-x,height:bottom-y,stroke:"#226285","stroke-dasharray":"4 3",fill:"none","pointer-events":"none"}));
      const size = Math.max(region[3]*.036, region[2]*.031);
      const caption = node("text",{x,y:Math.min(top+height,bottom+size*1.3),"font-size":size,"pointer-events":"none"});
      caption.style.fill="#204f70";caption.textContent=item.id;sheet.append(caption);
    }
  }
  const current = observation.detections[selected];
  updateTour(selected);
  verdict.disabled = !current || locatingMiss;
  if (locatingMiss) {
    verdict.selectedIndex = -1;
    byId("proposal-detail").textContent = "The missing door has no detector proposal. Record it separately below.";
  } else if (current) {
    verdict.value = decisions[selected];
    const measure = current.scoreKind.replaceAll("-", " ");
    byId("proposal-detail").textContent = (current.stage ? stages[current.stage]+" · " : "") + labels[current.type] + " · box [" + current.box.join(", ") + "] · " + measure + " " + current.score.toFixed(3) + ".";
  } else byId("proposal-detail").textContent = "The detector proposed no doors. You can still record a missed opening.";
  byId("drawing-label").textContent = (sample ? "Original example" : "Local receipt") + " · " + observation.detections.length + " proposals · " + (image ? "source drawing matched by SHA-256" : "boxes only; attach the matching SVG for linework");
  byId("manual-list").replaceChildren(...missed.map((mark,i) => {
    const item = document.createElement("li"), remove = document.createElement("button");
    item.append(mark.type + " at " + mark.centre.join(", "));
    remove.type = "button"; remove.textContent = "Remove"; remove.setAttribute("aria-label","Remove missed door " + (i+1));
    remove.onclick = () => {missed.splice(i,1); draw(); reviewStatus("Missed-door mark removed.");};
    item.append(remove); return item;
  }));
}
function loadObservation(o, isSample) {
  if (!validObservation(o)) throw Error("This file is not a valid v2.6 or v2.7 vector detector receipt.");
  byId("author-key").open=false;
  observation=o; sample=isSample; zoomed=false; locatingMiss=false; decisions=o.detections.map(() => "pending"); missed=[];
  byId("missed-form").open=false;
  changeBackground(null);
  proposals.replaceChildren(...o.detections.map((d,i) => {
    const opening = isSample && workshop && authorIntent.openings.find(entry =>
      workshop.openings[entry.id].detectionIndex === i
    );
    const label = opening ? "Door " + opening.id + " · " + tourNames[d.stage] : labels[d.type];
    return new Option((i+1) + " · " + label, i);
  }));
  proposals.disabled = !o.detections.length;
  const rescue = o.detections.findIndex(d => d.stage === "geometry" || d.stage === "rescored");
  const slider = rescue >= 0 ? rescue : o.detections.findIndex(d => d.type === "sliding");
  if (slider >= 0) proposals.selectedIndex = slider;
  if (isSample && workshop) proposals.selectedIndex = workshop.openings.D.detectionIndex;
  for (const id of ["download","drawing","add-miss"]) byId(id).disabled=false;
  for (const id of ["miss-x","miss-y","drawing"]) byId(id).value="";
  draw();
}
async function attachDrawing(file, token, candidate) {
  const bytes = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256",bytes);
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
  if (token !== revision || candidate !== drawingRevision) return;
  if (hex !== observation.source.sha256) throw Error("The drawing hash differs from this receipt. Select the exact source SVG.");
  changeBackground(URL.createObjectURL(new Blob([bytes],{type:"image/svg+xml"})));
  draw();
  reviewStatus("Source drawing verified.");
}
const exampleId = new URLSearchParams(location.search).get("example");
const fourDoors = exampleId === "v27" || exampleId === "v28";
const example27 = fourDoors || exampleId === "v27-original";
const base = fourDoors ? "sample/v28/slider-detail" :
  example27 ? "sample/v27/slider-detail" : "sample/v26/reviewer-plan";
if (example27) {
  byId("intent").href = base + ".intent.json";
  byId("intent").textContent = "Authored opening key";
  byId("review").querySelector("h2").textContent = fourDoors ? "Four doors, three detections." : "Original three-door exercise.";
  const intro = byId("review-intro");
  if (fourDoors) {
    intro.firstChild.textContent = "These boxes were computed offline by the v2.7 Python detector. Select an opening on the original drawing to inspect its result, then mark the missing door. ";
    const proof = document.createElement("a");
    proof.href = base + ".replay.json";
    proof.textContent = "Replay evidence";
    intro.append(" · ", proof);
  }
}
async function example() {
  const token = ++revision, candidate = ++drawingRevision;
  try {
    const [record,svg,intent,replay] = await Promise.all([
      read(base+".observations.json").then(r=>r.json()), read(base+".svg").then(r=>r.blob()),
      example27 ? read(base+".intent.json").then(r=>r.json()) : null,
      fourDoors ? read(base+".replay.json").then(r=>r.json()) : null
    ]);
    if (revision !== token) return;
    if (replay && (replay.drawingSha256 !== record.source.sha256 || intent.source.sha256 !== replay.drawingSha256)) {
      throw Error("The example files refer to different drawings. Refresh to load the current release.");
    }
    authorIntent = intent;
    workshop = replay;
    if (workshop) buildTour();
    byId("key-locations").replaceChildren(...(intent?.openings || []).map(item => {
      const li=document.createElement("li");
      const [x,y,end,bottom]=item.box;
      li.textContent=item.id+" · "+item.location+" · centre ("+((x+end)/2).toFixed(2)+", "+((y+bottom)/2).toFixed(2)+")";
      return li;
    }));
    loadObservation(record,true);
    byId("receipt").value="";
    await attachDrawing(svg,token,candidate);
  } catch(e) {if (token===revision) reviewStatus(e.message);}
}
byId("author-key").ontoggle = draw;
byId("example").onclick = example;
byId("zoom").onclick = () => {locatingMiss=false;zoomed=!zoomed;draw();};
proposals.onchange = () => {locatingMiss=false;draw();};
verdict.onchange = () => {decisions[proposals.selectedIndex]=verdict.value; reviewStatus("Review decision recorded in this tab.");};
byId("receipt").onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  const token = ++revision;
  try {
    const data = JSON.parse(await file.text());
    if (token !== revision) return;
    loadObservation(data,false); reviewStatus("Local receipt loaded. Select the matching source drawing to see linework.");
  } catch(err) {if (token === revision) reviewStatus(err instanceof SyntaxError ? "This file is not valid JSON." : err.message);}
  finally {if (token === revision) e.target.value="";}
};
byId("drawing").onchange = async e => {
  const file = e.target.files[0]; if (!file) return;
  const token=revision, candidate=++drawingRevision;
  try {await attachDrawing(file, token,candidate);}
  catch(err) {if (token===revision && candidate===drawingRevision) reviewStatus(err.message);}
  finally {if (token===revision && candidate===drawingRevision) e.target.value="";}
};
sheet.addEventListener("click", e => {
  if (!observation || !byId("missed-form").open) return;
  const transform = sheet.getScreenCTM();
  if (!transform) return;
  const point = new DOMPoint(e.clientX,e.clientY).matrixTransform(transform.inverse());
  byId("miss-x").value = point.x.toFixed(3); byId("miss-y").value = point.y.toFixed(3);
});
byId("add-miss").onclick = () => {
  const [x,y] = ["miss-x","miss-y"].map(id => byId(id).valueAsNumber);
  const [left,top,w,h] = observation.source.viewBox;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x<left || x>left+w || y<top || y>top+h) {
    reviewStatus("Enter a centre inside the source viewBox [" + [left,top,w,h].join(", ") + "]."); return;
  }
  if (missed.some(mark => mark.centre[0] === x && mark.centre[1] === y)) {
    reviewStatus("A missed door is already recorded at this centre."); return;
  }
  missed.push({type:byId("miss-kind").value,centre:[x,y],status:"review-required"});
  byId("miss-x").value=""; byId("miss-y").value=""; draw();reviewStatus("Missed door recorded for technical review.");
};
byId("download").onclick = () => {
  const record = {schema:observation.schema.replace("door-observations","door-review"),source:observation.source,method:observation.method,
    coordinateSpace:observation.coordinateSpace,status:"review-required",detections:observation.detections.map((d,i)=>({...d,review:decisions[i]})),reportedMisses:missed};
  const url = URL.createObjectURL(new Blob([JSON.stringify(record,null,2)+"\n"],{type:"application/json"}));
  const a=document.createElement("a"); a.href=url; a.download="leafline-review-"+observation.source.sha256.slice(0,12)+".json";
  document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),30000);
  reviewStatus("Review JSON prepared for download.");
};
example();
