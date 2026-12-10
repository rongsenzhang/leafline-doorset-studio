import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {loadQuoteCase} from "../site/quote-case.mjs";
import * as assembly from "../site/assembly.mjs";
import {parseSpec,reconcile,scopeKey} from "../site/intake-model.mjs";
import {canonical,readJSON,workedSource,openRecord,restore,trace,decided,exportReview} from "../site/handover-domain.mjs";
import {locator,labelSVG} from "../site/handover-qr.mjs";

const quote=await loadQuoteCase({readText:path=>readFile(new URL("../site/"+path,import.meta.url),"utf8")});
const deps={quote,assembly};
const decision={target:"D02",role:"Technical",decision:"requested",reasonCode:"scope",reason:"Request assembly evidence for the revised scope."};
function intake() {
  const context={project:"Clinic example",level:"Ground"},key=scopeKey(context,"D02");
  const sources=["drawing","schedule","specification"].map((kind,i)=>({id:["drawing","current","spec"][i],kind,
    name:"source-"+i,sha256:String(i+1).repeat(64)}));
  const values=Object.fromEntries(Object.entries({mark:"D02",quantity:"1",fire:"FD30S",width:"926",height:"2040",
    acoustic:"35",finish:"Paint grade",evidence:"TRAIN-E02"}).map(([k,value],i)=>[k,{cell:String.fromCharCode(65+i)+"7",value}]));
  return reconcile({context,sources,revision:{current:"Rev B",baseline:null},drawing:[{key,sourceId:"drawing",text:"D02",
    page:1,x:22,y:55,width:10,height:12,pageWidth:610,pageHeight:790}],
    current:[{key,sourceId:"current",sheet:"Rev B",row:7,values}],previous:[],
    specification:parseSpec("D02: Fire FD60S; acoustic 35 dB; width 926 mm; height 2040 mm; finish Paint grade; evidence TRAIN-E02.",context).records});
}
test("all four actual D02 snapshots retain their RFI, source and budget coverage; edited inputs cannot give release",async()=>{
  for(const [step,total] of [22000,22000,22000,56375].entries()) {
    const input=workedSource(quote,step),r=await openRecord(input,deps);
    assert.equal(r.view.subtotal,total);assert.equal(r.view.lines[1].allowance,step===3?34375:null);
    const f=JSON.parse(exportReview(r,"estimator").text);
    assert.equal(f.customerQuotationIssued,false);
    assert.equal(f.lines[1].amountGBP,step===3?"343.75":null);
    assert.equal(f.customerDraft.questions.length,step<2 ? 1 : 0);
    assert.match(f.customerDraft.body,/Dear project team/);
    assert.equal(f.illustrativeD02Margin?.grossMarginOnBudgetValuePercent??null,step===3?9.09:null);
    assert.equal(f.lines[0].sourceRefs.length>0,true);
    input.current.approval.production=true;
    await assert.rejects(()=>openRecord(input,deps),/published training/);
  }
});
test("intake evidence cannot change sheet, cell row, or the opening named in a cited source",async()=>{
  for(const mutate of [
    p=>p.records[0].schedule[0].sheet="Other worksheet",
    p=>p.records[0].schedule[0].values.fire.cell="C15",
    p=>p.records[0].specification[0].text=p.records[0].specification[0].text.replace("D02:","D99:"),
    p=>p.records[0].specification[0].text=p.records[0].specification[0].text.replace("FD60S","FD30S"),
  ]) {
    const changed=intake();mutate(changed);await assert.rejects(()=>openRecord(changed,deps));
  }
});
test("the closer's live measurements preserve each source limit and never imply manufacturing dimensions",async()=>{
  for(const [widthMm,weightKg,expected] of [[1150,86,"hold"],[1000,60,"within"],["",60,"clarify"]]) {
    const r=await openRecord({schema:"leafline.hardware-inputs.v2.3",opening:"D05",inputs:{widthBasis:"leaf",widthMm,weightKg}},deps);
    const bom=JSON.parse(exportReview(r,"bom-json").text);
    assert.match(r.view.lines[0].findings[0],new RegExp(expected));
    assert.equal(bom.lines.length,1);assert.equal(bom.lines[0].category,"Hardware pack");
    assert.equal(bom.lines[0].nominalWidthMm,null);assert.equal(bom.productionReleased,false);
    const id=trace(r).records[0].id;
    assert.equal(new URL(locator(id)).hash,"#trace-"+id);
    assert.ok(labelSVG(id).includes(id));
    assert.throws(()=>locator("Untrusted/locator"));
  }
});
test("intake receipts reconcile from their drawn, sheet and specification evidence; a suppressed conflict is rejected",async()=>{
  const input=intake(),r=await openRecord(input,deps);
  assert.equal(r.view.subtotal,null);
  assert.match(r.view.lines[0].findings.join(" "),/source-conflict/);
  assert.ok(r.view.sources.some(s=>s.locator==="Rev B!C7"));
  assert.ok(r.view.sources.some(s=>s.locator.includes("Page 1")));
  input.records[0].issues=[];input.records[0].status="aligned";
  await assert.rejects(()=>openRecord(input,deps),/reported holds/);
});
test("incoming assembly overrides bind to the genuine rule checks, including scopes outside limits",async()=>{
  for(const opening of ["D03","D08","D11"]) {
    const inputs=assembly.assemblyDefaults(opening),r=await openRecord({schema:"leafline.assembly-inputs.v2.3",opening,inputs},deps);
    const upstream=assembly.evaluateAssembly(opening,inputs);
    assert.deepEqual(r.view.lines[0].sourceIds,upstream.sourceIds);
    assert.ok(r.view.sources.every(s=>s.href));
    assert.equal(r.view.subtotal,null);
    const bom=JSON.parse(exportReview(r,"bom-json").text);
    assert.equal(bom.productionReleased,false);
    assert.ok(bom.lines.every(l=>l.manufacturingDimensions===null && l.componentSKU===null));
  }
  await assert.rejects(()=>openRecord({schema:"leafline.assembly-inputs.v2.3",opening:"D11",inputs:{approved:"true"}},deps),/Unrecognised/);
});
test("turning a workflow decision around retains its previous decision, evidence and immutable history",async()=>{
  const original=await openRecord(workedSource(quote),deps);
  const first=await decided(original,decision,"2026-12-10T12:00:00.000Z");
  const second=await decided(first,{...decision,decision:"reviewed",reasonCode:"correction",reason:"Technical read the revised source."},
    "2026-12-10T12:02:00.000Z");
  assert.equal(original.events.length,0);
  assert.equal(first.events[0].previousDecision,"pending");
  assert.equal(second.events[1].previousDecision,"requested");
  assert.equal(second.events[1].previousHash,first.events[0].hash);
  assert.deepEqual(second.view.lines[1].findings,original.view.lines[1].findings);
  await assert.rejects(()=>decided(second,{...decision,decision:"released"}));
  await assert.rejects(()=>decided(second,{...decision,reason:" "}));
  await assert.rejects(()=>decided(second,{...decision,target:"absent"}));
  const pack=trace(second);
  assert.equal(pack.installationChecklist.length,8);
  assert.ok(pack.installationChecklist.every(item=>item.status==="Unassessed"));
  assert.ok(pack.records.every(item=>item.id.startsWith("DEMO-")));
  assert.deepEqual((await restore(pack,deps)).events,second.events);
  for(const mutate of [s=>s.decisions[1].reason="different",s=>s.caseDigest="0".repeat(64),
    s=>s.authority.production=true,s=>s.installationChecklist[0].status="passed",s=>s.records[1].unresolved=[]]) {
    const changed=structuredClone(pack);mutate(changed);
    await assert.rejects(()=>restore(changed,deps));
  }
});
test("review BOM exports reconcile original nominal sizes and price allowances while quarantining spreadsheet cells",async()=>{
  const r=await openRecord(workedSource(quote),deps);
  const bom=JSON.parse(exportReview(r,"bom-json").text);
  assert.equal(bom.lines.length,6);
  const l=bom.lines.find(l=>l.opening==="D02" && l.category==="Hardware pack");
  assert.equal(l.nominalWidthMm,926);assert.equal(l.nominalHeightMm,2040);assert.equal(l.budgetUnitAllowanceGBP,"27.00");
  assert.equal(l.componentQuantity,null);assert.equal(l.productionReleased,false);assert.ok(l.sourceRefs.some(s=>s.href.includes("/v2.0.0/")));
  const hostile=intake();
  hostile.sources[0].name="=HYPERLINK(123)";
  const sheet=exportReview(await openRecord(hostile,deps),"bom-csv");
  assert.match(sheet.text,/"'=HYPERLINK/);
  assert.ok(sheet.text.split("\r\n").every(row=>!row.startsWith("=")));
});
test("JSON import rejects duplicate, reserved or deeply nested input before building a handover",()=>{
  assert.throws(()=>readJSON('{"a":1,"a":2}'),/Duplicate/);
  assert.throws(()=>readJSON('{"__proto__":1}'),/unsupported/);
  assert.throws(()=>readJSON("[".repeat(42)+"0"+"]".repeat(42)),/nested/);
  assert.deepEqual(readJSON('{"notes":["a:b","x \\" y"]}'),{notes:["a:b",'x " y']});
  assert.equal(canonical({b:2,a:1}),canonical({a:1,b:2}));
});
