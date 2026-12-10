import test from "node:test";
import assert from "node:assert/strict";
import { assemblyDefaults, assemblySources, evaluateAssembly, readAssemblyOverrides, readAssemblyInputs } from "../site/assembly.mjs";

const find = (result, suffix) => result.checks.find(c => c.id === result.opening + "-" + suffix);
const ready08 = { core: "halspan", lock: "project-evidence", lockRef: "DEMO-L-9", projectReference: "DEMO-A-8" };
const ready11 = { depthMm: "80", shadowGap: "no", signedCopy: "controlled", copyRef: "DEMO-SIGNED", projectReference: "DEMO-A11" };

test("authored cases have traceable source locators, outstanding reviewers and no production release", () => {
  for (const [opening, status] of [["D03", "clarify"], ["D08", "hold"], ["D11", "hold"]]) {
    const result = evaluateAssembly(opening);
    assert.equal(result.opening, opening);
    assert.equal(result.status, status);
    assert.equal(result.productionReleased, false);
    for (const item of result.checks) {
      assert.ok(item.owner && item.id && item.summary);
      for (const id of item.sourceIds) {
        assert.ok(assemblySources[id]?.href && assemblySources[id].issuer && assemblySources[id].locator && assemblySources[id].date);
        assert.ok(result.sourceIds.includes(id));
      }
    }
  }
  assert.throws(() => evaluateAssembly("D09"), /Unknown assembly opening/);
});

test("catalogue numbers, acoustic descriptors and requested scope are independent checks", () => {
  const comparable = { targetDb: "40", descriptor: "Rw", scope: "doorset", projectReference: "AR-04" };
  assert.equal(evaluateAssembly("D03", comparable).status, "review");
  for (const descriptor of ["unknown", "", "unrecognised"]) assert.equal(evaluateAssembly("D03",{...comparable, descriptor}).status,"clarify");
  for (const [descriptor,scope] of [["DnT,w","room"], ["Rw","leaf"],["other","doorset"]]) {
    assert.equal(find(evaluateAssembly("D03",{...comparable,descriptor,scope}),"scope").state,"outside");
  }
  const absent = evaluateAssembly("D03",{...comparable,targetDb:"39"});
  assert.equal(find(absent,"target").state,"missing");
  assert.equal(evaluateAssembly("D03",{...comparable,targetDb:0}).status,"clarify");
  assert.equal(evaluateAssembly("D03",{...comparable,projectReference:""}).status,"clarify");
});

test("FD90 alternatives cannot be inferred from a family listing or a component test", () => {
  assert.equal(evaluateAssembly("D08",ready08).status,"review");
  const moralt = evaluateAssembly("D08",{...ready08,core:"moralt"});
  assert.equal(moralt.status,"clarify");
  assert.ok(find(moralt,"core").sourceIds.includes("IFCC-REGISTER"));
  assert.equal(find(evaluateAssembly("D08",{...ready08,core:"strebord"}),"core").state,"outside");
  assert.equal(find(evaluateAssembly("D08",{...ready08,lock:"zdl"}),"lock").state,"outside");
  assert.equal(find(evaluateAssembly("D08",{...ready08,lockRef:""}),"lock").state,"missing");
  assert.equal(evaluateAssembly("D08",{rating:"FD60",core:"strebord",lock:"zdl",projectReference:"AR60"}).status,"review");
});

test("IFCC issue 15 dates are inclusive and distinct from the issuer lookup snapshot", () => {
  for (const reviewDate of ["2026-07-22","2029-04-16"]) {
    assert.equal(find(evaluateAssembly("D08",{...ready08,reviewDate}),"certificate").state,"review");
  }
  for (const reviewDate of ["2026-07-21","2029-04-17","2026-02-31",""]) {
    assert.equal(find(evaluateAssembly("D08",{...ready08,reviewDate}),"certificate").state,"missing");
  }
});

test("Blue 60 applies only to the cited FD30/FD60 junction and signed controlled copy", () => {
  assert.equal(evaluateAssembly("D11",ready11).status,"review");
  for (const [rating,depthMm] of [["FD30","80"],["FD60","100"]]) {
    for (const gapMm of ["5","30"]) {
      assert.equal(evaluateAssembly("D11",{...ready11,rating,depthMm,gapMm}).status,"review");
    }
    assert.equal(find(evaluateAssembly("D11",{...ready11,rating,depthMm:Number(depthMm)-0.1}),"depth").state,"outside");
  }
  for (const gapMm of ["4.9","30.1"]) assert.equal(find(evaluateAssembly("D11",{...ready11,gapMm}),"gap").state,"outside");
  assert.equal(find(evaluateAssembly("D11",{...ready11,rating:"FD90"}),"system").state,"outside");
  assert.equal(find(evaluateAssembly("D11",{...ready11,shadowGap:"yes"}),"detail").state,"outside");
  assert.equal(find(evaluateAssembly("D11",{...ready11,shadowGap:"unknown"}),"detail").state,"missing");
  for (const copy of [{signedCopy:"public"}, {copyRef:""}]) assert.equal(find(evaluateAssembly("D11",{...ready11,...copy}),"copy").state,"missing");
  assert.equal(find(evaluateAssembly("D11",{...ready11,projectReference:""}),"assembly").state,"missing");
  for (const reviewDate of ["2027-05-01","2027-05-31","2027-06-01"]) {
    assert.equal(find(evaluateAssembly("D11",{...ready11,reviewDate}),"date").state,"missing");
  }
});

test("the English transition depends on jurisdiction, date of notice and timing of sufficient progress", () => {
  const route = (overrides) => find(evaluateAssembly("D08",{...ready08,...overrides}),"route");
  assert.equal(route({jurisdiction:"scotland"}).state,"missing");
  assert.equal(route({noticeDate:""}).state,"missing");
  assert.match(route({noticeDate:"2029-09-02"}).summary,/independent evidence/);
  const earlier = {reviewDate:"2030-01-05",noticeDate:"2029-09-01"};
  assert.equal(route(earlier).state,"missing");
  assert.match(route({...earlier,progress:"evidenced"}).summary,/must verify/);
  assert.match(route({...earlier,progress:"late"}).summary,/outside the transitional period/);
});

test("stored edits accept only valid input fields and never carry an approval into the next case", () => {
  const storage = {getItem:(name)=> name.endsWith("D03") ? '{"targetDb":"40","descriptor":"Rw","scope":"doorset","projectReference":"test-4","productionReleased":true,"status":"approved"}' : "{"};
  assert.deepEqual(Object.keys(readAssemblyOverrides("D03",storage)).sort(),["descriptor","projectReference","scope","targetDb"].sort());
  assert.equal(evaluateAssembly("D03",readAssemblyInputs("D03",storage)).productionReleased,false);
  assert.deepEqual(readAssemblyInputs("D08",storage),assemblyDefaults("D08"));
  assert.deepEqual(readAssemblyOverrides("D11",{getItem:()=>{throw Error("disabled");}}),{});
  assert.equal(evaluateAssembly("D03",{targetDb:"<script>",projectReference:"=1+1"}).inputs.projectReference,"");
});
