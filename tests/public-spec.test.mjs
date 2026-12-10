import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import {fieldsFor,compareProject,verifyOriginal} from "../site/public-spec.mjs";
import {loadQuoteCase} from "../site/quote-case.mjs";
const data = JSON.parse(await readFile(new URL("../site/data/public-spec/observations.json",import.meta.url),"utf8"));
const model = await loadQuoteCase({readText:path => readFile(new URL("../site/"+path,import.meta.url),"utf8")});

test("selected fields keep original PDF cells, datatype, footnotes and conditions", () => {
  const medical = fieldsFor(data,"D01"), teaching = fieldsFor(data,"D02");
  assert.deepEqual(teaching.map(f=>f.value),[825,5,3,"Yes","a"]);
  assert.deepEqual(medical.map(f=>f.value),[825,5,3,"No","a"]);
  for (const row of data.rows) {
    assert.equal(row.typeFootnote,5);
    for (const f of fieldsFor(data,row.typeCode)) {
      assert.equal(f.source.normalizedCellSHA256,createHash("sha256").update(String(f.value)).digest("hex"));
      assert.equal(f.source.page,128);
    }
  }
  assert.match(medical[3].footnote.meaning,/Approved Documents B and M/);
  assert.equal(medical[3].footnote.page,134);
  assert.match(data.rows[1].closerNote,/unless required by the fire strategy/);
  assert.throws(()=>fieldsFor(data,"D03"));
});

test("even identical opening and type codes cannot assign DfE criteria to a West Wing opening", () => {
  const x=compareProject(data.rows[1],model,"D02");
  assert.equal(x.matchingCharacters,true);
  assert.equal(x.approvedTypeMapping,null);
  assert.deepEqual(x.assignedProjectFields,[]);
  assert.match(new URL(x.projectSource).pathname, /sample\/schedule\.csv$/);
  assert.equal(new URL(x.projectSource).hash,"#L3");
  assert.equal(compareProject(data.rows[0],model,"D02").matchingCharacters,false);
  assert.equal(x.productionAuthority,false);
});

test("a PDF with the wrong size or a same-sized incorrect fingerprint is rejected before parsing", async () => {
  await assert.rejects(verifyOriginal({size:0},data),/size differs/);
  await assert.rejects(verifyOriginal({size:data.bytes,arrayBuffer:async()=>new Uint8Array(data.bytes).buffer},data),/fingerprint differs/);
});
