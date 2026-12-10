import test from "node:test";
import assert from "node:assert/strict";
import {doorMark,parseSpec,reconcile,deliveryDate} from "../site/intake-model.mjs";
import {readAdapter} from "../site/intake-drawing.mjs";
const context={project:"Test",level:"Ground"};
const valid={fire:"FD30S",acoustic:"35",width:"926",height:"2040",finish:"oak",evidence:"demo",quantity:"1"};
function pack({drawing=[],current=[],previous=[],specification=[],revision={current:"Latest",baseline:null}}={}){
  return reconcile({context,sources:[],drawing,current,previous,specification,revision});
}
const key={...context,mark:"D07"};
const makeRow=(values=valid)=>({key,sourceId:"current",sheet:"Latest",row:3,
  values:Object.fromEntries(Object.entries(values).map(([k,v],i)=>[k,{cell:String.fromCharCode(65+i)+"3",value:v}]))});
const line=(values=valid)=>({key,sourceId:"spec",line:7,text:"Example",values,notes:[]});
test("scoped marks, traceable lines and free-text holds",()=>{
  assert.equal(doorMark("d-07"),"D-07");assert.equal(doorMark("See D07–D08"),null);
  const result=parseSpec("Project: West\nLevel: L1\nD07: fire FD30S; finish Oak.\nIf in doubt, check.\nLevel: L2\nD07: fire FD60S; fire FD90.",context);
  assert.deepEqual(result.records.map(r=>[r.key.project,r.key.level,r.line]),[["West","L1",3],["West","L2",6]]);
  assert.equal(result.issues.length,1);assert.equal(result.records[1].notes.length,1);
});
test("repeated marks, source conflicts, formulas and missing evidence hold the record",()=>{
  const sched=makeRow();sched.values.width.formula=true;
  const result=pack({drawing:[{key},{key}],current:[sched,makeRow()],specification:[line()]});
  assert.deepEqual(result.records[0].issues.map(i=>i.code),["duplicate-drawing","duplicate-schedule"]);
  const separate=pack({drawing:[{key}],current:[sched],specification:[line({...valid,quantity:"2",fire:"FD60S",acoustic:""})]});
  assert.deepEqual(new Set(separate.records[0].issues.map(i=>i.code)),new Set(["formula-cell","source-conflict","missing-field"]));
  assert.equal(separate.approval.production,false);
});
test("revision changes reflect values and distinct levels never merge",()=>{
  const now=makeRow({...valid,fire:"FD60S"}), old=makeRow();
  const result=pack({drawing:[{key},{key:{...key,level:"Upper"}}],current:[now],previous:[old],specification:[line({...valid,fire:"FD60S"})],revision:{current:"Z",baseline:"A"}});
  assert.equal(result.records.length,2);
  assert.deepEqual(result.records[0].changes,[{field:"fire",from:"FD30S",to:"FD60S"}]);
  assert.equal(result.records[0].status,"aligned");assert.equal(result.records[1].status,"held");
});
test("adapter fingerprints and OCR uncertainty survive agreement",()=>{
  const doc={schema:"leafline.drawing-marks.v1",source:{name:"scan.png",sha256:"f".repeat(64),format:"OCR"},
    marks:[{mark:"D07",locator:"OCR label 7",page:1,x:5,y:6,width:10,height:8,pageWidth:100,pageHeight:80}]};
  const read=readAdapter(JSON.stringify(doc),context);
  const result=pack({drawing:read.records,current:[makeRow()],specification:[line()]});
  assert.equal(read.original.sha256,doc.source.sha256);assert.equal(result.records[0].status,"held");
  assert.equal(result.records[0].issues[0].code,"unverified-ocr");
  doc.marks[0].x=200;assert.throws(()=>readAdapter(JSON.stringify(doc),context),/coordinate/);
  assert.throws(()=>readAdapter("{}",context),/Unsupported/);
});
test("optional evidence preserves scope, units and dates, and one-sided or unresolved values stay held",()=>{
  const extra={smoke:"Sa",wallThickness:"100 mm",supplyScope:"complete doorset",glazing:"clear glass",visionPanel:"VP1",
    hardwareSet:"HS-01",handing:"RH",requestedDelivery:"2027-02-18"};
  const scheduled=makeRow({...valid,...extra});
  const spec=line({...valid,...extra,smoke:"S a",wallThickness:"0.1 m",handing:"right-hand",requestedDelivery:"18/02/2027"});
  assert.equal(pack({drawing:[{key}],current:[scheduled],specification:[spec]}).records[0].status,"aligned");
  delete spec.values.hardwareSet;spec.values.wallThickness="110 mm";spec.values.requestedDelivery="31/02/2027";
  const issues=pack({drawing:[{key}],current:[scheduled],specification:[spec]}).records[0].issues;
  assert(issues.some(i=>i.field==="hardwareSet"&&i.code==="missing-field"));
  assert(issues.some(i=>i.field==="wallThickness"&&i.code==="source-conflict"));
  assert(issues.some(i=>i.field==="requestedDelivery"&&i.code==="unrecognised-value"));
  assert.equal(deliveryDate("60","1900"),null);assert.equal(deliveryDate("0","1904"),"1904-01-01");
  assert.equal(deliveryDate("59","1900"),"1900-02-28");assert.equal(deliveryDate("61","1900"),"1900-03-01");
});
