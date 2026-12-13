import {loadQuoteCase} from "./quote-case.mjs";
import * as assembly from "./assembly.mjs";
import * as hardware from "./hardware-case.mjs";
import {roles,decisions,reasons,maxBytes,readJSON,workedSource,combinedSource,openRecord,restore,verifyLedger,decided,exportReview,traceId} from "./handover-domain.mjs";
import {openStore,token} from "./handover-store.mjs";
import {labelSVG,locator,tracePattern} from "./handover-qr.mjs";

const $=id=>document.getElementById(id);
const element=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
const option=(value,label)=>{const o=element("option",label);o.value=value;return o;};
const currency=pence=>pence===null ? "Unpriced" : new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"}).format(pence/100);
const group=(parent,entries)=>{const ul=element("ul");for(const value of entries)ul.append(element("li",value));parent.append(ul);};
const message=text=>{$("action-status").textContent=text;};
let store,dependencies,record,currentRole=roles[0],busy=false;
let wanted=null;
function lock(active) {
  busy=active;
  for(const field of document.querySelectorAll("#load-example,#import-file,#decision-form button,button[data-export]")) field.disabled=active;
}
function line() {return record.view.lines[Number($("line").value)||0];}
function lineLabel(l) {return record?.view.type==="intake" ? [l.project,l.level,l.mark].join(" / ") : l.mark+" · "+l.location;}
function target() {return $("target").value==="case" ? "*case*" : line().key;}
function decisionForm() {
  const current=record.events.findLast(e=>e.role===currentRole && e.target===target())?.decision??"pending";
  $("current-decision").textContent="Current "+currentRole+" decision: "+decisions[current]+".";
  $("decision").replaceChildren(...Object.entries(decisions).filter(([k])=>k!==current).map(([k,v])=>option(k,v)));
}
function displayRole() {
  const body=$("role-body"),v=record.view;
  body.replaceChildren();
  const copy={
    Estimating:["Estimating","Check the internal budget basis and customer clarifications before preparing a quotation draft."],
    Technical:["Technical review","Use the original evidence and unresolved findings to determine the next technical action."],
    Commercial:["Commercial operations","Track review decisions, outstanding scope and responsibility across the handover."],
  }[currentRole];
  body.append(element("h3",copy[0]),element("p",copy[1]));
  const cards=element("div",undefined,"transfer-totals"),metrics={
    Estimating:[[currency(v.subtotal),"Internal budget"],[v.lines.filter(l=>l.allowance!==null).length+" / "+v.lines.length,"Lines with budget allowances"],
      [v.lines.filter(l=>l.rfi && l.rfi.status!=="answered").length,"Customer RFIs awaiting a reply"]],
    Technical:[[v.lines.length,"Openings to review"],[v.sources.length,"Source references"],["Pending","Production authority"]],
    Commercial:[[v.lines.filter(l=>l.findings.length).length,"Openings with outstanding findings"],[record.events.length,"Recorded team decisions"],
      ["Pending","Customer quotation authority"]],
  }[currentRole];
  for(const [value,label] of metrics) {const d=element("div");d.append(element("strong",String(value)),element("span",label));cards.append(d);}
  body.append(cards);
  if(currentRole==="Estimating") body.append(element("p",v.exclusions.join(" "),"help"));
  if(currentRole==="Commercial") body.append(element("p",v.packIssues.length ? v.packIssues.join(" · ") : "Review individual opening findings for the next handoff.","help"));
  if(currentRole==="Technical") body.append(element("p","Review decisions keep each underlying evidence requirement visible.","help"));
  for(const tab of document.querySelectorAll(".transfer-tabs button")) tab.setAttribute("aria-pressed",String(tab.textContent===currentRole));
}
function displayLine() {
  const l=line(),v=record.view,box=$("line-evidence");
  box.replaceChildren(element("p",l.location+" · "+l.budgetStatus));
  if(currentRole==="Estimating") {
    box.append(element("p","Internal allowance: "+currency(l.allowance)+". "+(l.rateId ? "Rate "+l.rateId+" applied "+l.pricedOn+"." : "")));
    if(l.rfi) box.append(element("p",l.rfi.id+" · "+l.rfi.status+". "+(l.rfi.reply??l.rfi.question)));
  } else if(currentRole==="Commercial") {
    const count=record.events.filter(e=>e.target===l.key || e.target==="*case*").length;
    box.append(element("p",count+" applicable team decision"+(count===1?"":"s")+". Customer quotation and production release remain pending."));
  }
  const findings=element("details");findings.open=true;
  findings.append(element("summary","Outstanding findings"));group(findings,[...v.packIssues,...l.findings]);
  const evidence=element("details");evidence.append(element("summary","Source evidence ("+l.sourceIds.length+")"));
  const sourceMap=new Map(v.sources.map(s=>[s.id,s])),list=element("ul");
  for(const id of l.sourceIds) {
    const src=sourceMap.get(id);if(!src)continue;
    const item=element("li");
    if(src.href) {
      const link=element("a",src.title);
      const url=new URL(src.href,location.href);
      if(["https:","http:"].includes(url.protocol)){link.href=url.href;item.append(link);}
      else item.append(src.title);
    } else item.append(src.title);
    item.append(" · "+src.locator);
    if(src.quote) item.append(element("p",src.quote,"help"));
    list.append(item);
  }
  evidence.append(list);
  if(l.checks?.length) {const detail=element("details");detail.append(element("summary","All assembly checks"));group(detail,l.checks);box.append(detail);}
  if(l.changes?.length) {const detail=element("details");detail.append(element("summary","Changes from the baseline worksheet"));
    group(detail,l.changes.map(c=>c.field+": "+(c.from??"absent")+" → "+(c.to??"absent")));box.append(detail);}
  const traceCode=traceId(record,Number($("line").value)||0);
  $("qr-image").src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(labelSVG(traceCode));
  $("qr-image").alt="Demonstration opening trace label "+traceCode;
  $("trace-link").href=locator(traceCode);
  const routes=element("details");routes.append(element("summary","Requested rating and evidence routes"));
  const fire=typeof l.fire==="string" && l.fire.trim() ? l.fire : "Unspecified";
  routes.append(element("p","Requirement as recorded: "+fire+". Confirm its test or classification basis against the cited project record."),
    element("p","British evidence: identify the applicable assembly assessment and its current scope. European evidence: obtain a separate classification for the exact assembly and smoke requirement."));
  const dated=element("a","Review certificate dates and the England transition");dated.href="register.html";routes.append(dated);
  box.append(findings,routes,evidence,element("p","Demonstration trace ID: "+traceCode,"help"));
  decisionForm();
}
function draw(reset=false) {
  const v=record.view;
  $("review").hidden=false;$("record-title").textContent=v.title;$("record-scope").textContent=v.scope;
  $("record-revision").textContent=v.revision+" · "+record.id.slice(0,12);
  const prior=reset ? "0" : $("line").value;
  $("line").replaceChildren(...v.lines.map((l,i)=>option(String(i),lineLabel(l))));
  $("line").value=prior||"0";
  displayRole();displayLine();
  const log=$("decisions");log.replaceChildren();
  if(!record.events.length) log.append(element("li","No team decisions recorded."));
  else for(const e of record.events.slice().reverse()) {
    const name=e.target==="*case*" ? "Whole handover" : lineLabel(v.lines.find(l=>l.key===e.target));
    log.append(element("li",e.role+" · "+name+" · "+decisions[e.previousDecision]+" → "+decisions[e.decision]+
      ". "+reasons[e.reasonCode]+": "+e.reason+" ("+e.at+")"));
  }
}
async function fromStored(saved) {
  const base=await openRecord(saved.original,dependencies);
  if(base.id!==saved.id)throw Error("Stored evidence failed its fingerprint check.");
  const r=await verifyLedger(base,saved.events);
  if(token(r)!==saved.token)throw Error("Stored decisions failed their integrity check.");
  return r;
}
async function select(candidate) {
  const desiredIndex=wanted ? candidate.view.lines.findIndex((_,i)=>traceId(candidate,i)===wanted) : -1;
  if(wanted && desiredIndex<0) throw Error("This file does not match the scanned trace ID. Import the matching traceability pack.");
  if(store) {
    const existing=await store.getRecord(candidate.id);
    if(existing) {
      const stored=await fromStored(existing), n=Math.min(stored.events.length,candidate.events.length);
      if(n && stored.events[n-1].hash!==candidate.events[n-1].hash)
        throw Error("Decision histories diverge. The stored history was retained.");
      if(stored.events.length>=candidate.events.length) candidate=stored;
    }
    await store.write(candidate,existing?.token??null);
  }
  record=candidate;$("reason").value="";$("target").value="opening";draw(true);
  if(desiredIndex>=0) {$("line").value=String(desiredIndex);displayLine();wanted=null;}
  await refreshSaved();
  message(store ? "Handover open. Evidence and decisions are saved in this browser." :
    "Browser storage is unavailable. Export a traceability pack before leaving.");
}
async function act(fn) {
  if(busy)return;
  lock(true);
  try{await fn();}catch(e){message(e.message || "The handover could not be opened.");}finally{lock(false);}
}
async function refreshSaved() {
  const entries=await store?.list()??[];
  $("saved-chooser").hidden=!entries.length;
  $("saved-record").replaceChildren(...entries.map(e=>option(e.id,e.title+" · "+e.revision+" · "+e.id.slice(0,8))));
  if(record)$("saved-record").value=record.id;
}
async function resolveTrace() {
  wanted=location.hash.slice(7);
  record=null;$("review").hidden=true;
  if(!tracePattern.test(wanted))throw Error("This trace locator is invalid. Choose a handover file.");
  await refreshSaved();
  const candidates=(await store?.list()??[]).filter(e=>e.id.slice(0,16).toUpperCase()===wanted.split("-")[1]);
  if(candidates.length===1) {const saved=await store.getRecord(candidates[0].id);await select(await fromStored(saved));return;}
  message("Trace "+wanted+" needs its matching traceability pack on this device. Choose the file to open this opening.");
}
window.addEventListener("hashchange",()=>{if(location.hash.startsWith("#trace-") && dependencies)act(resolveTrace);});
async function example(value,step=3) {
  if(value==="worked")return openRecord(workedSource(dependencies.quote,step),dependencies);
  if(value==="D05")return openRecord({schema:"leafline.hardware-inputs.v2.3",opening:"D05",inputs:hardware.readHardwareInputs()},dependencies);
  return openRecord({schema:"leafline.assembly-inputs.v2.3",opening:value,inputs:assembly.readAssemblyInputs(value)},dependencies);
}
function download(f) {
  const url=URL.createObjectURL(new Blob([f.bytes ?? f.text],{type:f.type})),a=element("a");
  a.href=url;a.download=f.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1200);
}
for(const role of roles) {
  const b=element("button",role);b.type="button";
  b.addEventListener("click",()=>{currentRole=role;displayRole();displayLine();});
  document.querySelector(".transfer-tabs").append(b);
}
$("reason-code").append(...Object.entries(reasons).map(([k,v])=>option(k,v)));
$("line").addEventListener("change",()=>displayLine());
$("target").addEventListener("change",()=>decisionForm());
$("load-example").addEventListener("click",()=>act(async()=>{wanted=null;history.replaceState(null,"",location.pathname);
  await select(await example($("example").value));}));
$("open-saved").addEventListener("click",()=>act(async()=>{
  const saved=await store.getRecord($("saved-record").value);
  if(saved) await select(await fromStored(saved));
}));
$("remove-saved").addEventListener("click",()=>act(async()=>{
  const saved=await store.getRecord($("saved-record").value);
  if(!saved)return;
  const selected=await fromStored(saved);
  if(!confirm("Remove “"+selected.view.title+"” and its decision history from this device? Keep a traceability export if you need it later."))return;
  await store.remove(selected);
  if(record?.id===selected.id) {record=null;$("review").hidden=true;}
  await refreshSaved();message("Removed the selected handover and its decisions from this browser.");
}));
$("qr-download").addEventListener("click",()=>{
  if(!record)return;const id=traceId(record,Number($("line").value)||0);
  download({filename:id+"-label.svg",type:"image/svg+xml",text:labelSVG(id)});
});
$("import-file").addEventListener("change",()=>{
  const file=$("import-file").files[0];if(!file)return;
  act(async()=>{try{
    if(file.size>maxBytes)throw Error("Choose a JSON file under 24 MiB.");
    await select(await restore(readJSON(await file.text()),dependencies));
  }finally{$("import-file").value="";}});
});
$("decision-form").addEventListener("submit",e=>{e.preventDefault();act(async()=>{
  const next=await decided(record,{role:currentRole,target:target(),decision:$("decision").value,
    reasonCode:$("reason-code").value,reason:$("reason").value});
  if(store) await store.write(next,token(record));
  record=next;$("reason").value="";draw();
  message(store?"Decision saved. Source findings and release holds remain visible.":"Decision recorded in this tab. Export the traceability pack to keep it.");
});});
for(const button of document.querySelectorAll("button[data-export]")) button.addEventListener("click",()=>act(async()=>{
  const kind=button.dataset.export;
  const output=exportReview(record,kind==="bom-xlsx" ? "bom-json" : kind);
  if(kind==="bom-xlsx") {
    const {reviewWorkbook}=await import("./handover-workbook.mjs");
    output.bytes=reviewWorkbook(JSON.parse(output.text));
    output.filename=output.filename.replace(/\.json$/,".xlsx");
    output.type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  download(output);message("Prepared "+output.filename+".");
}));
await act(async()=>{
  dependencies={quote:await loadQuoteCase(),assembly};
  try{store=await openStore();}catch{store=null;}
  if(location.hash.startsWith("#trace-")) {
    await resolveTrace();return;
  }
  if(location.hash==="#combined") {
    const key="leafline.assembly.combined.v1";
    const pending=sessionStorage.getItem(key);
    if (!pending) {
      await refreshSaved();
      message("Open the combined case in Evidence and send it to Handover, or select a saved review below.");
      return;
    }
    const {source}=await combinedSource(readJSON(pending));
    currentRole="Technical";
    await select(await openRecord(source,dependencies));
    history.replaceState(null,"","#trace-"+traceId(record,0));
    sessionStorage.removeItem(key);
    return;
  }
  const assemblyMark=location.hash.match(/^#assembly-(D03|D08|D11)$/)?.[1];
  if(assemblyMark) { $("example").value=assemblyMark; await select(await example(assemblyMark));return; }
  if(location.hash==="#hardware-D05") { $("example").value="D05";await select(await example("D05"));return; }
  const worked=location.hash.match(/^#worked-D02(?:-([0-3]))?$/);
  if(worked) {await select(await example("worked",Number(worked[1]??3)));return;}
  if(location.hash==="#intake") {
    let text;try{text=sessionStorage.getItem("leafline:pending-intake:v2.3");}catch{}
    if(text){const payload=readJSON(text);if(payload.schema!=="leafline.intake.v1")throw Error("The pending export is not an intake record.");
      await select(await restore(payload,dependencies));sessionStorage.removeItem("leafline:pending-intake:v2.3");return;}
    const active=await store?.getActive(), saved=active && await store.getRecord(active);
    if(saved?.original?.schema==="leafline.intake.v1") {await select(await fromStored(saved));return;}
    await refreshSaved();message("Choose a document intake export or open a saved intake handover. This device has no current intake selection.");return;
  }
  const active=await store?.getActive();
  if(active) {
    const saved=await store.getRecord(active);
    if(saved){record=await fromStored(saved);draw(true);await refreshSaved();message("Restored the locally saved handover and decision history.");return;}
  }
  await select(await example("worked"));
});
