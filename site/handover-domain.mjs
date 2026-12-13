/** Review-only handovers. Source findings and budget authority are separate from reviewer workflow decisions. */
import {checkedFields,intakeMark,isIfcMark,openingRegister,parseSpec,reconcile,scheduleMark,worksheetScopeMatches} from "./intake-model.mjs";
import {evaluateHardwareCase} from "./hardware-case.mjs";
export const roles = ["Estimating","Technical","Commercial"];
export const decisions = {pending:"Awaiting review",requested:"Clarification requested",reviewed:"Evidence reviewed",escalated:"Escalated"};
export const reasons = {source:"Source evidence",scope:"Scope clarification",commercial:"Budget basis",correction:"Previous decision corrected",escalation:"Escalation"};
export const maxBytes=24*1024*1024;
const checks=["Match the opening ID with the issued drawing and schedule.",
  "Obtain the applicable assembly scope and current installation instructions.",
  "Verify leaf, frame, seals and hardware identities against the reviewed specification.",
  "Confirm the wall/substrate and fixing method with the project technical reviewer.",
  "Record measured clearances against the applicable installation instructions.",
  "Check the fitted set’s operation, closer and latch under the agreed inspection method.",
  "Record installed identification and photographic or documentary evidence.",
  "Route the inspection record and outstanding findings to the authorised reviewer."];
const msg=(ok,error)=>{if(!ok) throw Error(error);};
const obj=v=>v!==null && typeof v==="object" && !Array.isArray(v);
const str=(v,max=1500)=>typeof v==="string" && v.trim().length>0 && v.length<=max;
const array=(v,max)=>Array.isArray(v) && v.length<=max;
const hash=v=>typeof v==="string" && /^[a-f0-9]{64}$/.test(v);
const safeKeys=new Set(["__proto__","constructor","prototype"]);

export function canonical(v,depth=0) {
  msg(depth<40,"The document is nested too deeply.");
  if(Array.isArray(v)) return "["+v.map(x=>canonical(x,depth+1)).join(",")+"]";
  if(obj(v)) {
    const keys=Object.keys(v).sort();
    msg(keys.every(k=>!safeKeys.has(k)),"An unsupported property name was supplied.");
    return "{"+keys.map(k=>JSON.stringify(k)+":"+canonical(v[k],depth+1)).join(",")+"}";
  }
  msg(v===null || ["string","boolean"].includes(typeof v) || Number.isFinite(v),"Invalid JSON value.");
  return JSON.stringify(v);
}
export async function digest(value) {
  const bytes=new TextEncoder().encode(canonical(value));
  const result=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(result),byte=>byte.toString(16).padStart(2,"0")).join("");
}
export function readJSON(text) {
  msg(typeof text==="string" && new TextEncoder().encode(text).length<=maxBytes,"Choose a JSON file under 24 MiB.");
  const clean=text.replace(/^\uFEFF/,"");
  const parsed=JSON.parse(clean);
  // JSON.parse accepts duplicate keys. Detect these before an earlier issue, rate or decision can disappear.
  const tokens=/"(?:\\.|[^"\\])*"|[{}\[\]:]/g,stack=[];
  let previous,match;
  while((match=tokens.exec(clean))) {
    const token=match[0];
    if(token==="{" || token==="[") {
      msg(stack.length<40,"The document is nested too deeply.");
      stack.push(token==="{" ? new Set() : null);
    } else if(token==="}" || token==="]") stack.pop();
    else if(token===":") {
      const key=JSON.parse(previous), keys=stack.at(-1);
      msg(keys && !safeKeys.has(key) && !keys.has(key),"Duplicate or unsupported JSON key.");
      keys.add(key);
    }
    previous=token;
  }
  msg(obj(parsed),"Expected a handover object.");
  return parsed;
}
const unique=items=>[...new Set(items)];
const money=pence=>pence===null ? "" : (pence/100).toFixed(2);
const sourceText=(src)=>[src.title,src.locator,src.sha256 ? "SHA-256 "+src.sha256 : "",src.href].filter(Boolean).join(" · ");

export function workedSource(model, step=3) {
  let state=model.initial;
  msg(Number.isInteger(step) && step>=0 && step<=3,"Unrecognised worked-case revision.");
  while(state.step<step) state=model.advance(state,state.nextAction);
  return JSON.parse(model.exportFile(state,"handover").text);
}
function quoteView(input,model) {
  msg(canonical(workedSource(model,input.current?.step))===canonical(input),
    "This worked D02 handover does not match the published training sources and revision history.");
  const s=input.current;
  const evidence=s.sources.map(x=>({id:x.id,title:x.title,locator:x.line ? "line "+x.line : x.locator,
    href:x.href,quote:x.quote}));
  const lines=s.lines.map(l=>{
    const row=s.sources.find(x=>x.id==="schedule-"+s.revision.toLowerCase()+"-"+l.id);
    const [,,,w,h]=row.quote.split(",");
    const findings=[l.technicalStatus,...(!l.included ? [l.budgetStatus] : [])];
    return {key:l.id,mark:l.id,project:"West Wing",level:"Ground floor",location:l.location,quantity:l.quantity,widthMm:Number(w),heightMm:Number(h),
      dimensionsBasis:"Nominal schedule dimensions",fire:l.requestedFire,acoustic:l.acousticDb+" dB",
      allowance:l.amountPence,costs:l.breakdownPence,rateId:l.rateId,pricedOn:l.pricedOn,priceBook:l.priceBook,
      rates:l.rates,budgetStatus:l.budgetStatus,sourceIds:l.sourceIds,findings,rfi:l.id==="D02" ? s.rfi : null};
  });
  return {type:"worked",title:"West Wing · D02 worked budget",revision:"Rev "+s.revision+" · "+s.stage,
    scope:s.scenario,lines,sources:evidence,packIssues:[],subtotal:s.subtotalPence,exclusions:s.exclusions,
    history:s.history,asOf:s.asOf};
}
function verifyIssue(item) {
  msg(obj(item) && str(item.code,160) && str(item.message,6000),"Invalid intake issue.");
  return item.code+" · "+item.message;
}
// Earlier v1 receipts only flagged pending values in optional fields. Accept
// precisely that earlier result, then add the new holds to every current view.
// The original receipt and its digest stay intact for existing decision ledgers.
function verifyIntakeRecords(input, checked, lines) {
  const reported = canonical(input.records);
  if (canonical(checked.records) === reported) return;
  const mismatch = "The reported holds or revision changes disagree with the intake source fields.";
  msg(input.reconciliationVersion === undefined && checked.records.every(r => intakeMark(r.key.mark)), mismatch);
  const added = [];
  const legacy = checked.records.map(row => {
    const newHolds = row.issues.filter(issue => issue.code === "unresolved-value" && checkedFields.includes(issue.field));
    added.push(newHolds);
    if (!newHolds.length) return row;
    const issues = row.issues.filter(issue => !newHolds.includes(issue));
    return {...row, issues, status: issues.length ? "held" : "aligned"};
  });
  msg(canonical(legacy) === reported, mismatch);
  for (const [i, holds] of added.entries()) {
    if (!holds.length) continue;
    lines[i].legacyFindings = lines[i].findings;
    lines[i].findings = [...holds.map(issue => "Earlier intake rechecked · "+verifyIssue(issue)), ...lines[i].findings];
  }
}
function intakeView(input) {
  msg(str(input.project,256) && str(input.level,256) && obj(input.revision) &&
    str(input.revision.current,256) && (input.revision.baseline===null || str(input.revision.baseline,256)) &&
    input.approval?.pricing===false && input.approval?.production===false &&
    array(input.sources,100) && input.sources.length && array(input.records,5000) && input.records.length &&
    array(input.packIssues,2000),"Invalid intake envelope or unsupported authority.");
  const sources=[], byId=new Map();
  for(const s of input.sources) {
    msg(obj(s) && str(s.id,256) && !s.id.startsWith("row-") && !byId.has(s.id) && str(s.name,1024) &&
      ["drawing","schedule","baseline","specification","coordination"].includes(s.kind) && hash(s.sha256),"Invalid intake source identity or SHA-256.");
    byId.set(s.id,s);
    sources.push({id:s.id,title:s.name,locator:s.kind+" · SHA-256 "+s.sha256,sha256:s.sha256});
  }
  const keys=new Set();
  const lines=input.records.map((r,i)=>{
    msg(obj(r) && obj(r.key) && [r.key.project,r.key.level,r.key.mark].every(v=>str(v,256)) &&
      (intakeMark(r.key.mark) ?? scheduleMark(r.key.mark))===r.key.mark && ["aligned","held"].includes(r.status) && array(r.issues,2000) &&
      array(r.changes,1000),"Invalid intake record identity or status.");
    const key=JSON.stringify([r.key.project,r.key.level,r.key.mark]);
    msg(!keys.has(key),"Duplicate intake record identity.");keys.add(key);
    msg(array(r.schedule,4000) && array(r.previousSchedule,4000),"Missing schedule evidence.");
    const scheduleRows=[...r.schedule,...r.previousSchedule];
    msg(scheduleRows.every(e=>obj(e?.values)),"Invalid worksheet row.");
    msg(scheduleRows.every(e=>worksheetScopeMatches(r.key,e.values)),
      "The worksheet project or level disagrees with the opening identity.");
    const registered=openingRegister(scheduleRows.map(e=>({key:r.key,values:e.values})));
    const projectMark=!intakeMark(r.key.mark);
    if(projectMark) msg(scheduleRows.length>0,"A project mark must have a worksheet source.");
    const ids=[];
    function ref(e,kind,loc,quote) {
      const doc=byId.get(e.sourceId);
      const priorSheetInCurrentBook=kind==="baseline" && doc?.kind==="schedule" && e.sheet===input.revision.baseline;
      msg(doc?.kind===kind || priorSheetInCurrentBook,"Intake evidence refers to an unknown or mismatched source.");
      const id="row-"+(i+1)+"-"+(ids.length+1);
      const ref={id,title:doc.name,locator:loc,documentId:doc.id,sha256:doc.sha256,quote};
      if(typeof doc.href==="string" && doc.href.startsWith("https://") && URL.canParse(doc.href)) ref.href=doc.href;
      sources.push(ref);
      ids.push(id);
    }
    for(const [field,kind] of [["drawing","drawing"],["schedule","schedule"],["previousSchedule","baseline"],["specification","specification"]]) {
      msg(array(r[field],4000),"Missing intake evidence collection.");
      for(const e of r[field]) {
        msg(obj(e),"Invalid intake evidence.");
        if(kind==="drawing") {
          const mark=projectMark && registered(r.key,r.key.mark) ? scheduleMark(e.text) : intakeMark(e.text);
          msg(str(e.text,8000) && mark===r.key.mark,"Unmatched drawing opening identity.");
          if(isIfcMark(r.key.mark)) msg(e.method==="IFC" && e.entityId===r.key.mark.slice(4),
            "The IFC key must match the source occurrence GlobalId.");
          const rectangle=[e.x,e.y,e.width,e.height,e.pageWidth,e.pageHeight];
          let loc=e.locator;
          if(rectangle.some(v=>v!==undefined)) {
            msg(Number.isInteger(e.page) && e.page>0 && rectangle.every(Number.isFinite) &&
              e.width>=0 && e.height>=0 && e.pageWidth>0 && e.pageHeight>0,"Invalid drawing evidence rectangle.");
            loc="Page "+e.page+" · top-left ("+e.x+", "+e.y+") · "+e.width+" × "+e.height+" · "+(e.coordinateUnit || "source units");
          } else {
            msg(str(e.locator) && (str(e.entityId) || (Number.isInteger(e.page) && e.page>0)),"Missing drawing receipt locator.");
            if(e.entityId) loc+=" · entity "+e.entityId;
          }
          ref(e,kind,loc,e.text);
          if(e.coordination!==undefined) {
            msg(isIfcMark(r.key.mark) && array(e.coordination,1000),"Invalid coordination evidence collection.");
            for(const t of e.coordination) {
              msg(obj(t) && t.globalId===e.entityId && [t.id,t.title,t.status,t.member].every(v=>str(v)),
                "The coordination reference must name this IFC occurrence and its topic.");
              ref(t,"coordination",t.member+" · topic "+t.id+" · selected IfcGuid "+t.globalId,t.status+" · "+t.title);
            }
          }
        } else if(kind==="specification") {
          msg(Number.isInteger(e.line) && e.line>0 && str(e.text,8000) && !/[\r\n]/.test(e.text),"Invalid specification pointer.");
          const parsed=parseSpec(e.text,r.key,e.sourceId,registered);
          const spec=parsed.records[0];
          msg(!parsed.issues.length && parsed.records.length===1 && spec.key.mark===r.key.mark &&
            canonical(spec.values)===canonical(e.values) && canonical(spec.notes)===canonical(e.notes??[]),
            "The specification source text and attributed fields or opening disagree.");
          ref(e,kind,"line "+e.line,e.text);
        } else {
          msg(str(e.sheet,256) && Number.isInteger(e.row) && e.row>0 && obj(e.values),"Invalid schedule row.");
          msg(e.sheet===(kind==="schedule" ? input.revision.current : input.revision.baseline),"Worksheet name disagrees with its selected revision.");
          msg(scheduleMark(e.values.mark?.value)===r.key.mark,"Unmatched worksheet opening identity.");
          const cells=Object.entries(e.values);
          msg(cells.length>0 && cells.length<=200,"Invalid schedule evidence count.");
          const coordinates=new Set();
          for(const [name,cell] of cells) {
            const coord=typeof cell?.cell==="string" && /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(cell.cell);
            msg(obj(cell) && coord && Number(coord[2])===e.row && !coordinates.has(cell.cell) &&
              [null,"string","number","boolean"].includes(cell.value===null ? null : typeof cell.value),"Invalid worksheet cell.");
            coordinates.add(cell.cell);
            ref(e,kind,e.sheet+"!"+cell.cell,name+" = "+(cell.value??""));
          }
        }
      }
    }
    const findings=r.issues.map(verifyIssue);
    if(r.status==="held" && !findings.length) findings.push("Upstream intake hold is unresolved.");
    if(!r.drawing.length || !r.schedule.length || !r.specification.length)
      findings.push("Missing original drawing, schedule or specification support.");
    findings.push("Assembly evidence and estimator price basis require review.");
    const single=r.schedule.length===1 ? r.schedule[0].values : {};
    const value=(...fields)=>fields.map(f=>single[f]?.value).find(v=>v!==null && v!==undefined && v!=="") ?? null;
    const count=value("quantity"), parsedQty=Number(count);
    return {key,mark:r.key.mark,project:r.key.project,level:r.key.level,location:r.key.level,changes:r.changes,
      sourceWidth:value("width"),sourceHeight:value("height"),quantity:count!==null && Number.isSafeInteger(parsedQty) && parsedQty>0 ? parsedQty : null,
      widthMm:null,heightMm:null,dimensionsBasis:"See intake source cells for dimensional basis",fire:value("fire"),acoustic:value("acoustic"),
      allowance:null,costs:null,rateId:null,pricedOn:null,priceBook:null,rates:null,budgetStatus:"Unpriced intake",
      sourceIds:ids,findings:unique(findings),rfi:null};
  });
  const collect=field=>input.records.flatMap(r=>r[field].map(e=>({...e,key:r.key})));
  const checked=reconcile({context:{project:input.project,level:input.level},sources:input.sources,drawing:collect("drawing"),
    current:collect("schedule"),previous:collect("previousSchedule"),specification:collect("specification"),
    revision:input.revision,issues:input.packIssues});
  verifyIntakeRecords(input,checked,lines);
  const projects=unique(lines.map(l=>l.project));
  return {type:"intake",title:projects.length===1?projects[0]:projects.join(" / "),revision:input.revision.current,
    scope:"Visitor intake covering "+projects.length+" project(s). Original SHA-256 values are supplied by the intake exporter.",
    lines,sources,packIssues:input.packIssues.map(verifyIssue),subtotal:null,exclusions:["Commercial rates and technical approval outstanding."],history:[],asOf:null};
}
function assemblyView(input,assembly) {
  msg(["D03","D08","D11"].includes(input.opening) && obj(input.inputs),"Invalid assembly example.");
  const result=assembly.evaluateAssembly(input.opening,input.inputs);
  msg(result.productionReleased===false && Array.isArray(result.checks),"Assembly evidence is unavailable.");
  const defaults=assembly.assemblyDefaults(input.opening);
  msg(Object.keys(input.inputs).every(k=>Object.hasOwn(defaults,k) && typeof input.inputs[k]==="string" && input.inputs[k].length<=500),
    "Unrecognised assembly input.");
  msg(canonical({...defaults,...input.inputs})===canonical(result.inputs),"Assembly input values require correction.");
  return assemblyResult(result,assembly.assemblySources,input.opening,"Independent authored assembly example.");
}
function assemblyResult(result,sourceMap,opening,scope) {
  const sourceIds=unique([...result.sourceIds,...result.checks.flatMap(c=>c.sourceIds)]);
  const sources=sourceIds.map(id=>{
    const s=sourceMap[id];
    msg(s && str(s.title),"Unresolved assembly source: "+id);
    return {id,title:s.title,locator:[s.issuer,s.date,s.locator].filter(Boolean).join(" · "),href:s.href};
  });
  return {type:"assembly",title:opening+" · "+result.title,revision:result.reviewDate||"Assembly review",scope,
    sources,packIssues:[],subtotal:null,exclusions:["Technical and commercial approvals outstanding."],history:[],asOf:null,
    lines:[{key:opening,mark:opening,location:"Independent assembly example",quantity:null,widthMm:null,heightMm:null,
      dimensionsBasis:"No production dimensions established",fire:null,acoustic:null,allowance:null,costs:null,rateId:null,pricedOn:null,
      priceBook:null,rates:null,budgetStatus:"Unpriced assembly review",sourceIds,rfi:null,
      checks:result.checks.map(c=>c.state+" · "+c.owner+" · "+c.summary),
      findings:[...result.checks.filter(c=>c.state==="outside" || c.state==="missing").map(c=>c.state+" · "+c.owner+" · "+c.summary),"Human assessment and production authority outstanding."]}]};
}
export async function combinedSource(inputs) {
  const {evaluateCombined,combinedDefaults}=await import("./assembly-combined.mjs");
  msg(obj(inputs) && Object.keys(inputs).length===Object.keys(combinedDefaults).length &&
    Object.keys(combinedDefaults).every(name=>Object.hasOwn(inputs,name) && typeof inputs[name]==="string" && inputs[name].length<=500),
    "Incomplete combined review. Reopen the assembly case and check the inputs.");
  const result=evaluateCombined(inputs);
  msg(result.productionReleased===false && str(result.opening,32) && result.opening===inputs.opening &&
    canonical(inputs)===canonical(result.inputs), "Review the opening mark and assembly inputs before handover.");
  const source={schema:"leafline.combined-inputs.v2.8",inputs:result.inputs,ruleVersion:result.ruleVersion,
    evidenceDigest:await digest({sources:result.sources,checks:result.checks})};
  return {source,result};
}
function hardwareView(input) {
  const v=input.inputs;
  msg(input.opening==="D05" && obj(v) && Object.keys(v).length===3 &&
    ["widthBasis","widthMm","weightKg"].every(k=>Object.hasOwn(v,k) && (typeof v[k]==="string" || Number.isFinite(v[k])) &&
      String(v[k]).length<80),"Invalid D05 hardware check.");
  const outcome=evaluateHardwareCase(v);
  const sources=[
    {id:"hardware-input",title:"D05 · locally entered measurements",locator:"Leaf width basis, width and weight",
      quote:"Basis "+v.widthBasis+" · width "+v.widthMm+" mm · weight "+v.weightKg+" kg"},
    {id:"ZDC0024",title:"Decrobond · Ironmongery",locator:"p. 1 · closer ZDC0024 · maximum width 1100 mm and weight 80 kg",
      href:"https://decrobond.co.uk/wp-content/uploads/2023/04/Ironmongery.pdf#page=1"}];
  return {type:"hardware",title:"D05 · closer limit check",revision:"D05 hardware review",scope:"Independent case for the proposed ZDC0024 closer.",
    sources,packIssues:[],subtotal:null,exclusions:["Hardware pricing and approval await technical review."],history:[],asOf:null,
    lines:[{key:"D05",mark:"D05",location:"Hardware example",quantity:null,widthMm:null,heightMm:null,
      dimensionsBasis:"User-entered comparison measurements; no nominal production size established",
      fire:null,acoustic:null,allowance:null,costs:null,rateId:null,pricedOn:null,priceBook:null,rates:null,
      budgetStatus:"Unpriced hardware review",sourceIds:sources.map(s=>s.id),rfi:null,
      findings:[outcome.status+" · Proposed closer assessment", "Width ("+v.widthBasis+"): "+outcome.width.state+" · limit "+outcome.width.limit+" mm",
        "Weight: "+outcome.weight.state+" · limit "+outcome.weight.limit+" kg","Final component selection and technical authority outstanding."]}]};
}
export async function openRecord(input,{quote,assembly}) {
  msg(obj(input),"Expected handover JSON.");
  msg(new TextEncoder().encode(canonical(input)).length<=8*1024*1024,"Original evidence exceeds the 8 MiB local handover limit.");
  let view;
  if(input.schema==="leafline.worked-quote.v2") view=quoteView(input,quote);
  else if(input.schema==="leafline.intake.v1") view=intakeView(input);
  else if(input.schema==="leafline.assembly-inputs.v2.3") view=assemblyView(input,assembly);
  else if(input.schema==="leafline.combined-inputs.v2.8") {
    const {source,result}=await combinedSource(input.inputs);
    msg(canonical(source)===canonical(input),"The combined evidence or rule version has changed. Recheck this opening with the current rules.");
    view=assemblyResult(result,result.sources,result.opening,"Combined evidence review · "+result.ruleVersion+" · Illustrative brief with public evidence.");
    view.lines[0].fire=result.inputs.fireClass;
    view.lines[0].checks=result.checks.map(c=>c.state+" · "+c.owner+" · "+c.summary+" ["+c.sourceIds.join(", ")+"]");
  }
  else if(input.schema==="leafline.hardware-inputs.v2.3") view=hardwareView(input);
  else throw Error("Choose a worked D02 handover, intake evidence JSON, or an exported traceability pack.");
  const id=await digest(input);
  return {id,input,view,events:[]};
}
const validTarget=(r,target)=>target==="*case*" || r.view.lines.some(l=>l.key===target);
function checkDecision(r,event) {
  msg(validTarget(r,event.target) && roles.includes(event.role) && Object.hasOwn(decisions,event.decision) &&
    Object.hasOwn(reasons,event.reasonCode) && str(event.reason,1000),"A supported decision, responsible role, target and reason are required.");
  const prev=r.events.findLast(e=>e.target===event.target && e.role===event.role);
  return prev?.decision??"pending";
}
export async function decided(r,{target,role,decision,reasonCode,reason},at=new Date().toISOString()) {
  const prior=checkDecision(r,{target,role,decision,reasonCode,reason});
  msg(prior!==decision,"Choose a change from the current workflow decision.");
  msg(typeof at==="string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(at) &&
    new Date(at).toISOString()===at,"Invalid decision timestamp.");
  msg(r.events.length<500,"This record has reached its 500-event local review limit.");
  const entry={sequence:r.events.length+1,caseDigest:r.id,previousHash:r.events.at(-1)?.hash??r.id,
    target,role,previousDecision:prior,decision,reasonCode,reason:reason.trim(),at};
  return {...r,events:[...r.events,{...entry,hash:await digest(entry)}]};
}
export async function verifyLedger(base,events) {
  msg(array(events,500),"The decision ledger is invalid.");
  let record=base;
  for(const event of events) {
    msg(obj(event),"Invalid decision event.");
    record=await decided(record,event,event.at);
    msg(canonical(record.events.at(-1))===canonical(event),"The decision history failed its integrity check.");
  }
  return record;
}
export async function restore(input,dependencies) {
  if(input?.schema!=="leafline.traceability.v2.3") return openRecord(input,dependencies);
  const base=await openRecord(input.original,dependencies);
  msg(input.caseDigest===base.id,"The source fingerprint is invalid.");
  const record=await verifyLedger(base,input.decisions);
  const expected=trace(record);
  const supplied=canonical(input);
  if (canonical(expected) !== supplied) {
    // A trace exported by the old reader contained the old findings. Rebuild
    // just that representation for comparison. Return the stricter view above.
    for (const [i,line] of record.view.lines.entries()) {
      if (line.legacyFindings) expected.records[i].unresolved=line.legacyFindings;
    }
    msg(canonical(expected)===supplied,"Traceability fields do not match the source and decisions.");
  }
  return record;
}
export function traceId(record,index) { return "DEMO-"+record.id.slice(0,16).toUpperCase()+"-"+String(index+1).padStart(3,"0"); }
function cited(record,l) {
  const ids=new Set(l.sourceIds);
  return record.view.sources.filter(s=>ids.has(s.id));
}
export function trace(record) {
  return {schema:"leafline.traceability.v2.3",caseDigest:record.id,original:record.input,decisions:record.events,
    sourceMeaning:"SHA-256 checks local consistency. Role labels and timestamps are entered on this device.",
    authority:{customerQuotation:false,production:false,installationSignoff:false},
    records:record.view.lines.map((l,i)=>({id:traceId(record,i),project:l.project??record.view.title,level:l.level??null,mark:l.mark,sourceIds:l.sourceIds,
      unresolved:l.findings,workflowDecisions:record.events.filter(e=>e.target===l.key || e.target==="*case*").map(e=>e.sequence)})),
    installationChecklist:checks.map((instruction,i)=>({item:i+1,instruction,status:"Unassessed",evidence:null}))};
}
function bom(record) {
  const categories=record.view.type==="hardware" ? [["Hardware pack","hardware"]] :
    record.view.type==="assembly" ? [["Assembly configuration for technical review",null]] :
      [["Leaf or core","leaf"],["Frame and seals","frame"],["Hardware pack","hardware"]];
  const rows=record.view.lines.flatMap((l,i)=>categories.map(([category,rateKey])=>{
    return {traceId:traceId(record,i),project:l.project??record.view.title,level:l.level??null,opening:l.mark,category,openingQuantity:l.quantity,
      nominalWidthMm:l.widthMm,nominalHeightMm:l.heightMm,dimensionBasis:l.dimensionsBasis,
      sourceWidthAsRecorded:l.sourceWidth??null,sourceHeightAsRecorded:l.sourceHeight??null,
      componentSKU:null,componentQuantity:null,manufacturingDimensions:null,
      budgetUnitAllowanceGBP:l.rates?.[rateKey]??null,rateId:l.rateId,sourceRefs:cited(record,l),
      unresolved:[...record.view.packIssues,...l.findings,"Component SKU, unit count, machining sizes and release authority are unverified."],
      productionReleased:false};
  }));
  return {schema:"leafline.production-review.v2.3",caseDigest:record.id,scope:"Review categories for discussion with Production.",
    revision:record.view.revision,productionReleased:false,lines:rows};
}
function spreadsheetValue(v) {
  const s=String(v??"");
  const safe=/^[\s\uFEFF]*[=+@-]/.test(s) ? "'"+s : s;
  return '"'+safe.replace(/"/g,'""')+'"';
}
function csv(rows) { return rows.map(row=>row.map(spreadsheetValue).join(",")).join("\r\n")+"\r\n"; }
export function exportReview(record,kind) {
  const base="leafline-"+record.id.slice(0,12)+"-";
  const file=(name,obj)=>({filename:base+name+".json",type:"application/json",text:JSON.stringify(obj,null,2)+"\n"});
  if(kind==="trace") return file("traceability",trace(record));
  if(kind==="bom-json") return file("production-review",bom(record));
  if(kind==="bom-csv") {
    const header=["demo_trace_id","project","level","opening","review_category","opening_quantity","nominal_width_mm","nominal_height_mm","dimension_basis","source_width_as_recorded","source_height_as_recorded",
      "component_sku","component_quantity","manufacturing_dimensions","unit_allowance_gbp","rate_id","evidence","unresolved","production_released"];
    const rows=bom(record).lines.map(l=>[l.traceId,l.project,l.level,l.opening,l.category,l.openingQuantity,l.nominalWidthMm,l.nominalHeightMm,
      l.dimensionBasis,l.sourceWidthAsRecorded,l.sourceHeightAsRecorded,null,null,null,l.budgetUnitAllowanceGBP,l.rateId,l.sourceRefs.map(sourceText).join(" | "),l.unresolved.join(" | "),false]);
    return {filename:base+"production-review.csv",type:"text/csv;charset=utf-8",text:csv([header,...rows])};
  }
  if(kind==="estimator") {
    const v=record.view;
    const d02=v.type==="worked" ? v.lines.find(l=>l.mark==="D02") : null;
    const margin=d02?.allowance>0 && d02.costs ? {
      opening:"D02",basis:"Illustrative budget selling value less entered direct cost. Overheads and excluded costs are outside this calculation.",
      sellingValueGBP:money(d02.allowance),directCostGBP:money(d02.costs.cost),differenceGBP:money(d02.costs.markup),
      markupOnCostPercent:Number(d02.rates.markup),grossMarginOnBudgetValuePercent:Number((100*d02.costs.markup/d02.allowance).toFixed(2)),
      sourceId:"rate-D02"} : null;
    const email=d02 ? (d02.rfi.status==="answered" ?
      "Dear project team,\n\nThank you for confirming the D02 requirement in RFI-001. We have recorded the Rev C requirement in our internal review. Technical review of the proposed assembly remains open.\n\nEstimating team" :
      "Dear project team,\n\n"+d02.rfi.question+" Please reference the governing revision in your reply.\n\nEstimating team") :
      "Dear project team,\n\nPlease confirm the governing document revisions and supply scope for this enquiry. We will review any opening-specific questions against your response.\n\nEstimating team";
    return file("estimator-rfi",{schema:"leafline.estimator-rfi.v2.3",caseDigest:record.id,project:v.title,revision:v.revision,
      purpose:"Internal estimator budget and draft RFI. Customer issue requires separate authorisation.",customerQuotationIssued:false,
      currency:"GBP",budgetSubtotalPence:v.subtotal,scope:v.scope,exclusions:v.exclusions,packIssues:v.packIssues,
      illustrativeD02Margin:margin,
      lines:v.lines.map((l,i)=>({traceId:traceId(record,i),project:l.project??v.title,level:l.level??null,opening:l.mark,quantity:l.quantity,amountGBP:l.allowance===null?null:money(l.allowance),
        budgetStatus:l.budgetStatus,rateId:l.rateId,pricedOn:l.pricedOn,priceBook:l.priceBook,breakdownPence:l.costs,
        requirements:{fire:l.fire,acoustic:l.acoustic},outstanding:l.findings,sourceRefs:cited(record,l)})),
      rfi:v.lines.map((l,i)=>({traceId:traceId(record,i),project:l.project??v.title,level:l.level??null,opening:l.mark,customerRFI:l.rfi,
        internalFollowUp:l.findings.map(f=>({owner:"Technical / Estimating",finding:f})),sourceRefs:cited(record,l)})),
      customerDraft:{subject:v.title+" · clarification review",status:"Unsent draft for estimator review",body:email,
        questions:v.lines.filter(l=>l.rfi && l.rfi.status!=="answered").map(l=>({opening:l.mark,question:l.rfi.question})),
        answered:v.lines.filter(l=>l.rfi?.status==="answered").map(l=>({opening:l.mark,rfi:l.rfi.id,reply:l.rfi.reply}))},
      reviewDecisions:record.events});
  }
  throw Error("Unsupported team export.");
}
