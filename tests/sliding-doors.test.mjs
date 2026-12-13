import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
function load(name) {return JSON.parse(readFileSync(new URL("../site/"+name,import.meta.url)));}
const current=load("data/door-recall-v27.json");
const old=load("data/door-recall-v26.json");
const diagnosis=load("data/door-diagnostics-v26.json");
const calibration=load("data/sliding-geometry-calibration-v27.json");

test("frozen models, split, previous results and published source fingerprints agree",()=>{
  assert.deepEqual(current.stages.v26,old.enhanced);
  assert.deepEqual(current.modelSha256,calibration.modelSha256);
  assert.equal(current.splitSha256,old.split.sha256);
  assert.equal(diagnosis.splitSha256,current.splitSha256);
  assert.equal(diagnosis.frozenModelSha256,current.modelSha256.v26);
  for(const [file,digest] of Object.entries(current.sourceSha256)){
    const bytes=readFileSync(new URL("../research/door_recall_v27/"+file,import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"),digest,file);
  }
});
test("each source door has one cause and the no-box cohort requires new geometry",()=>{
  const b=current.cohorts;
  for(const [key,cohort] of Object.entries(b)){
    assert.equal(cohort.labels,diagnosis.exclusiveOutcomes[key]);
    assert(cohort.matchedBefore<=cohort.afterRescore && cohort.afterRescore<=cohort.matchedFinal && cohort.matchedFinal<=cohort.labels);
  }
  assert.equal(b.below_score.labels+b.suppressed_nms.labels+b.assignment_competition.labels,667);
  assert.equal(b.no_raw.labels,276);assert.equal(b.no_raw.afterRescore,0);
  assert(b.no_raw.matchedFinal<=b.no_raw.coveredByNewGeometry);
  assert(b.no_raw.coveredByNewGeometry<=276);
  for(const [stage,field] of [["v26","matchedBefore"],["rescored","afterRescore"],["v27","matchedFinal"]])
    assert.equal(Object.values(b).reduce((sum,c)=>sum+c[field],0),current.stages[stage].perClass.sliding.tp);
  assert.equal(diagnosis.belowCutoffBestVote.intervals.reduce((n,r)=>n+r.instances,0),b.below_score.labels);
});
test("false boxes, crop alarms and paired counts use distinct denominators",()=>{
  for(const stage of Object.values(current.stages)){
    const m=stage.micro;
    for(const measure of ["tp","fp","fn"]) assert.equal(m[measure],Object.values(stage.perClass).reduce((n,c)=>n+c[measure],0));
    assert.equal(m.tp+m.fn,14607);
    assert.equal(stage.negativeCrops.crops,1034);
    assert(stage.negativeCrops.withFalseAlarm<=stage.negativeCrops.falseAlarmCandidates);
  }
  const {v26,v27}=current.stages;
  assert.equal(current.paired.gained-current.paired.lost,v27.micro.tp-v26.micro.tp);
  assert.equal(current.paired.lost,0);
  assert.equal(current.crops.moreMatches+current.crops.sameMatches+current.crops.fewerMatches,3283);
});
test("the independently authored receipt retains the old door, recovers B and leaves C for review",()=>{
  const r=load("sample/v27/slider-detail.observations.json"),intention=load("sample/v27/slider-detail.intent.json");
  const bytes=readFileSync(new URL("../site/sample/v27/slider-detail.svg",import.meta.url));
  assert.deepEqual(r.source,intention.source);
  assert.equal(r.source.sha256,createHash("sha256").update(bytes).digest("hex"));
  assert.deepEqual(r.detections.map(d=>d.stage),["original","rescored"]);
  const a=intention.openings.find(d=>d.id==="B");
  assert.deepEqual(r.detections[1].box,a.box);
  assert.equal(r.status,"review-required");
});

test("the four-opening replay uses the frozen detector and requires new geometry for D",()=>{
  const prefix="sample/v28/slider-detail";
  const receipt=load(prefix+".observations.json");
  const intent=load(prefix+".intent.json");
  const replay=load(prefix+".replay.json");
  const earlier=load("sample/v27/slider-detail.observations.json");
  for(const [suffix,hash] of [[".svg","drawingSha256"],[".observations.json","receiptSha256"],[".intent.json","intentSha256"]]){
    const bytes=readFileSync(new URL("../site/"+prefix+suffix,import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"),replay[hash]);
  }
  assert.deepEqual(receipt.source,intent.source);
  assert.equal(receipt.source.sha256,replay.drawingSha256);
  assert.deepEqual(replay.modelSha256,current.modelSha256);
  assert.deepEqual(replay.sourceSha256,current.sourceSha256);
  assert.deepEqual(receipt.detections.slice(0,2),earlier.detections);
  assert.deepEqual(receipt.detections.map(row=>row.stage),["original","rescored","geometry"]);
  assert.equal(receipt.detections[2].scoreKind,"geometry-score");
  assert.equal(receipt.detections[2].status,"review-required");
  assert.equal(replay.openings.D.detectionIndex,2);
  assert(replay.openings.D.bestRawV26IoU < .5);
  assert(replay.openings.D.matchedIoU >= .5);
  assert.equal(replay.openings.C.detectionIndex,null);
});

test("swing diagnosis replays versioned outputs with disjoint instance and box counts",()=>{
  const trace=load("data/swing-diagnostics-v28.json");
  assert.equal(trace.testArchiveSha256,current.archiveSha256.test);
  assert.equal(trace.baseModelSha256,current.modelSha256.v26);
  assert.equal(trace.splitSha256,current.splitSha256);
  assert.equal(trace.testCrops,current.split.test);
  const hash=path=>createHash("sha256").update(readFileSync(new URL("../"+path,import.meta.url))).digest("hex");
  assert.equal(trace.holdoutSha256,hash("site/data/door-recall-v27.json"));
  const paths={"diagnose_swing.py":"door_recall_v27","run.py":"door_recall_v26","vector.py":"public_geometry","cad.py":"public_geometry"};
  for(const [file,dir] of Object.entries(paths))assert.equal(trace.codeSha256[file],hash("research/"+dir+"/"+file));
  const sum=obj=>Object.values(obj).reduce((a,b)=>a+b,0);
  for(const [kind,row] of Object.entries(trace.perClass)){
    const m=current.stages.v27.perClass[kind];
    assert.equal(row.coverage.labels,m.tp+m.fn);
    assert.equal(row.coverage.matched,m.tp);
    assert.equal(sum(row.misses),m.fn);
    assert.equal(sum(row.falseBoxes),m.fp);
    assert.equal(sum(row.topCandidateBlockerWithinSuppressed),row.misses.suppressed);
    assert(row.otherTypeRawOnlyWithinNoTypedProposal<=row.misses.noTypedProposal);
    for(const [key,val] of Object.entries(row.misses)){
      const stages=Object.values(row.coverage);
      const position=Object.keys(row.misses).indexOf(key);
      assert.equal(stages[position]-stages[position+1],val);
    }
  }
  for(const group of ["coverage","misses","falseBoxes","topCandidateBlockerWithinSuppressed"]){
    for(const [key,value] of Object.entries(trace.combined[group])){
      assert.equal(trace.perClass.single[group][key]+trace.perClass.double[group][key],value);
    }
  }
  assert.equal(trace.combined.fn,4182);
  assert.equal(trace.combined.fp,2009);
});
