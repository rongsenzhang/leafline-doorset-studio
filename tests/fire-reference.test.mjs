import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
import {referenceReview,replayReference} from "../site/fire-reference.mjs";
const data=JSON.parse(await readFile(new URL("../site/data/fire-reference-v26/source.json",import.meta.url),"utf8"));
test("two real plan Fd labels occupy separate gaps between three vertically aligned source wall segments",()=>{
  const {wallSegmentBoxesPt:w,openings,legendFdBoxPt:k,planCropPt:c}=data.figure;
  assert.deepEqual(openings.map(o=>o.id),["upper","lower"]);
  for(const [i,o] of openings.entries()){
    const [x0,y0,x1,y1]=o.boxPt, x=(x0+x1)/2;
    assert.equal(o.projectDoorMark,null);
    assert.equal(data.figure.wallLegendText,"Compartment wall");
    assert.deepEqual(o.gapPt,[w[i][3],w[i+1][1]]);
    assert.ok(w[i][0]<x && x<w[i][2] && y0>o.gapPt[0] && y1<o.gapPt[1]);
    assert.ok(c[0]<x && x<c[2]);
  }
  assert.ok(k[0]>c[2]);assert.equal(data.figure.pdfPage,42);
});
test("wall/legend cannot acquire door requirements and comparison keeps project ratings empty",()=>{
  for(const feat of ["upper","lower","wall","legend"]){
    for(const ctx of ["unknown","buildings","occupancies","other"]){
      const r=referenceReview(data,feat,ctx);
      assert.equal(r.projectOpening,null);assert.equal(r.projectDoorResistanceMinutes,null);
      assert.equal(r.projectWallResistanceMinutes,null);assert.equal(r.pricingAuthority,false);assert.equal(r.productionAuthority,false);
      assert.equal(r.hypotheticalTableMinimumMinutes,["upper","lower"].includes(feat)&&ctx==="buildings"?60:null);
      if(["wall","legend"].includes(feat))assert.equal(r.assumedContext,null);
      assert.ok(r.references.every(ref=>!ref.href.includes("#page=183")));
    }
  }
  const initial=referenceReview(data,"upper");
  assert.equal(initial.figureNote.requiredIllustratedOpenings,2);
  assert.match(initial.figureNote.meaning,/both illustrated doorsets/);
  assert.ok(initial.references.every(r=>r.linkBasis==="direct figure evidence"));
  const assumed=referenceReview(data,"lower","buildings");
  assert.ok(assumed.references.some(r=>r.linkBasis==="conditional reviewer cross-reference" && r.minimumIntegrityMinutes===60));
  assert.equal(data.references.table.currentThrough,"2029-09-01");
  assert.equal(data.references.later.effectiveFrom,"2029-09-02");
  assert.throws(()=>referenceReview(data,"D02","unknown"));
});
test("different bytes are rejected before PDF.js parses any content",async()=>{
  await assert.rejects(replayReference({size:0},data),/size differs/);
  await assert.rejects(replayReference({size:data.source.bytes,arrayBuffer:async()=>new Uint8Array(data.source.bytes).buffer},data),/different fingerprint/);
});
