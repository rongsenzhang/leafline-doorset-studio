import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {checkRasterHeader, detectSwings, matchSampleReferences} from "../site/vision.mjs";
import {loadPixels} from "./pixels.mjs";

const path = fileURLToPath(new URL("../site/sample/plan.png", import.meta.url));
const {grey, width, height} = loadPixels(path);
const marks = detectSwings(grey, width, height);
const linked = matchSampleReferences(marks, width, height);
console.log(linked);
assert.deepEqual(linked.map(mark => mark.id).sort(), ["D01", "D02", "D03", "D04"]);
assert(marks.every(mark => mark.id === null));
assert.equal(detectSwings(new Uint8Array(10000).fill(255), 100, 100).length, 0);

const png = readFileSync(path);
checkRasterHeader(png);
const oversized = Buffer.from(png.subarray(0, 24));
oversized.writeUInt32BE(50000, 16);
assert.throws(() => checkRasterHeader(oversized), /megapixels/);
const jpegHeader = Buffer.from([255,216,255,192,0,11,8,0,64,0,80,1,1,17,0]);
checkRasterHeader(jpegHeader);
assert.throws(() => checkRasterHeader(jpegHeader.subarray(0, 10)), /PNG or JPEG/);
assert.throws(() => checkRasterHeader(Buffer.from("<svg/>")), /PNG or JPEG/);
