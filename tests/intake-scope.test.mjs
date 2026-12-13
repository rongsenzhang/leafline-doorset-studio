import assert from "node:assert/strict";
import test from "node:test";
import {openingRegister, parseSpec, reconcile} from "../site/intake-model.mjs";
import {readAdapter, scopedDrawing} from "../site/intake-drawing.mjs";
import {decided, exportReview, openRecord, restore, trace} from "../site/handover-domain.mjs";

const context = {project:"Rook West",level:"Lower floor"};
function sheetRow(mark, finish="Oak") {
  const fields = {mark, ...context, quantity:"1", fire:"FD30S", acoustic:"35",
    width:"926", height:"2040", finish, evidence:"REF"};
  const values = Object.fromEntries(Object.entries(fields).map(([name,value],i) =>
    [name,{cell:String.fromCharCode(65+i)+"7",value}]));
  return {key:{...context,mark}, sourceId:"current", sheet:"Issued", row:7, values};
}
function sample(mark="G01", finish="Oak") {
  const row = sheetRow(mark,finish);
  const sources = ["drawing","schedule","specification"].map((kind,i) =>
    ({kind,id:["drawing","current","spec"][i],name:kind,sha256:String(i+1).repeat(64)}));
  const text = mark+": Fire FD30S; acoustic 35 dB; width 926 mm; height 2040 mm; finish "+finish+"; evidence REF.";
  const specification = parseSpec(text,context,"spec",openingRegister([row])).records;
  return reconcile({context,sources,revision:{current:"Issued",baseline:"Prior"},
    drawing:[{key:row.key,sourceId:"drawing",text:mark,entityId:"A1",method:"DXF",locator:"Door layer"}],
    current:[row],previous:[{...sheetRow(mark,finish),sheet:"Prior"}],specification});
}

test("non-standard marks require a literal worksheet key in the same project and level", () => {
  const rows = ["G01","L1-04","113.A","101A","01.12"].map(mark => sheetRow(mark));
  const registered = openingRegister(rows);
  for (const {key} of rows) {
    assert.equal(registered({project:"  ROOK  west ",level:"lower FLOOR"},key.mark),true);
    assert.equal(registered({...key,project:"Other"},key.mark),false);
    assert.equal(registered({...key,level:"Upper"},key.mark),false);
  }
  for (const field of ["mark","project","level"]) {
    const row = sheetRow("G01");
    row.values[field].formula = true;
    assert.equal(openingRegister([row])(context,"G01"),false);
  }
  const crossed = sheetRow("G01");
  crossed.values.level.value = "Upper";
  assert.equal(openingRegister([crossed])(context,"G01"),false);
  const spec = parseSpec("G01: Fire FD30S\nLevel: Upper\nG01: Fire FD60S",context,"spec",registered);
  assert.equal(spec.records.length,1);
  assert.equal(spec.records[0].values.fire,"FD30S");
  assert.equal(spec.issues[0].code,"unassigned-spec-line");
});

test("PDF scope filtering explains known marks on other levels even when another mark matched", () => {
  const lower = sheetRow("G01"), upper = sheetRow("113.A");
  upper.key.level = upper.values.level.value = "Upper";
  const label = (level, mark, page) => ({key:{...context, level, mark},page,nearbyCurveCandidates:[]});
  const drawing = {format:"PDF",pages:[{page:1},{page:2}],issues:[],records:[
    label(context.level,"G01",1),label("Upper","113.A",2),label("Upper","G01",2),
    label("Upper","G01",2),label("Upper","2600",2)
  ]};
  const scoped = scopedDrawing(drawing,openingRegister([lower, upper]));
  assert.deepEqual(scoped.records.map(row=>row.key.mark),["G01","113.A"]);
  assert.equal(scoped.issues.length,1);
  assert.equal(scoped.issues[0].code,"other-scope-label");
  assert.match(scoped.issues[0].message,/page 2 .*Upper.*G01/);
  assert.doesNotMatch(scoped.issues[0].message,/2600/);
  assert.deepEqual(drawing.issues,[]);
  assert.equal(scopedDrawing(drawing,openingRegister([])).issues.filter(i=>i.code==="no-page-labels").length,2);
});

test("adapter identifiers must retain their text representation through handover", async () => {
  const marks = [101,"101","01.12"].map((mark,i) => ({mark,entityId:"e"+i,locator:"Door layer"}));
  const doc = {schema:"leafline.drawing-marks.v1",source:{format:"DXF",name:"Rook.dxf",sha256:"a".repeat(64)},marks};
  const drawing = readAdapter(JSON.stringify(doc),context);
  assert.deepEqual(drawing.records.map(item=>item.text),["101","01.12"]);
  assert.equal(drawing.issues.length,1);
  assert.equal(drawing.issues[0].code,"invalid-adapter-mark");
  const input = sample("101");
  const {key,...evidence} = drawing.records[0];
  assert.deepEqual(key,input.records[0].key);
  input.records[0].drawing = [evidence];
  const record = await openRecord(input,{});
  assert.match(record.view.lines[0].findings.join(" "),/schedule-defined-mark/);
});

test("handover checks scope across both worksheets and rejects forged or multiline source identities", async () => {
  for (const mark of ["G01","D07"]) {
    for (const field of ["project","level"]) {
      const changed = sample(mark);
      changed.records[0].key[field] = "Other";
      await assert.rejects(openRecord(changed,{}),/worksheet project or level/);
      for (const kind of ["schedule","previousSchedule"]) {
        const swapped = sample(mark);
        swapped.records[0][kind][0].values[field].value = "Other";
        await assert.rejects(openRecord(swapped,{}),/worksheet project or level/);
      }
    }
    const changed = sample(mark);
    changed.records[0].specification[0].text = "Level: Other\n"+changed.records[0].specification[0].text;
    await assert.rejects(openRecord(changed,{}),/specification pointer/);
  }
  const ordinary = sample();
  ordinary.records[0].schedule[0].values.level.value = " LOWER   FLOOR ";
  assert.equal((await openRecord(ordinary,{})).view.lines[0].level,"Lower floor");
});

test("legacy pending finishes reopen with current holds and keep the original receipt and decision digest", async () => {
  const earlier = sample("D07","TBC");
  delete earlier.reconciliationVersion;
  const row = earlier.records[0];
  assert.deepEqual(row.issues.map(i=>i.code),["unresolved-value"]);
  row.status = "aligned";
  row.issues = [];
  const before = structuredClone(earlier);
  const opened = await openRecord(earlier,{});
  assert.deepEqual(earlier,before);
  const revised = await decided(opened,{target:opened.view.lines[0].key,role:"Technical",
    decision:"requested",reasonCode:"scope",reason:"Obtain finish details."},"2026-12-10T12:00:00.000Z");
  const newTrace = trace(revised);
  const oldTrace = structuredClone(newTrace);
  oldTrace.records[0].unresolved = ["Assembly evidence and estimator price basis require review."];
  for (const pack of [oldTrace,newTrace]) {
    const record = await restore(pack,{});
    assert.equal(record.id,opened.id);
    assert.deepEqual(record.events,revised.events);
    assert.deepEqual(trace(record),newTrace);
    assert.match(record.view.lines[0].findings.join(" "),/Earlier intake rechecked.*finish/);
    const bom = JSON.parse(exportReview(record,"bom-json").text);
    assert.equal(bom.productionReleased,false);
    assert.match(bom.lines[0].unresolved.join(" "),/finish requires clarification/);
  }
  oldTrace.records[0].unresolved = [];
  await assert.rejects(restore(oldTrace,{}),/Traceability fields/);
});

test("the compatibility check cannot erase modern, cross-source or identity holds", async () => {
  for (const mark of ["D07","G01"]) {
    const current = sample(mark,"TBC");
    current.records[0].status = "aligned";
    current.records[0].issues = [];
    await assert.rejects(openRecord(current,{}),/reported holds/);
    delete current.reconciliationVersion;
    current.records[0].schedule[0].values.fire.value = "FD60";
    await assert.rejects(openRecord(current,{}),/reported holds/);
  }
});
