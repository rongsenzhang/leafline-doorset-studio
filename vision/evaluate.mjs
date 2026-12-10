import assert from "node:assert/strict";
import {readFileSync, writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {detectSwings} from "../site/vision.mjs";
import {loadPixels} from "./pixels.mjs";

const dir = new URL("./fixtures/", import.meta.url);
const {heldOut} = JSON.parse(readFileSync(new URL("annotations.json", dir), "utf8"));
const methods = {
  baseline: "Straight leaf, short orthogonal wall and clear interior",
  enhanced: "Straight leaf, quarter-circle samples and clear interior"
};
const result = {
  dataset: "Five original synthetic line-drawing fixtures fixed before evaluation",
  nCases: heldOut.length,
  nDoors: heldOut.reduce((n, f) => n + f.truth.length, 0),
  matching: "One-to-one centre match within 12 px, highest-scoring predictions first",
  thresholdPx: 12,
  methods,
  cases: []
};
const totals = {baseline: {tp: 0, fp: 0, fn: 0}, enhanced: {tp: 0, fp: 0, fn: 0}};
const queue = {dataset: result.dataset, matching: result.matching, methods, cases: []};

function count(detections, truth, bins) {
  const remaining = new Set(truth);
  let tp = 0;
  for (const found of [...detections].sort((a, b) => b.score - a.score)) {
    const distance = door => Math.hypot(found.x - door.x, found.y - door.y);
    const nearest = [...remaining].sort((a, b) => distance(a) - distance(b))[0];
    const matched = nearest && distance(nearest) <= result.thresholdPx;
    const key = found.score.toFixed(6);
    const bin = bins[key] ??= {score: Number(key), matched: 0, unmatched: 0};
    if (matched) {
      bin.matched++;
      remaining.delete(nearest);
      tp++;
    } else bin.unmatched++;
  }
  return {tp, fp: detections.length - tp, fn: truth.length - tp};
}

for (const fixture of heldOut) {
  const {grey, width, height} = loadPixels(fileURLToPath(new URL(fixture.image, dir)));
  const entry = {image: fixture.image, nDoors: fixture.truth.length};
  const row = {...entry};
  for (const method of Object.keys(methods)) {
    const detections = detectSwings(grey, width, height, method);
    const bins = {};
    entry[method] = count(detections, fixture.truth, bins);
    row[method] = Object.values(bins).sort((a,b) => b.score - a.score);
    for (const key of ["tp", "fp", "fn"]) totals[method][key] += entry[method][key];
  }
  result.cases.push(entry);
  queue.cases.push(row);
}
const rounded = n => Number(n.toFixed(4));
for (const [method, counts] of Object.entries(totals)) {
  const {tp, fp, fn} = counts;
  const precision = tp / (tp + fp || 1);
  const recall = tp / (tp + fn || 1);
  result[method] = {...counts, precision: rounded(precision), recall: rounded(recall),
    f1: rounded(2 * precision * recall / (precision + recall || 1))};
}

for (const [name, data] of [["vision-evaluation", result], ["review-queue", queue]]) {
  const file = new URL("../site/sample/" + name + ".json", import.meta.url);
  if (process.argv.includes("--write")) writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  else assert.deepEqual(data, JSON.parse(readFileSync(file, "utf8")), name + " has drifted");
}
console.log(JSON.stringify(result, null, 2));
