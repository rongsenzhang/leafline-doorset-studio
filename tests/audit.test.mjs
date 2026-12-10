import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {sourceSearch} from "../site/public-citations.mjs";
import {outerSize} from "../site/field-records.mjs";
const read=f=>JSON.parse(readFileSync(new URL("../site/data/"+f,import.meta.url)));
test("audit covers the five layers with named extensions and historical sources",()=>{
 const rows=read("architecture-audit.json");
 assert.equal(new Set(rows.map(r=>r.id)).size,17);
 assert.deepEqual([...new Set(rows.map(r=>r.layer))],[1,2,3,4,5]);
 assert(rows.every(r=>r.remaining&&r.v24Source&&r.v24&&r.v25));
});
test("source lookup returns matches with independent locators and no guessed result",()=>{
 for(const [q,id] of [["CF850","ZOO-LOCK"],["shadow gap","BLUE-SCOPE"],["England 2029","ADB-2029"],["applicant signature","BLUE-SIGN"]])
   assert.equal(sourceSearch(q)[0].id,id);
 assert.deepEqual(sourceSearch("unknownXYZ"),[]);
});
test("outer envelope allows a confirmed structural basis and leaves blanks and leaf dimensions unresolved",()=>{
 const {fitting:r}=read("public-records/observations.json");
 assert.deepEqual(outerSize(r,"structural",1000,2100),{width:986,height:2093});
 assert.equal(outerSize(r,"structural","",2100),null);
 assert.equal(outerSize(r,"leaf",1000,2100),null);
});
test("independent public denominators and raw-pixel ablation remain comparable",()=>{
 const r=read("public-records/observations.json"),g=read("public-geometry/cad.json"),cnn=read("public-geometry/raster.json");
 assert.equal(r.operations.doorEvents,84);assert.equal(r.operations.distinctDoors,66);
 assert.equal(r.operations.batches.reduce((n,t)=>n+t.late,0),9);assert.equal(r.operations.doorsWithLateLabel,7);
 assert(r.operations.batches.every(t=>t.programmeUIDs.length===1));
 assert.equal(g.fitted.micro.tp+g.fitted.micro.fn,cnn.micro.tp+cnn.micro.fn);
 assert.equal(cnn.split.test,3283);assert.equal(cnn.negativeCrops,1034);
});
