import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const fixture = new URL("../site/data/fire-links-v26/", import.meta.url);
const source = new URL("../research/fire_links_v26/", import.meta.url);
const json = async (url, file) => JSON.parse(await readFile(new URL(file, url), "utf8"));
const [review, manifest, manual] = await Promise.all([
  json(fixture, "review.json"), json(source, "sources.json"), json(source, "manual-review.json"),
]);

test("review retains source identity, authorship and unresolved decisions for all three readings", () => {
  assert.deepEqual(review.cases, manual);
  assert.equal(review.manualCases, 3);
  assert.equal(review.commit, manifest.commit);
  assert.match(review.attribution, /entire team/);
  assert.match(review.licence, /by-sa\/4\.0/);
  assert.equal(review.sources.length, 7);
  for (const {id, sha256, url} of review.sources) {
    assert.equal(manifest.sources[id].sha256, sha256);
    assert.match(sha256, /^[0-9a-f]{64}$/);
    assert.equal(decodeURIComponent(url), manifest.repository + "/blob/" + manifest.commit + "/" + manifest.sources[id].path);
  }
  for (const entry of review.cases) {
    assert.equal(entry.productionReleased, false);
    assert.ok(entry.openQuestions.length);
    assert.ok(entry.sourceIds.every(id => Object.hasOwn(manifest.sources, id)));
  }
});

test("opening evidence distinguishes a boundary, a same-area blank cell and a scheduled repeat", () => {
  const [positive, negative, overlap] = review.cases;
  const areaIds = (entry) => entry.rooms.map(room => review.areas[room][0]);
  assert.deepEqual(areaIds(positive), ["A-2(1)", "R-2(1)"]);
  assert.equal(positive.wallTag, "W6P1D");
  assert.equal(positive.scheduleFireCell, "1HR");
  assert.equal(positive.doorMaterialCell, "WD");
  assert.equal(review.specification.pdfPage, 157);
  assert.deepEqual(areaIds(negative), ["A-2(1)", "A-2(1)"]);
  assert.equal(negative.scheduleFireCell, null);
  assert.equal(overlap.rooms, null);
  assert.equal(overlap.scheduleFireCell, "1HR");
  assert.deepEqual(review.overlap101B, {"A411-A":1,"A411-C":1,"A700":1});
});

test("held-out hinge, source vectors and broken rated line have separately measured bounds", () => {
  assert.deepEqual(review.controls, ["113.A","115.A"]);
  assert.equal(review.scale, .25);
  assert.equal(review.heldOutPointErrorPt, 1.282);
  assert.deepEqual(review.swingVectorSegments, {"A020":8,"A411-C":17});
  assert.deepEqual(review.redColumnCoverage, {leftJamb:.675, opening:0, rightJamb:.979});
});

test("public evidence contains four local opening crops and one legend with download attribution", async () => {
  const contents = await readdir(fixture);
  assert.deepEqual(contents.sort(), ["101a-detail.png", "101a-life.png", "113a-detail.png", "113a-life.png", "one-hour-legend.png", "review.json"]);
  for (const file of contents.filter(file => file.endsWith(".png"))) {
    const b = await readFile(new URL(file, fixture));
    assert.ok(b.readUInt32BE(16) <= 500 && b.readUInt32BE(20) <= 400);
  }
});
