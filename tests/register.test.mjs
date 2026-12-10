import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { assemblySources } from "../site/assembly.mjs";

const siteFile = name => readFileSync(new URL("../site/" + name, import.meta.url), "utf8");
const register = JSON.parse(siteFile("data/assembly-register.json"));
const html = siteFile("register.html");
const triplets = register.rows.map(({product, ratings, reports}) => [product, ratings, reports]);

test("issue 15 page 2 preserves every printed product, rating and report in order", () => {
  assert.deepEqual(register.rows.map(row => row.pageRow), Array.from({ length: 23 }, (_,i) => i + 1));
  assert.equal(register.issue, 15);
  assert.equal(register.page, 2);
  assert.equal(register.sourcePdfSha256, "ad0cb177c8961373ca86400f9da553a64e49a2e1c45f9c08bfaaa91ee2eef71f");
  // Reference digest of the tuples extracted from the original PDF's page 2.
  assert.equal(createHash("sha256").update(JSON.stringify(triplets)).digest("hex"),
    "e8b57ef8a11717c9e8b50967acf3dfc658e5300653f3888535216e4538ada237");
  const reports = register.rows.flatMap(row => row.reports);
  assert.equal(reports.length, 25);
  assert.equal(new Set(reports).size, reports.length);
  assert.equal(new Set(triplets.map(row => JSON.stringify(row))).size, 23);
});

test("separate reports, dual ratings, repeated Strebord rows and the smoke row retain their meanings", () => {
  const { rows } = register;
  assert.deepEqual(rows.filter(row => row.reports.length === 2).map(row => row.pageRow), [1,6]);
  assert.deepEqual(rows.filter(row => row.ratings.length === 2).map(row => row.pageRow), [16,22]);
  assert.deepEqual(rows.filter(row => row.product === "Strebord" && row.ratings.includes("FD30")).flatMap(row => row.reports),
    ["IFCA/08037", "WF380559"]);
  assert.deepEqual(rows.filter(row => row.ratings.includes("FD90")).map(row => row.product), ["Halspan", "Halspan Prima Plus"]);
  assert.deepEqual(rows.filter(row => row.ratings.includes("Smoke")).map(row => row.reports), [["Warres 58129"]]);
});

test("static HTML exposes the full machine-readable transcription without JavaScript", () => {
  const printed = Array.from(html.matchAll(/<tr data-row="([0-9]+)"><th scope="row">([^<]+)<\/th><td>([^<]+)<\/td><td>([^<]+)<\/td><\/tr>/g),
    ([,pageRow,product,ratings,reports]) => ({pageRow:Number(pageRow),product,ratings:ratings.split(", "),reports:reports.split(", ")}));
  assert.deepEqual(printed, register.rows);
  assert.match(html, /<caption>Page 2 assessment references in printed order<\/caption>/);
  assert.match(html, /href="data\/assembly-register.json" download/);
  assert.doesNotMatch(html, /<script(?:\s|>)/i);
});

test("register sources and both entry points track the assembly workbench documents", () => {
  assert.equal(register.source, assemblySources[register.sourceId].href);
  assert.equal(register.directory, assemblySources[register.issuerDirectoryId].href);
  const anchors = Array.from(html.matchAll(/data-source="([^"]+)" href="([^"]+)"/g), ([,id,href]) => [id,href]);
  const expectedSources = Object.entries(assemblySources).filter(([id]) => !id.startsWith("CASE-")).map(([id,source]) => [id,source.href]);
  assert.deepEqual(Object.fromEntries(anchors), Object.fromEntries(expectedSources));
  assert.equal(anchors.length, expectedSources.length);
  for (const name of ["assembly.html", "evidence.html"]) assert.match(siteFile(name), /href="register.html"/);
});
