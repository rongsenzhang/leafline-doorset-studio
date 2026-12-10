import { estimate, parsePack } from "./engine.mjs";

const release = "v2.0.0";
const repository = "rongsenzhang/leafline-doorset-studio";
const blobBase = "https://github.com/"+repository+"/blob/"+release+"/site/";
const fileBase = "https://raw.githubusercontent.com/"+repository+"/"+release+"/site/";
const paths = {
  scheduleB:"sample/schedule.csv", scheduleC:"sample/v2/schedule-rev-c.csv",
  specification:"sample/specification.txt", priceBook:"sample/v2/price-book.csv",
  question:"sample/v2/rfi-001.txt", reply:"sample/v2/reply-001.txt", policy:"sample/v2/budget-policy.txt",
};
const phases = [
  {stage:"conflict",role:"Estimating",action:"open-case",title:"Checked Rev B sources",date:"2026-12-07"},
  {stage:"rfi-open",role:"Sales",action:"raise-rfi",title:"Raised RFI-001",date:"2026-12-08"},
  {stage:"revision-applied",role:"Sales",action:"apply-rev-c",title:"Recorded customer reply and Rev C",date:"2026-12-09"},
  {stage:"repriced",role:"Estimating",action:"reprice",title:"Applied the dated D02 budget rate",date:"2026-12-10"},
];
const rateFields = ["leaf","frame","hardware","hours","hourly","markup"];
const rateHeader = ["book_id","rate_id","valid_from","valid_to","currency","opening","requested_fire",...rateFields];

function requireValue(condition, message) { if (!condition) throw Error(message); }
function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
function sourceLines(text) { return text.replace(/^\uFEFF/,"").split(/\r\n?|\n/); }
function citation(doc, id, kind, title, revision, line, extra = {}) {
  const quote = doc.lines[line-1];
  requireValue(quote?.trim(),"Missing source for " + id);
  return {id,kind,title,revision,line,quote,path:doc.path,localHref:"./"+doc.path,
    href:blobBase+doc.path+"?plain=1#L"+line,
    ...extra};
}
function workbook(revision, id) {
  const locator = "Rev " + revision + "!" + (id === "D02" ? "F7" : "F6");
  const path = "sample/v2/west-wing-schedules.xlsx";
  return {title:"West Wing schedule workbook",href:fileBase+path,localHref:"./"+path,locator};
}
function parseBook(doc) {
  requireValue(doc.lines[0] === rateHeader.join(","),"Unexpected training price-book schema");
  const rows = new Map();
  for (const [i,line] of doc.lines.entries()) {
    if (!i || !line.trim()) continue;
    const values = line.split(",");
    requireValue(values.length===rateHeader.length,"Invalid training rate row");
    const row = Object.fromEntries(rateHeader.map((k,j)=>[k,values[j]]));
    requireValue(!rows.has(row.opening) && row.currency==="GBP" &&
      /^\d{4}-\d{2}-\d{2}$/.test(row.valid_from) && /^\d{4}-\d{2}-\d{2}$/.test(row.valid_to) &&
      row.valid_from<=row.valid_to && row.book_id && row.rate_id,"Invalid training rate identity");
    rows.set(row.opening,{...row,line:i+1,rates:Object.fromEntries(rateFields.map(k=>[k,row[k]]))});
  }
  return rows;
}
function budgetAmount(row, rate, date) {
  requireValue(rate && date >= rate.valid_from && date <= rate.valid_to &&
    rate.opening===row.id && rate.requested_fire===row.fire,"No matching effective budget rate for " + row.id);
  const priced = estimate(row,rate.rates);
  requireValue(priced,"Incomplete training budget inputs for " + row.id);
  return Object.fromEntries(Object.entries(priced).map(([k,v])=>[k,Math.round(v*100)]));
}
const technicalStatus = "Assembly evidence pending technical review";
const approval = {customerQuote:false,production:false};
function formatPence(pence) { return (pence/100).toFixed(2); }

function buildModel(docs) {
  const packs = [docs.scheduleB,docs.scheduleC].map(doc=>parsePack(doc.text,docs.specification.text));
  for (const pack of packs) requireValue(!pack.errors.length && !pack.unmatched.length,"Invalid worked case sources");
  const [b,c] = packs.map(p=>Object.fromEntries(p.rows.map(r=>[r.id,r])));
  requireValue(!b.D01.issues.length && !c.D01.issues.length &&
    b.D02.issues.length===1 && b.D02.issues[0].code==="SOURCE_CONFLICT" && b.D02.issues[0].field==="fire" &&
    !c.D02.issues.length,"The selected source files do not document the D02 fire revision");
  requireValue(docs.scheduleB.lines.length===docs.scheduleC.lines.length &&
    docs.scheduleB.lines.every((line,i)=>i===b.D02.sourceLine-1 ?
      line.replace(","+b.D02.fire+",",","+c.D02.fire+",")===docs.scheduleC.lines[i] : line===docs.scheduleC.lines[i]),
    "Expected a single revised D02 fire field");
  const book = parseBook(docs.priceBook);
  const sources = [];
  for (const id of ["D01","D02"]) {
    sources.push(citation(docs.scheduleB,"schedule-b-"+id,"schedule","Rev B door schedule · "+id,"B",b[id].sourceLine,
      {related:workbook("B",id)}));
    sources.push(citation(docs.specification,"specification-"+id,"specification","West Wing specification · "+id,
      "Original",b[id].specs[0].line));
  }
  sources.push({id:"drawing-D02",kind:"drawing",title:"W-101 Rev B · D02 drawing mark",revision:"B",line:null,
    quote:"D02",path:"sample/plan.png",href:fileBase+"sample/plan.png",localHref:"./sample/plan.png",
    locator:"West Wing sample label anchor at (645.5, 185.5) px",positionPx:[645.5,185.5],
    related:{title:"W-101 drawing PDF",href:fileBase+"sample/v2/west-wing-w101.pdf#page=1",
      localHref:"./sample/v2/west-wing-w101.pdf#page=1",locator:"Page 1"}});
  for (const id of ["D01","D02"]) {
    const rate = book.get(id);
    requireValue(rate,"Missing worked budget rate");
    sources.push(citation(docs.priceBook,"rate-"+id,"rates","Illustrative price book · "+id,rate.book_id,rate.line));
  }
  sources.push(citation(docs.policy,"budget-policy","policy","Internal budget policy","DEMO-BUD-01",3));
  const question = citation(docs.question,"rfi-001","clarification","RFI-001 · Sales to client","RFI-001",3);
  const reply = citation(docs.reply,"reply-001","reply","Client response to RFI-001","2026-12-09",3);
  const revisionSources = ["D01","D02"].map(id=>citation(docs.scheduleC,"schedule-c-"+id,"schedule",
    "Rev C door schedule · "+id,"C",c[id].sourceLine,{related:workbook("C",id)}));
  const assumptions = [docs.policy.lines[1],docs.policy.lines[2],docs.policy.lines[3]];
  const exclusions = [docs.policy.lines[4]];
  const snapshots = [];
  for (const [step,phase] of phases.entries()) {
    const revised = step>=2, revision = revised ? "C" : "B";
    const previous = snapshots.at(-1);
    const lines = ["D01","D02"].map(id=>{
      const row = (revised ? c : b)[id], d02 = id==="D02";
      const included = !d02 || step===3;
      const rate = book.get(id);
      const pricedOn = included ? phases[d02 ? 3 : 0].date : null;
      const breakdown = included ? budgetAmount(row,rate,pricedOn) : null;
      const reason = !d02 ? "Rev B rate retained. D01’s source fields and price-book basis are unchanged." :
        step===3 ? "Estimator applied the effective FD60S training rate under the internal budget policy." :
        revised ? "Rev C matches the specification. An estimator must apply the dated D02 rate." :
        "The Rev B schedule and specification disagree on the fire requirement.";
      const sourceIds = ["schedule-"+revision.toLowerCase()+"-"+id,"specification-"+id];
      if (d02) sourceIds.push("drawing-D02");
      if (d02 && step>=1) sourceIds.push("rfi-001");
      if (d02 && revised) sourceIds.push("reply-001");
      if (included) sourceIds.push("rate-"+id,"budget-policy");
      return {id,location:row.location,quantity:row.quantity,requestedFire:row.fire,
        specifiedFire:row.specs[0].fields.fire,acousticDb:row.acoustic,technicalStatus,
        budgetStatus:!d02 ? "Included in internal budget" : step===3 ? "Provisional budget only" :
          revised ? "Awaiting estimator repricing" : "Excluded pending clarification",
        included,amountPence:breakdown?.total ?? null,breakdownPence:breakdown,basis:reason,pricedOn,
        rateId:included ? rate.rate_id : null,rates:included ? {...rate.rates} : null,
        priceBook:included ? {id:rate.book_id,validFrom:rate.valid_from,validTo:rate.valid_to,
          sourceId:"rate-"+id} : null,sourceIds};
    });
    const subtotalPence = lines.reduce((sum,l)=>sum+(l.amountPence??0),0);
    const previousSubtotalPence = previous?.subtotalPence ?? subtotalPence;
    const deltaPence = subtotalPence - previousSubtotalPence;
    const event = {step,action:phase.action,title:phase.title,role:phase.role,revision,date:phase.date,subtotalPence,deltaPence};
    const evidence = [...sources];
    if (step>=1) evidence.push(question);
    if (revised) evidence.push(reply,...revisionSources);
    snapshots.push(deepFreeze({caseId:"west-wing-d02",scenario:"Authored two-opening training exercise",
      step,stage:phase.stage,revision,nextAction:phases[step+1]?.action ?? null,
      asOf:phase.date,currency:"GBP",subtotalPence,previousSubtotalPence,deltaPence,lines,
      rfi:{id:"RFI-001",status:step===0 ? "draft" : revised ? "answered" : "open",owner:"Sales",
        question:question.quote,reply:revised ? reply.quote : null,
        sourceIds:[...(step>=1 ? ["rfi-001"] : []),...(revised ? ["reply-001","schedule-c-D02"] : [])]},
      sources:evidence,history:[...(previous?.history ?? []),event],assumptions,exclusions,approval}));
  }
  function validate(state) {
    requireValue(snapshots[state?.step]===state,"Use a snapshot from this case instance");
  }
  return Object.freeze({
    initial:snapshots[0],
    advance(state,action) {
      validate(state);
      requireValue(state.nextAction && action===state.nextAction,"This action is unavailable at the current case step");
      return snapshots[state.step+1];
    },
    exportFile(state,kind) {
      validate(state);
      return makeFile(state,kind,snapshots.slice(0,state.step+1));
    },
  });
}

function csv(rows) {
  return rows.map(row=>row.map(v=>'"'+String(v ?? "").replace(/"/g,'""')+'"').join(",")).join("\r\n")+"\r\n";
}
function makeFile(state,kind,snapshots) {
  const {revision,stage,rfi,lines,caseId,asOf} = state;
  const prefix = caseId+"-rev-"+revision+"-"+stage;
  if (kind==="handover") {
    const payload = {schema:"leafline.worked-quote.v2",release,units:"Calculated GBP amounts in integer pence. Rate inputs keep their labelled units.",
      current:state,previous:snapshots.at(-2) ?? null,snapshots,
      scope:"Fictional D01/D02 case, restricted to internal budget evaluation."};
    return {filename:prefix+"-handover.json",type:"application/json",text:JSON.stringify(payload,null,2)+"\n"};
  }
  const refs = ids => ids.map(id=>state.sources.find(s=>s.id===id)?.href).filter(Boolean).join(" | ");
  const related = ids=>ids.map(id=>state.sources.find(s=>s.id===id)?.related).filter(Boolean)
    .map(file=>file.href+" ("+file.locator+")").join(" | ");
  if (kind==="budget") {
    const header = ["case","stage","schedule_revision","as_of","opening","quantity","schedule_fire","specified_fire",
      "line_status","technical_status","included","amount_gbp","materials_gbp","labour_gbp","direct_cost_gbp","markup_gbp",
      "price_book","rate_id","price_book_valid_from","price_book_valid_to","priced_on",
      "unit_leaf_gbp","unit_frame_seals_gbp","unit_hardware_gbp","hours_per_unit","hourly_gbp","markup_percent_on_cost",
      "basis","revision_subtotal_gbp","prior_subtotal_gbp","delta_gbp",
      "source_locators","related_source_files","exclusions","authority"];
    const rows = lines.map(l=>[caseId,stage,revision,asOf,l.id,l.quantity,l.requestedFire,l.specifiedFire,l.budgetStatus,
      l.technicalStatus,l.included,l.included ? formatPence(l.amountPence) : "",
      ...["materials","labour","cost","markup"].map(k=>l.breakdownPence ? formatPence(l.breakdownPence[k]) : ""),
      l.priceBook?.id,l.rateId,l.priceBook?.validFrom,l.priceBook?.validTo,l.pricedOn,...rateFields.map(k=>l.rates?.[k]),l.basis,
      formatPence(state.subtotalPence),formatPence(state.previousSubtotalPence),formatPence(state.deltaPence),
      refs(l.sourceIds),related(l.sourceIds),state.exclusions.join(" "),"Internal budget only"]);
    return {filename:prefix+"-budget.csv",type:"text/csv;charset=utf-8",text:csv([header,...rows])};
  }
  if (kind==="rfi") {
    const header = ["case","schedule_revision","as_of","rfi","opening","owner","status","question","customer_reply",
      "technical_disposition","source_locators","related_source_files","permitted_use"];
    const evidenceIds = ["schedule-b-D02","specification-D02","drawing-D02",...rfi.sourceIds];
    return {filename:prefix+"-rfi.csv",type:"text/csv;charset=utf-8",text:csv([header,[caseId,revision,asOf,rfi.id,"D02",
      rfi.owner,rfi.status,rfi.question,rfi.reply,technicalStatus,
      refs(evidenceIds),related(evidenceIds),"Internal budget review"]])};
  }
  throw Error("Unknown worked-case export");
}

export async function loadQuoteCase({readText}={}) {
  const read = readText ?? (async path=>{
    const response = await fetch(new URL(path,import.meta.url));
    if (!response.ok) throw Error("Worked-case source unavailable: "+path);
    return response.text();
  });
  const entries = await Promise.all(Object.entries(paths).map(async([key,path])=>{
    const text = await read(path);
    return [key,{path,text,lines:sourceLines(text)}];
  }));
  return buildModel(Object.fromEntries(entries));
}
