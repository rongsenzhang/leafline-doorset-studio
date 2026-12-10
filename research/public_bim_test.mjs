import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {readIfcReceipt,modelSummary,propertyText,makeBimIntake,receiptDigest,verifyIfcBytes} from "../site/public-bim-model.mjs";
import {openRecord,exportReview} from "../site/handover-domain.mjs";
const buf=await readFile(new URL("../site/data/public-bim/schependomlaan.json",import.meta.url));
const doc=readIfcReceipt(JSON.parse(buf));
const topicDoor=doc.doors.find(d=>d.step===209817);
test("pinned model facts, original units and publication receipt fingerprint",()=>{
  assert.equal(createHash("sha256").update(buf).digest("hex"),receiptDigest);
  assert.deepEqual(modelSummary(doc),{count:205,storeys:4,withDimensions:104,repeatedNames:166,withSpace:52,withBcf:6,fireText:15,acousticText:0});
  assert.equal(doc.project,"10 Appartementen Schependomlaan");assert.equal(doc.lengthUnit,"MILLIMETRE");assert.equal(doc.millimetresPerUnit,1);
  assert.equal(doc.reviewTopicCount,6);assert.equal(new Set(doc.doors.map(d=>d.name)).size,31);
  assert.equal(doc.doors.filter(d=>d.properties.AcousticRating?.value==="").length,30);
  assert.equal(doc.doors.filter(d=>!(d.properties.AcousticRating)).length,175);
  const first=doc.doors.find(d=>d.step===63563);
  assert.equal(first.globalId,"2IW6IWMcn9p9GSb$1bcM9y");assert.equal(first.spaceBoundaries[0].relationStep,1049166);
  assert.equal(propertyText(undefined),"Absent");assert.equal(propertyText({value:""}),"Empty string in source");
});
test("205 identities remain separate, held and unpriced from original intake through 615 staging rows",async()=>{
  const receipt=makeBimIntake(doc), handover=await openRecord(receipt,{}), lines=JSON.parse(exportReview(handover,"bom-json").text).lines;
  assert.equal(receipt.records.length,205);assert.equal(new Set(receipt.records.map(r=>r.key.mark)).size,205);
  assert(receipt.records.every(r=>r.status==="held" && !r.schedule.length && !r.specification.length));
  assert.equal(lines.length,615);assert.equal(new Set(lines.map(l=>l.traceId)).size,205);
  assert(lines.every(l=>l.productionReleased===false && l.budgetUnitAllowanceGBP===null && l.openingQuantity===null));
  const estimator=JSON.parse(exportReview(handover,"estimator").text);
  assert.equal(estimator.budgetSubtotalPence,null);assert.equal(estimator.customerQuotationIssued,false);
  assert.equal(lines.filter(l=>l.sourceRefs.some(s=>s.documentId==="bcf")).length,18);
});
test("published BCF selection is attributed to its own file and bound to the GUID",async()=>{
  const receipt=makeBimIntake(doc,topicDoor.globalId);assert.equal(topicDoor.globalId,"1uxuNhGl5C28Agr6eD5Bmj");
  const handover=await openRecord(receipt,{});const row=JSON.parse(exportReview(handover,"bom-json").text).lines[0];
  assert.deepEqual(row.sourceRefs.map(s=>s.sha256),[doc.model.sha256,doc.review.sha256]);
  assert.match(row.sourceRefs[0].locator,/IfcDoor #209817/);assert.match(row.sourceRefs[1].locator,/1d6b8eb4-ada1-45ca-b669-8978385ce436\/viewpoint.bcfv/);
  assert(row.unresolved.some(s=>s.includes("Intersections Between Door and Slab")));
  const wrong=structuredClone(receipt);wrong.records[0].drawing[0].coordination[0].globalId=doc.doors[0].globalId;
  await assert.rejects(()=>openRecord(wrong,{}),/coordination reference/);
  const wrongFile=structuredClone(receipt);wrongFile.records[0].drawing[0].coordination[0].sourceId="drawing";
  await assert.rejects(()=>openRecord(wrongFile,{}),/mismatched source/);
  const wrongOccurrence=structuredClone(receipt);wrongOccurrence.records[0].drawing[0].entityId=doc.doors[0].globalId;
  await assert.rejects(()=>openRecord(wrongOccurrence,{}),/GlobalId/);
});
test("invalid occurrences, duplicates and false source fingerprints are refused",async()=>{
  const duplicated=structuredClone(doc);duplicated.doors.push(duplicated.doors[0]);assert.throws(()=>readIfcReceipt(duplicated),/Repeated/);
  assert.throws(()=>makeBimIntake(doc,"not present"),/Choose an IFC occurrence/);
  await assert.rejects(()=>verifyIfcBytes(doc,new Uint8Array([1,2,3])),/differs/);
});
test("read back every occurrence from raw original IFC bytes", {skip:!process.env.QA_BIM_IFC}, async()=>{
  const checked=await verifyIfcBytes(doc,await readFile(process.env.QA_BIM_IFC));
  assert.deepEqual(checked,{sha256:doc.model.sha256,linesScanned:205,matched:205,complete:true});
});

test("raw host graph covers missing, wall, and proxy relations without deriving a fire rating",async()=>{
  const bytes=await readFile(new URL("../site/data/public-bim/host-graph.json",import.meta.url));
  assert.equal(createHash("sha256").update(bytes).digest("hex"),"1dd5a68160949a202022470ac1065dbc10f459c20d776a17e2b9b43fd3f1864c");
  const g=JSON.parse(bytes);assert.equal(g.source.sha256,doc.model.sha256);
  assert.deepEqual(new Set(Object.keys(g.doors)),new Set(doc.doors.map(d=>d.globalId)));
  const paths=Object.values(g.doors).flatMap(d=>d.paths);
  assert.equal(paths.length,34);assert.equal(Object.values(g.doors).filter(d=>!d.paths.length).length,171);
  const wallEdges=paths.filter(p=>g.hosts[p.host].class==="IfcWallStandardCase");
  assert.equal(wallEdges.length,24);assert.equal(new Set(wallEdges.map(p=>p.host)).size,22);
  assert.equal(paths.filter(p=>g.hosts[p.host].class==="IfcBuildingElementProxy").length,10);
  assert.equal(g.wallCount,934);assert.deepEqual(g.wallPropertyCounts,{IsExternal:934,LoadBearing:934});
  const pathFor=step=>Object.values(g.doors).find(d=>d.door===step).paths;
  assert.deepEqual(pathFor(73073),[{fills:73076,opening:72054,voids:72057,host:72010}]);
  assert.equal(g.hosts[72010].wallProperties.find(p=>p.name==="IsExternal").valueType,"IfcBoolean");
  assert.deepEqual(pathFor(63563),[]);assert.equal(pathFor(264611)[0].host,263912);assert.equal(g.hosts[263912].wallProperties,null);
});
