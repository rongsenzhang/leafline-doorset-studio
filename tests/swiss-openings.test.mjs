import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { decodeFloor, shardName } from "../site/swiss-openings.mjs";

const data = new URL("../site/data/",import.meta.url);
const catalogue = JSON.parse(await readFile(new URL("swiss-catalogue.json",data)));
const floors = catalogue.floors.map(row=>Object.fromEntries(catalogue.columns.map((name,i)=>[name,row[i]])));
const parts = new Map();
async function part(floor) {
  const name = shardName(floor.floorId);
  if (!parts.has(name)) {
    const bytes = await readFile(new URL("swiss-openings/"+name,data));
    parts.set(name,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  }
  return parts.get(name);
}

test("all published polygons reconcile to their floor and original source line",async()=>{
  const seen = new Uint8Array(catalogue.totals.geometryRows + 2);
  let ordinary = 0, entrances = 0, emptyFloors = 0;
  for (const floor of floors) {
    const doors = decodeFloor(await part(floor),floor);
    if (!doors.length) emptyFloors++;
    for (const door of doors) {
      assert.ok(door.sourceRow >= floor.firstSourceRow && door.sourceRow < seen.length);
      assert.ok(!seen[door.sourceRow],"Source row counted twice");
      seen[door.sourceRow] = 1;
      if (door.subtype === "DOOR") ordinary++;
      else { assert.equal(door.subtype,"ENTRANCE_DOOR"); entrances++; }
      for (const ring of door.rings) for (const [x,y] of ring)
        assert.ok(Number.isSafeInteger(x) && Number.isSafeInteger(y));
    }
  }
  assert.equal(floors.length,13905);
  assert.equal(ordinary,346079);
  assert.equal(entrances,108776);
  assert.equal(emptyFloors,68);
  assert.equal(parts.size,256);
  assert.ok(Math.max(...[...parts.values()].map(p=>p.byteLength)) < 46_000);
  assert.ok([...parts.values()].reduce((total,p)=>total+p.byteLength,0) < 9_000_000);
});

test("three independent floor extracts agree vertex by vertex in their original order",async()=>{
  const exhibit = JSON.parse(await readFile(new URL("swiss-dwellings.json",data)));
  let checked = 0;
  for (const sample of exhibit.floors) {
    const floor = floors.find(f=>["siteId","buildingId","planId","floorId"].every(k=>f[k]===sample[k]));
    const encoded = decodeFloor(await part(floor),floor);
    const source = sample.features.filter(f=>["DOOR","ENTRANCE_DOOR"].includes(f.subtype));
    assert.equal(encoded.length,source.length);
    for (const [i,door] of encoded.entries()) {
      const expected = source[i];
      assert.equal(door.subtype,expected.subtype);
      assert.equal(door.sourceRow,expected.sourceRow);
      assert.deepEqual(door.rings,expected.polygon.map(ring=>
        ring.slice(0,-1).map(pair=>pair.map(m=>Math.round(m*1000) || 0))));
      checked++;
    }
  }
  assert.equal(checked,85);
});

test("a missing floor, damaged bytes or inconsistent subtype totals fail closed",async()=>{
  const floor = floors[0], bytes = await part(floor);
  assert.throws(()=>decodeFloor(bytes,{...floor,floorId:-1}),/Unknown floor/);
  assert.throws(()=>decodeFloor(bytes.slice(0,10),floor));
  assert.throws(()=>decodeFloor(new ArrayBuffer(4),floor),/Unknown geometry format/);
  assert.throws(()=>decodeFloor(bytes,{...floor,doors:floor.doors+1}),/count mismatch/);
  assert.throws(()=>decodeFloor(bytes,{...floor,doors:floor.doors-1,entranceDoors:floor.entranceDoors+1}),/Unmatched geometry/);
});
