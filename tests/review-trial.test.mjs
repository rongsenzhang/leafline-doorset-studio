import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analysePilot, defaults, modelScenario, pilotColumns, replayQueue, scheduleWorkshop } from "../site/review-trial.mjs";
const read = name => readFileSync(new URL("../site/sample/"+name,import.meta.url),"utf8");
const queue = JSON.parse(read("review-queue.json"));
test("first-pass counts reproduce both frozen reference benchmarks and retain outstanding doors",()=>{
  const point = replayQueue(queue,"enhanced",80);
  assert.deepEqual([point.labels,point.candidates,point.matched,point.falseMarks,point.outstanding],[14,13,11,2,3]);
  const base = replayQueue(queue,"baseline",80);
  assert.deepEqual([base.candidates,base.matched,base.falseMarks,base.outstanding],[180,10,170,4]);
  for(const method of ["baseline","enhanced"]) {
    let prior=Infinity;
    for(let t=80;t<=100;t++){
      const next=replayQueue(queue,method,t);
      assert(next.candidates<=prior);assert.equal(next.matched+next.outstanding,14);prior=next.candidates;
    }
  }
});
test("queue, expected loss and material assumptions have explicit units and validation",()=>{
  const point = replayQueue(queue,"enhanced",80), s=modelScenario(point,defaults);
  assert.equal(s.firstPassMinutes,46);assert.equal(s.queueDays,46*6/480);
  assert.equal(s.expectedReworkGbp,45);assert(Math.abs(s.expectedMaterialM2-0.45)<1e-9);
  assert.throws(()=>modelScenario(point,{...defaults,reviewers:0}));
  assert.throws(()=>modelScenario(point,{...defaults,consequencePct:NaN}));
  assert.equal(modelScenario(point,{...defaults,consequencePct:0}).expectedReworkGbp,0);
});
test("paired comparison joins on project and pack, reports unpaired and missing costs",()=>{
  const p=analysePilot(read("pilot-example.csv"));
  assert.equal(p.packs,3);assert.equal(p.completedReviews,8);
  const [rules,assisted]=p.comparisons;
  assert.equal(rules.pairs,3);assert.equal(rules.medianMinutesSaved,3);assert.equal(rules.errorPairs,2);
  assert.equal(assisted.pairs,2);assert.equal(assisted.unpaired,1);assert.equal(assisted.medianMinutesSaved,2);
  assert.equal(assisted.manualMisses,1);assert.equal(assisted.methodMisses,1);
});
test("malformed, missing and repeated pilot data are distinguished from zero",()=>{
  const h=pilotColumns.join(",")+"\n", row="P,A,R,manual,10,0,2,\n";
  assert.throws(()=>analysePilot(h+row+row),/Duplicate/);
  assert.throws(()=>analysePilot(h+"P,A,R,rules,,0,1,"),/non-negative/);
  assert.equal(analysePilot(h+row).comparisons[0].medianMinutesSaved,null);
  assert.equal(analysePilot(h+row+"P,A,R,rules,12,0,1,").comparisons[0].sharedReviewer,1);
});
test("workshop batches respect both stations, precedence, the target and technical exclusion",()=>{
  const jobs=JSON.parse(read("workshop-batches.json"));
  const inputs={prepStations:1,assemblyStations:1,hoursPerDay:7,targetDays:15};
  const s=scheduleWorkshop(jobs,inputs);
  assert.deepEqual(s.rows.map(r=>r.assembly?.finish??null),[70,115,139,null]);
  assert.equal(s.outsideWindow,2);assert.equal(s.excluded,1);
  assert.equal(scheduleWorkshop(jobs,{...inputs,targetDays:20}).outsideWindow,0);
  assert(scheduleWorkshop(jobs,{...inputs,assemblyStations:2}).finishDay<s.finishDay);
  assert.throws(()=>scheduleWorkshop(jobs,{...inputs,hoursPerDay:0}));
});
