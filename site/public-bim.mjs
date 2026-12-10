import {publicReceipt,receiptDigest,readIfcReceipt,modelSummary,propertyText,makeBimIntake,unknownStorey,verifyIfcBytes} from "./public-bim-model.mjs";

const $=id=>document.getElementById(id);
const node=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;return n;};
const option=(value,label)=>new Option(label,value);
let doc, selected, verified, publicLoaded=false, version=0;
let cachedHosts, hosts, hostStatus="";
async function loadHosts(active) {
  try {
    if(!cachedHosts){
      const res=await fetch("data/public-bim/host-graph.json");
      if(!res.ok)throw Error("The published host graph could not be loaded.");
      const bytes=await res.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
      if(hash!=="1dd5a68160949a202022470ac1065dbc10f459c20d776a17e2b9b43fd3f1864c")throw Error("The host graph fingerprint differs from its published reference.");
      cachedHosts=JSON.parse(new TextDecoder().decode(bytes));
    }
    if(active!==version)return;
    if(cachedHosts.source.sha256!==doc.model.sha256)throw Error("The host graph belongs to a different IFC source.");
    hosts=cachedHosts;$("host-examples").hidden=false;detail();
  } catch(e){if(active===version){hostStatus=e.message;detail();}}
}
function showHost(out,door) {
  out.append(node("h4","Opening and host relationships"));
  if(!hosts){out.append(node("p",hostStatus));return;}
  const entry=hosts.doors[door.globalId];
  if(!entry || !entry.paths.length){out.append(node("p","No explicit IfcRelFillsElement links this occurrence to an opening in the source model."));return;}
  for(const p of entry.paths){
    const h=hosts.hosts[p.host],path=node("ol","");path.className="bim-chain";
    const segments=["IfcDoor #"+entry.door,"IfcRelFillsElement #"+p.fills,"IfcOpeningElement #"+p.opening];
    if(h) segments.push("IfcRelVoidsElement #"+p.voids,h.class+" #"+h.step);
    for(const part of segments)path.append(node("li",part));
    out.append(path);
    if(!h){out.append(node("p","No voiding host is recorded for this opening."));continue;}
    out.append(node("p","Host name: "+(h.name??"unset")+" · GlobalId "+h.globalId));
    if(h.wallProperties===null){out.append(node("p","The host is a building-element proxy. Its role as a wall is unverified."));continue;}
    const declared=h.wallProperties.map(f=>f.name+" = "+(f.value===null?"unset":f.value===""?"empty string":String(f.value))+" · "+
      (f.valueType??f.propertyClass)+" · "+f.scope+" property #"+f.propertyStep+" in Pset_WallCommon #"+f.psetStep);
    const props=declared.length?node("ul",""):node("p","No Pset_WallCommon fields recorded.");
    for(const field of declared)props.append(node("li",field));
    out.append(props);
    if(!h.wallProperties.some(f=>f.name==="FireRating"))out.append(node("p","Pset_WallCommon.FireRating is absent on the host occurrence and its type. Fire resistance is unresolved."));
  }
}
function pair(dl,name,value) { dl.append(node("dt",name),node("dd",value)); }
function facts(title, entries) {
  const list=document.createElement("dl");
  for(const [key,value] of entries) pair(list,key,value);
  $("detail").append(node("h4",title),list);
}
function detail() {
  selected=doc.doors.find(d=>d.globalId===$("occurrence").value);
  const out=$("detail");out.replaceChildren();out.hidden=!selected;$("one").disabled=!selected;
  if(!selected)return;
  const d=selected;
  out.append(node("h3",d.name||"(unnamed occurrence)"));
  facts("IFC occurrence",[
    ["STEP entity","#"+d.step+" · IfcDoor"],["GlobalId",d.globalId],["Tag",d.tag??"Unset"],
    ["Storey",(d.storey??unknownStorey)+(d.storeyId?" · "+d.storeyId:"")],
    ["Type", d.typeStep?"#"+d.typeStep+" · "+(d.typeName??"unnamed type"):"Unset"],
    ["OverallWidth",d.overallWidth===null?"Unset":d.overallWidth+" "+(doc.lengthUnit??"(unit unknown)")],
    ["OverallHeight",d.overallHeight===null?"Unset":d.overallHeight+" "+(doc.lengthUnit??"(unit unknown)")],
  ]);
  facts("Pset_DoorCommon",["FireRating","AcousticRating","IsExternal","SmokeStop"].map(field=>{
    const p=d.properties[field];
    return [field,propertyText(p)+(p?" · "+p.origin+" property set #"+p.psetStep:"")];
  }));
  showHost(out,d);
  out.append(node("h4","Space boundary records"));
  const spaceList=document.createElement("ul");
  for(const s of d.spaceBoundaries)spaceList.append(node("li","IfcRelSpaceBoundary #"+s.relationStep+" → IfcSpace #"+s.step+" · "+(s.name??"unnamed")+" · "+(s.longName??"no long name")));
  out.append(d.spaceBoundaries.length?spaceList:node("p","No explicit IfcSpace boundary for this door in the receipt."));
  out.append(node("h4","BCF selected-component references"));
  for(const t of d.coordination)out.append(node("p",t.status+" · "+t.title+" · "+t.member+" · selected IfcGuid "+d.globalId));
  if(!d.coordination.length)out.append(node("p","No selected component for this GlobalId in the supplied review."));
}
function filter(initial) {
  const s=$("storey").value,q=$("query").value.trim().toLowerCase(), reviewed=$("topic").value==="selected";
  const found=doc.doors.filter(d=>(!s||(d.storey??unknownStorey)===s) && (!reviewed||d.coordination.length) &&
    (!q||[d.name,d.tag,d.globalId,...d.spaceBoundaries.flatMap(b=>[b.name,b.longName])].some(v=>String(v??"").toLowerCase().includes(q))));
  const select=$("occurrence"),previous=select.value;
  select.replaceChildren(...found.map(d=>option(d.globalId,"#"+d.step+" · "+(d.name??"unnamed")+" · "+(d.storey??unknownStorey))));
  if(initial && found.some(d=>d.coordination.length))select.value=found.find(d=>d.coordination.length).globalId;
  else if(found.some(d=>d.globalId===previous))select.value=previous;
  $("matches").textContent=found.length+" of "+doc.doors.length+" occurrences in this selection.";
  detail();
}
function display(opened,label) {
  doc=readIfcReceipt(opened);verified=null;$("verified").textContent="";$("verify-file").value="";$("verify-public").hidden=!publicLoaded;
  const stats=modelSummary(doc);
  $("loaded-model").textContent=doc.project+" · "+doc.ifcSchema+" · "+doc.model.name;
  const metrics=$("metrics");metrics.replaceChildren();
  for(const [name,value] of [["Door occurrences",stats.count],["Storeys with doors",stats.storeys],
    ["Width and height recorded",stats.withDimensions],["Shared name on same storey",stats.repeatedNames],
    ["Explicit space boundary",stats.withSpace],["Selected in BCF review",stats.withBcf],["Non-empty fire text",stats.fireText],
    ["Non-empty acoustic text",stats.acousticText]]) {
    const group=document.createElement("div");pair(group,name,value);metrics.append(group);
  }
  const levels=[...new Set(doc.doors.map(d=>d.storey??unknownStorey))].sort();
  $("storey").replaceChildren(option("","All storeys"),...levels.map(level=>option(level,level)));
  $("query").value="";$("topic").value="";$("browser").hidden=false;$("status").textContent=label;
  $("transfer-status").textContent="";filter(true);
}
async function load(publicModel) {
  const active=++version;hosts=null;$("host-examples").hidden=true;hostStatus=publicModel?"Reading host relationships…":"The published host graph is available for the pinned Schependomlaan model.";
  $("browser").hidden=true;$("status").textContent="Reading the occurrence receipt…";
  try {
    let bytes;
    if(publicModel){
      const res=await fetch(publicReceipt);
      if(!res.ok)throw Error("The public receipt could not be loaded.");
      bytes=await res.arrayBuffer();
      const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
      if(digest!==receiptDigest)throw Error("The downloaded public receipt differs from its published digest.");
    } else {
      const f=$("local-receipt").files[0];if(!f||f.size>16*1024**2)throw Error("Choose an IFC receipt under 16 MiB.");
      bytes=await f.arrayBuffer();
    }
    if(active===version){publicLoaded=publicModel;display(JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes)),
      publicModel?"Published receipt fingerprint verified.":"Local receipt opened. Its source fingerprints are reported by the exporter.");if(publicModel)loadHosts(active);}
  } catch(e){if(active===version)$("status").textContent=e.message;}
}
function prepare(single) {
  const report=makeBimIntake(doc,single?selected.globalId:null);
  if(verified)report.sources[0].browserFileCheck=verified;
  return report;
}
async function checkSource(remote) {
  const active=version,original=doc;verified=null;
  $("verified").textContent="Reading original IFC bytes…";$("verify-public").disabled=true;
  try{
    let bytes;
    if(remote) {
      if(!publicLoaded)throw Error("Choose the original local IFC.");
      const response=await fetch("https://raw.githubusercontent.com/openBIMstandards/Archive-DataSetSchependomlaan/e6971d897b60f04ea28b4e3f2acf80d05f269197/Design%20model%20IFC/IFC%20Schependomlaan.ifc");
      if(!response.ok)throw Error("The original source could not be fetched. Choose a local IFC.");
      bytes=await response.arrayBuffer();
    }else{
      const f=$("verify-file").files[0];if(!f||f.size>128*1024**2)throw Error("Choose an IFC under 128 MiB.");
      bytes=await f.arrayBuffer();
    }
    const result=await verifyIfcBytes(original,bytes);
    if(active===version){
      verified=result;
      $("verified").textContent="Original SHA-256 matched. "+result.matched+" / "+original.doors.length+" receipt identities matched raw STEP declarations. "+
        (result.complete?"The raw identity cross-check is complete.":"The line-based identity cross-check is incomplete for this file.");
    }
  }catch(e){if(active===version)$("verified").textContent=e.message+" This check has not accompanied the handover.";}
  finally{$("verify-public").disabled=false;}
}
$("verify-file").onchange=()=>checkSource(false);$("verify-public").onclick=()=>checkSource(true);
function transfer(single) {
  try {
    const report=prepare(single);
    sessionStorage.setItem("leafline:pending-intake:v2.3",JSON.stringify(report));location.assign("handover.html#intake");
  } catch(e){$("transfer-status").textContent="Handover could not open. Download the intake JSON and import it in Handover. "+e.message;}
}
$("one").onclick=()=>transfer(true);$("all").onclick=()=>transfer(false);
$("download").onclick=()=>{
  try{
    const blob=new Blob([JSON.stringify(prepare(false),null,2)+"\n"],{type:"application/json"});
    const url=URL.createObjectURL(blob), link=document.createElement("a");link.href=url;link.download="ifc-occurrence-intake.json";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){$("transfer-status").textContent=e.message;}
};
$("storey").onchange=()=>filter(false);$("topic").onchange=()=>filter(false);$("query").oninput=()=>filter(false);
$("occurrence").onchange=detail;$("local-receipt").onchange=()=>load(false);
$("restore").onclick=()=>{$("local-receipt").value="";load(true);};
for(const choice of document.querySelectorAll("[data-host-step]"))choice.onclick=()=>{
  if(!hosts || !doc)return;
  const door=doc.doors.find(d=>d.step===Number(choice.dataset.hostStep));
  if(!door)return;
  $("storey").value="";$("query").value="";$("topic").value="";filter(false);
  $("occurrence").value=door.globalId;detail();$("occurrence").focus();
};
load(true);
