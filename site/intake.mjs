import {parseSpec,reconcile,openingRegister,deliveryDate,fieldTitles as names} from "./intake-model.mjs";
import {readWorkbook,readSheet} from "./intake-workbook.mjs";
import {readAdapter,readPdf,scopedDrawing} from "./intake-drawing.mjs";

const get = id => document.getElementById(id);
const say = message => {get("intake-status").textContent=message;};
const esc = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const samples = {
  MARKS:["sample/v28/marks/labels.pdf","sample/v28/marks/labels.pdf"],
  PDF:["sample/v2/west-wing-w101.pdf","sample/v2/west-wing-w101.pdf"],
  DXF:["sample/drawings/dxf-marks.json","sample/drawings/west-wing.dxf"],
  IFC:["sample/drawings/ifc-marks.json","sample/drawings/west-wing.ifc"],
  OCR:["sample/drawings/scan-marks.json","sample/drawings/west-wing-label-scan.png"],
};
let pack, report, request=0, redraw=0;
const file = id => get(id).files[0];

function discard() {
  redraw++;
  if (pack?.objectUrl) URL.revokeObjectURL(pack.objectUrl);
  pack?.drawing.dispose?.().catch(()=>{});
  pack=null; report=null;
  get("results").hidden=true;
}
function invalidate() {
  request++; discard(); get("worked").disabled=false;
  say("Inputs changed. Read the selected files to refresh the evidence.");
}
get("files-form").addEventListener("input",invalidate);
async function sourceFile(blob,id,kind,limit) {
  if (!blob || !blob.size || blob.size>limit*1024*1024) throw Error("The "+kind+" file is empty or exceeds "+limit+" MiB.");
  const bytes=await blob.arrayBuffer();
  const hash=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  return {blob,bytes,metadata:{id,kind,name:blob.name,sha256:Array.from(hash,x=>x.toString(16).padStart(2,"0")).join("")}};
}
async function sampleFile(path) {
  const response=await fetch(new URL(path,document.baseURI));
  if (!response.ok) throw Error("The bundled source file could not be opened.");
  return new File([await response.blob()],path.split("/").at(-1));
}
function decode(bytes){return new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
function choices(select,names,optional) {
  select.replaceChildren();
  if (optional) select.append(new Option("No baseline",""));
  for(const name of names) select.append(new Option(name,name));
}
async function openPack(worked) {
  const token=++request;
  discard(); get("worked").disabled=true;
  say("Reading the drawing, workbook and specification on this device…");
  let drawing;
  try {
    const mode=get("example-drawing").value;
    const mixed=worked && mode==="MARKS";
    const bookPath=mixed ? "sample/v28/marks/marks.xlsx" : "sample/v2/west-wing-schedules.xlsx";
    const specPath=mixed ? "sample/v28/marks/clauses.txt" : "sample/specification.txt";
    const files=worked ?
      await Promise.all([sampleFile(samples[mode][0]),sampleFile(bookPath),sampleFile(specPath)]) :
      [file("drawing-file"),file("workbook-file"),file("spec-file"),file("baseline-file")];
    const context=mixed ? {project:"Rook",level:"Lower"} : worked ? {project:"West Wing",level:"Ground floor"} :
      {project:get("project").value.trim(),level:get("level").value.trim()};
    if(!context.project || !context.level) throw Error("Enter the default project and level.");
    const [d,w,s,b]=await Promise.all([sourceFile(files[0],"drawing","drawing",16),sourceFile(files[1],"current","schedule",8),
      sourceFile(files[2],"spec","specification",1),files[3] ? sourceFile(files[3],"previous","baseline",8) : null]);
    const pdf=/\.pdf$/i.test(d.metadata.name);
    if(!pdf && !/\.json$/i.test(d.metadata.name)) throw Error("Choose a vector PDF or drawing adapter JSON.");
    const current=readWorkbook(w.bytes),baseline=b ? readWorkbook(b.bytes) : null;
    const specification=decode(s.bytes);
    drawing=pdf ? await readPdf(d.bytes,context) : readAdapter(decode(d.bytes),context);
    if(worked && drawing.original) {
      const original=await sourceFile(await sampleFile(samples[mode][1]),"original","original drawing",16);
      if(original.metadata.sha256!==drawing.original.sha256.toLowerCase()) throw Error("The receipt fingerprint does not match the bundled original drawing.");
      drawing.original.verifiedAgainstBundledFile=true;
    }
    if(token!==request){await drawing.dispose?.();return;}
    if(drawing.original) d.metadata.original=drawing.original;
    pack={context,drawing,current,baseline,specification,worked,mode,
      objectUrl:pdf ? URL.createObjectURL(d.blob):null,sources:[d,w,s,...(b ? [b]:[])].map(src=>src.metadata)};
    choices(get("current-sheet"),current.names,false);choices(get("baseline-sheet"),(baseline??current).names,true);
    if(worked && current.names.includes("Rev B")) get("current-sheet").value="Rev B";
    get("results").hidden=false;
    calculate();
    get("results-title").scrollIntoView({block:"start"});
  } catch(error) {
    if(token===request) {discard();say(error.message || "Could not read the supplied pack.");}
  } finally {if(token===request) get("worked").disabled=false;}
}
function calculate() {
  if(!pack)return;
  const name=get("current-sheet").value, old=get("baseline-sheet").value;
  const priorMark=report?.records[Number(get("mark-select").value)]?.key;
  report=null;get("result-content").hidden=true;
  try {
    if(!pack.baseline && old===name) throw Error("Choose different current and baseline worksheets, or clear the baseline.");
    const current=readSheet(pack.current,name,pack.context,"current");
    const base=old ? readSheet(pack.baseline??pack.current,old,pack.context,pack.baseline ? "previous":"current") :
      {records:[],issues:[]};
    const registered=openingRegister([...current.records,...base.records]);
    const drawing=scopedDrawing(pack.drawing,registered);
    const specification=parseSpec(pack.specification,pack.context,"spec",registered);
    const issues=[...drawing.issues,...current.issues,...base.issues,...specification.issues];
    report=reconcile({context:pack.context,sources:pack.sources,drawing:drawing.records,current:current.records,previous:base.records,
      specification:specification.records,revision:{current:name,baseline:old||null},issues,drawingPages:pack.drawing.pages??[]});
    const held=report.records.filter(r=>r.status==="held").length;
    const projects=[...new Set(report.records.map(r=>r.key.project))],levels=[...new Set(report.records.map(r=>r.key.level))];
    get("scope").textContent=[projects.length===1 ? projects[0] : projects.length+" projects",
      levels.length===1 ? levels[0] : levels.length+" levels",pack.drawing.format].join(" · ");
    get("intake-totals").innerHTML=[[report.records.length,"opening keys"],[report.records.length-held,"aligned"],[held,"held"],
      [report.records.filter(r=>r.changes.length).length,"changed since baseline"]].map(([n,label])=>'<div><strong>'+n+'</strong><span>'+label+'</span></div>').join("");
    get("pack-issues").innerHTML=issues.length ? '<div class="it-pack-issues"><strong>Pack review items ('+issues.length+')</strong><ul>'+
      issues.slice(0,30).map(e=>'<li>'+esc(e.message)+'</li>').join("")+'</ul>'+
      (issues.length>30?'<p>Showing the first 30. The evidence export retains all pack review items.</p>':'')+'</div>' : "";
    const select=get("mark-select");select.replaceChildren();
    for(const [i,r] of report.records.entries()) select.append(new Option(r.key.mark+" · "+r.key.project+" / "+r.key.level+" · "+r.status,String(i)));
    const keep=priorMark ? report.records.findIndex(r=>JSON.stringify(r.key)===JSON.stringify(priorMark)) : -1;
    const defaultIndex=pack.worked ? report.records.findIndex(r=>r.key.mark===(pack.mode==="MARKS"?"L1-04":"D02")):-1;
    select.selectedIndex=keep>=0 ? keep:defaultIndex>=0 ? defaultIndex:0;
    get("result-content").hidden=false;
    showRecord();
    say("Checked "+report.records.length+" opening keys against "+name+(old ? " and baseline "+old:"")+".");
  } catch(error){say(error.message);}
}
function rows(entries,label) {
  return entries.map(entry=>'<article class="it-source"><h4>'+esc(label)+" · "+esc(entry.sheet)+" · row "+entry.row+
    '</h4><dl>'+Object.entries(entry.values).map(([field,cell])=>'<dt>'+esc(names[field]??field)+'</dt><dd><code>'+esc(cell.cell)+'</code> · '+
    esc(cell.value||"Blank")+(cell.headerUnit?" · header unit "+esc(cell.headerUnit):"")+
    (cell.excelDateSystem?" · "+esc(deliveryDate(cell.value,cell.excelDateSystem)??"unrecognised date")+" (Excel "+esc(cell.excelDateSystem)+")":"")+
    (cell.formula?" · formula":"")+'</dd>').join("")+'</dl></article>').join("");
}
function showRecord() {
  const row=report?.records[Number(get("mark-select").value)];
  get("record").replaceChildren();get("plan-panel").replaceChildren();get("locator-panel").replaceChildren();
  if(!row){get("record").textContent="No matchable opening records.";return;}
  const safe=esc;
  const nameOf=id=>pack.sources.find(s=>s.id===id)?.name ?? id;
  get("record").innerHTML='<h3>'+safe(row.key.mark)+' review</h3>'+
    (row.issues.length ? '<div class="it-record-issues"><ul>'+row.issues.map(i=>'<li>'+safe(i.message)+'</li>').join("")+'</ul></div>' :
      '<p class="it-clean">Checked fields align across the drawing, schedule and specification.</p>')+
    row.changes.map(c=>'<p class="it-change"><strong>'+safe(names[c.field]??c.field)+'</strong> · '+safe(c.from??"absent")+' → '+safe(c.to??"absent")+'</p>').join("")+
    rows(row.schedule,"Current schedule")+row.specification.map(e=>'<article class="it-source"><h4>Specification · '+safe(nameOf(e.sourceId))+' · line '+e.line+
      '</h4><p>'+safe(e.text)+'</p>'+e.notes.map(n=>'<p>'+safe(n)+'</p>').join("")+'</article>').join("")+
    (row.previousSchedule.length ? '<details class="it-help"><summary>Baseline cells</summary>'+rows(row.previousSchedule,"Earlier schedule")+'</details>':"");
  const panel=get("plan-panel");panel.innerHTML="<h3>Drawing evidence</h3>";
  if(row.drawing.length>1) {
    const label=document.createElement("label"),select=document.createElement("select");
    label.textContent="Drawing occurrence";row.drawing.forEach((d,i)=>select.append(new Option(String(i+1)+" · "+d.locator,i)));
    label.append(select);panel.append(label);select.onchange=()=>showMark(row.drawing[Number(select.value)]);
  }
  const evidence=document.createElement("div");evidence.id="drawing-evidence";panel.append(evidence);
  showMark(row.drawing[0]);
  get("locator-panel").innerHTML='<details class="it-help"><summary>Source file fingerprints</summary>'+
    pack.sources.map(s=>'<article class="it-source"><h4>'+safe(s.kind)+' · '+safe(s.name)+'</h4><p>SHA-256 <code>'+safe(s.sha256)+'</code></p>'+
      (s.original ? '<p>'+ (s.original.verifiedAgainstBundledFile ? 'Verified original' : 'Original declared by receipt') +' · '+safe(s.original.name)+' · <code>'+safe(s.original.sha256)+'</code></p>':"")+'</article>').join("")+'</details>';
}
async function showMark(mark) {
  const serial=++redraw, el=get("drawing-evidence");el.replaceChildren();
  if(!mark){el.textContent="No matching drawing mark.";return;}
  const box=mark.pageWidth>0;
  el.innerHTML='<article class="it-source"><h4>'+esc(mark.text)+'</h4><p>'+esc(mark.locator)+(mark.entityId?' · Entity '+esc(mark.entityId):'')+'</p>'+
    (box ? '<p>Top-left box · '+[mark.x,mark.y,mark.width,mark.height].map(n=>n.toFixed(2)).join(", ")+' · '+esc(mark.coordinateUnit)+'</p>':'')+'</article>';
  const vectors=report.drawingPages.find(page=>page.page===mark.page);
  if(vectors) {
    const curves=mark.nearbyCurveCandidates??[];
    el.insertAdjacentHTML("beforeend",'<details class="it-help"><summary>Native vector evidence · page '+mark.page+'</summary><p class="it-muted">'+
      vectors.paths+' top-level painted paths · '+vectors.lines+' straight line segments · '+vectors.cubicCurves+' cubic curves · '+
      vectors.quadraticCurves+' quadratic curves. Nested drawing groups skipped: '+vectors.skippedGroups+'.</p>'+
      '<p class="it-muted">Up to three cubic path envelopes within 48 PDF points of the label centre are shown as review candidates. A nearby curve does not identify a doorset.</p>'+
      (curves.length ? '<label class="it-curve-toggle"><input type="checkbox" id="curve-overlay"> Show candidate envelopes on the drawing</label><ul>'+curves.map(c=>'<li>Display operator '+c.operator+' · '+c.cubicCurves+' cubic curve(s) · '+c.distancePoints+
        ' pt from label · box '+[c.x,c.y,c.width,c.height].map(n=>n.toFixed(1)).join(", ")+' pt</li>').join("")+'</ul>' : '<p>No neighbouring cubic paths in range.</p>')+
      (vectors.candidateLimitReached?'<p>Candidate search limited to the first 2,500 cubic paths.</p>':'')+'</details>');
  }
  if(!box)return;
  const figure=document.createElement("div");figure.className="it-figure";el.append(figure);
  const candidateBoxes=(mark.nearbyCurveCandidates??[]).map(c=>'<rect x="'+c.x+'" y="'+c.y+'" width="'+c.width+'" height="'+c.height+
    '" fill="none" stroke="#176677" stroke-width="2" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>').join("");
  const svg='<svg class="it-overlay" role="img" aria-label="Selected opening bounding box" viewBox="0 0 '+mark.pageWidth+' '+mark.pageHeight+'"><g class="it-candidate-boxes" visibility="hidden">'+candidateBoxes+'</g><rect x="'+(mark.x-1)+'" y="'+
    (mark.y-1)+'" width="'+(mark.width+2)+'" height="'+(mark.height+2)+'" fill="#b1332722" stroke="#a3332c" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>';
  const doc=pack.drawing.document;
  if(doc) {
    try {
      const page=await doc.getPage(mark.page);
      if(serial!==redraw)return;
      const factor=Math.min(1.7,1100/mark.pageWidth,900/mark.pageHeight);
      const view=page.getViewport({scale:factor}), canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.ceil(view.width));canvas.height=Math.max(1,Math.ceil(view.height));
      canvas.setAttribute("aria-label","Drawing page "+mark.page);
      figure.append(canvas);figure.insertAdjacentHTML("beforeend",svg);
      const toggle=el.querySelector("#curve-overlay"), boxes=figure.querySelector(".it-candidate-boxes");
      if(toggle) toggle.onchange=()=>boxes.setAttribute("visibility",toggle.checked?"visible":"hidden");
      await page.render({canvas,viewport:view}).promise;
    } catch {if(serial===redraw) figure.textContent="The page preview could not be drawn. Use the native PDF link.";}
    if(serial!==redraw)return;
    const link=document.createElement("a");link.href=pack.objectUrl+"#page="+mark.page;link.target="_blank";link.rel="noopener";link.textContent="Open source PDF at page "+mark.page+" ↗";el.append(link);
  } else if(pack.worked && pack.mode==="OCR") {
    const image=document.createElement("img");image.src=samples.OCR[1];image.alt="Original authored scan with four opening labels";
    figure.append(image);figure.insertAdjacentHTML("beforeend",svg);
  } else {
    figure.style.aspectRatio=mark.pageWidth+"/"+mark.pageHeight;
    figure.setAttribute("aria-label","Opening location in the receipt coordinate frame");figure.insertAdjacentHTML("beforeend",svg);
    const caption=document.createElement("p");caption.className="it-muted";caption.textContent="Box in the receipt’s coordinate frame.";el.append(caption);
  }
}
get("worked").onclick=()=>openPack(true);
get("files-form").onsubmit=e=>{e.preventDefault();openPack(false);};
function showExampleSource(){
  const mode=get("example-drawing").value;get("example-source").href=samples[mode][1];
  get("sample-help").hidden=mode==="MARKS";
  get("marks-help").hidden=mode!=="MARKS";
}
get("example-drawing").onchange=()=>{
  showExampleSource();
  if(pack?.worked || get("worked").disabled) openPack(true);
};
get("current-sheet").onchange=()=>{
  if(pack.worked && pack.mode==="MARKS" && get("current-sheet").value==="Change AA") get("baseline-sheet").value="Tender 07";
  if(pack.worked && get("current-sheet").value==="Rev C") get("baseline-sheet").value="Rev B";
  if(!pack.baseline && get("current-sheet").value===get("baseline-sheet").value) get("baseline-sheet").value="";
  calculate();
};
get("baseline-sheet").onchange=calculate; get("mark-select").onchange=showRecord;
get("save-intake").onclick=()=>{
  if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)+"\n"],{type:"application/json"}));
  const link=document.createElement("a");link.href=url;link.download="leafline-intake-evidence.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
};
get("open-handover").onclick=()=>{
  if(!report)return;
  try{sessionStorage.setItem("leafline:pending-intake:v2.3",JSON.stringify(report));location.assign("handover.html#intake");}
  catch{say("This browser could not transfer the evidence. Download the JSON and open it in Handover.");}
};

function openMarkExample() {
  if (location.hash!=="#mixed-marks") return;
  get("example-drawing").value="MARKS";
  showExampleSource();
  openPack(true);
}
window.addEventListener("hashchange",openMarkExample);
openMarkExample();
