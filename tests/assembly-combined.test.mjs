import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { assemblyRules as rules, combinedDefaults, combinedExamples, evaluateCombined } from "../site/assembly-combined.mjs";

const submitted = combinedExamples.enquiry;
const revised = combinedExamples.revised;
const assess = overrides => evaluateCombined({ ...revised, ...overrides });
const finding = (id, overrides) => assess(overrides).checks.find(check => check.id === id);

test("combined review loads dated rule sources, accepts project marks and never gives release", () => {
  const register = JSON.parse(readFileSync(new URL("../site/data/assembly-register.json", import.meta.url)));
  assert.equal(rules.certificate.issue, register.issue);
  assert.equal(rules.certificate.printedEnd, register.printedValidTo);
  assert.equal(rules.certificate.revised, register.revised);
  assert.equal(rules.sources.ISSUE.href, register.source);
  assert.equal(rules.profiles["A.01"].report.split(" ")[0], register.rows[2].reports[0]);
  assert.equal(evaluateCombined().status, "hold");
  assert.equal(assess().status, "review");
  for (const opening of ["G01", "01.12", "113.A", "L1-04", "01/04"]) {
    const report = assess({ opening, productionReleased: true, status: "approved" });
    assert.equal(report.opening, opening);
    assert.equal(report.productionReleased, false);
    assert.deepEqual(Object.keys(report.inputs), Object.keys(combinedDefaults));
    for (const check of report.checks) {
      assert.ok(check.owner && check.summary && check.title && check.sourceIds.length);
      for (const id of check.sourceIds) {
        const source = report.sources[id];
        assert.ok(source.href && source.issuer && source.title && source.locator && source.date);
      }
    }
  }
  for (const opening of ["", "=B5", "1+2", " <tag>", "D".repeat(33)]) {
    assert.equal(assess({ opening }).opening, "");
    assert.equal(finding("mark", { opening }).state, "missing");
  }
  assert.equal(evaluateCombined({}).status, "clarify");
  assert.equal(evaluateCombined({ opening: "B" }).inputs.fireRef, "");
});

test("ZDC0024A fitting table controls independent mass, opening-force width and maximum width bounds", () => {
  for (const [mount, minWidth, maxWidth, maxMass] of [["fig1",857,1100,80],["fig6",689,950,60],["fig61",917,1100,80]]) {
    const limit = (w, m) => finding("closer", {mount,widthMm:String(w),massKg:String(m)}).state;
    assert.equal(limit(minWidth, maxMass), "within");
    assert.equal(limit(maxWidth, maxMass), "within");
    assert.equal(limit(maxWidth + 0.1, maxMass), "outside");
    assert.equal(limit(minWidth - 0.1, maxMass), "outside");
    assert.equal(limit(minWidth, maxMass + 0.1), "outside");
    assert.equal(limit("", maxMass), "missing");
  }
  assert.equal(finding("closer", { closer: "ZDC0024" }).state, "missing");
  assert.equal(finding("closer", { closer: "ZDC0024", massKg:"81" }).state, "outside");
  assert.equal(finding("closer", { mount: "unknown" }).state, "missing");
  assert.equal(finding("closer", { mount: "__proto__" }).state, "missing");
  assert.match(finding("closer", submitted).summary, /950 mm and 72 kg exceeds 60 kg/);
});

test("A.01 uses joint width and height, declared plot bounds and an independent assessment expiry", () => {
  const size = (w, h) => finding("size", {widthMm:String(w),heightMm:String(h)}).state;
  assert.equal(size(1283,2761),"review");
  assert.equal(size(1398,2535),"review");
  assert.equal(size(1340.5,2648),"review");
  assert.equal(size(1340.5,2648.001),"outside");
  assert.equal(size(1398,2761),"outside");
  assert.equal(size(1398.001,2100),"outside");
  assert.equal(size(900,2761.1),"outside");
  assert.equal(size(700,2100),"missing");
  assert.equal(size(900,0),"missing");
  assert.equal(finding("size",{profile:"other"}).state,"missing");
  assert.equal(finding("size",{reviewDate:"2030-03-07"}).state,"missing");
});

test("notice, dated progress and evidence dates set distinct questions on both transition boundaries", () => {
  const base = { noticeDate: "2029-09-01", reviewDate: "2030-03-03" };
  const route = overrides => finding("route", { ...base, ...overrides }).route;
  assert.equal(route({}), "unresolved");
  assert.equal(route({ progressDate: "2030-03-01" }), "transition");
  assert.equal(route({ progressDate: "2030-03-02" }), "amended");
  assert.equal(route({ progressDate: "2030-04-01" }), "unresolved");
  assert.equal(route({ progressDate: "2030-02-29" }), "unresolved");
  assert.equal(route({ noticeDate: "2029-09-02" }), "amended");
  assert.equal(route({ noticeDate: "2030-03-04" }), "unresolved");
  assert.equal(route({ jurisdiction: "scotland" }), "unresolved");
  assert.equal(route({ reviewDate: "2029-09-01" }), "earlier");
  assert.equal(finding("certificate", { ...submitted, reviewDate:"2029-04-16" }).state,"review");
  assert.equal(finding("certificate", { ...submitted, reviewDate:"2029-04-17" }).state,"missing");
  assert.equal(finding("class", { fireClass:"FD60S" }).state,"outside");
  assert.equal(finding("class", combinedExamples.earlier).state,"review");
});

test("European record needs sufficient declared integrity, fire test, classification and smoke references", () => {
  assert.equal(finding("class", {fireClass:"E30 Sa"}).state,"outside");
  assert.equal(finding("class", {fireClass:"E60"}).state,"missing");
  assert.equal(finding("class", {fireClass:"EI2 60 Sa"}).state,"review");
  assert.equal(finding("class", {fireClass:"FD90"}).state,"missing");
  for (const key of ["classificationRef","fireRef","smokeRef"]) {
    assert.equal(finding("class",{[key]:""}).state,"missing");
    assert.equal(finding("class",{[key]:"TBC"}).state,"missing");
    assert.equal(assess({[key]:""}).status,"clarify");
  }
});

test("Rw target is separate from the test descriptor, build match and actual proposed configuration", () => {
  assert.equal(finding("sound",{testedDb:"34.9"}).state,"outside");
  assert.equal(finding("sound",{testedDb:"35"}).state,"review");
  assert.equal(finding("sound",{descriptor:"room"}).state,"outside");
  assert.equal(finding("sound",{acousticRef:""}).state,"missing");
  assert.equal(finding("sound",{acousticRef:"N/A"}).state,"missing");
  assert.match(finding("pair",submitted).summary,/threshold seal/);
  assert.equal(finding("pair",{acousticBuild:"unknown"}).state,"missing");
  assert.equal(finding("pair",{heightMm:"2101"}).state,"outside");
  assert.equal(finding("pair",{widthMm:"1000.0"}).state,"review");
  assert.equal(finding("pair",{mount:"fig61"}).state,"outside");
});
