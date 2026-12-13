import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compareBatchPlans, scheduleWorkshop } from "../site/review-trial.mjs";
import { combinedSource, openRecord, trace, restore } from "../site/handover-domain.mjs";
import { combinedDefaults, combinedExamples } from "../site/assembly-combined.mjs";

const read = name => JSON.parse(readFileSync(new URL("../site/"+name,import.meta.url),"utf8"));
const jobs=read("sample/workshop-batches.json");
const inputs={prepStations:1,assemblyStations:1,hoursPerDay:7,targetDays:15};
test("all eligible parent orders, complete lot counts, and a preserved technical hold",()=>{
  const {first,bestWhole,bestSplit,held,orders}=compareBatchPlans(jobs,inputs,5,0);
  assert.equal(orders,6);
  assert.deepEqual(held,["West Wing D02"]);
  assert.deepEqual([first,bestWhole,bestSplit].map(plan=>[plan.late,plan.finishDay.toFixed(2)]),
    [[2,"19.86"],[1,"18.14"],[1,"16.29"]]);
  for (const plan of [first,bestWhole,bestSplit]) {
    assert(!plan.lots.some(p=>held.includes(p.id)));
    for(const job of jobs.filter(j=>j.eligible)){
      const lots=plan.lots.filter(p=>p.id===job.id);
      assert.equal(lots.reduce((n,p)=>n+p.quantity,0),job.quantity);
      assert(lots.every(l=>l.assembly.start>=l.prep.finish));
    }
  }
  assert(bestSplit.lots.every(p=>p.quantity<=5));
  assert.throws(()=>compareBatchPlans(jobs,inputs,0,0),/lot size/);
  assert.throws(()=>compareBatchPlans(jobs,inputs,5,-1),/setup/);
});
test("a complete batch at the deadline is on time, and setup can make splitting slower",()=>{
  const options={...inputs,targetDays:40};
  const {bestSplit,first}=compareBatchPlans(jobs,options,1,200);
  assert(Math.abs(bestSplit.finishDay-40)<1e-9);
  assert.equal(bestSplit.late,0);
  assert.equal(scheduleWorkshop(bestSplit.lots.map(l=>({...jobs.find(j=>j.id===l.id),quantity:l.quantity})),options,200/60).outsideWindow,0);
  assert(compareBatchPlans(jobs,options,1,200.01).bestSplit.late>0);
  assert(bestSplit.finishDay>first.finishDay);
});
test("combined review always rechecks the opening and evidence before replay",async()=>{
  for(const inputs of [combinedDefaults,combinedExamples.revised]){
    const {source}=await combinedSource(inputs);
    const record=await openRecord(source,{});
    const line=record.view.lines[0];
    assert.equal(line.budgetStatus,"Unpriced assembly review");
    assert(line.findings.some(s=>s.includes("Human assessment")));
    const saved=trace(record);
    assert.equal((await restore(saved,{})).id,record.id);
    for (const field of ["ruleVersion","evidenceDigest"]) {
      await assert.rejects(openRecord({...source,[field]:"other"},{}),/evidence or rule version/);
    }
    await assert.rejects(openRecord({...source,productionReleased:true},{}),/evidence or rule version/);
    await assert.rejects(openRecord({...source,inputs:{}},{}),/Incomplete/);
    saved.records[0].unresolved=[];
    await assert.rejects(restore(saved,{}),/Traceability fields/);
  }
});
test("v2.8 accounts for the same 17 items and links each one to a real page",()=>{
  const audit=read("data/architecture-review-v28.json");
  const original=read("data/architecture-audit.json");
  assert.deepEqual(Object.keys(audit),original.map(r=>r.id));
  assert.deepEqual(["usable","sample","missing"].map(s=>Object.values(audit).filter(r=>r.status===s).length),[5,9,3]);
  for(const entry of Object.values(audit)) {
    assert(entry.current && entry.open);
    const [path,fragment]=entry.link.split("#");
    const html=readFileSync(new URL("../site/"+path,import.meta.url),"utf8");
    if (fragment && !fragment.startsWith("worked-") && fragment!=="mixed-marks")
      assert(html.includes('id="'+fragment+'"') || html.includes('href="#'+fragment+'"'),entry.link);
  }
});
