import { readCsv } from "./engine.mjs";

/** Score cutoffs select the first inspection queue. Full source drawings still need reconciliation. */
export function replayQueue(queue, method, cutoff) {
  if (!Object.hasOwn(queue.methods, method) || !Number.isFinite(cutoff) || cutoff < 0 || cutoff > 100)
    throw new Error("Select a listed detector and a score between 0 and 100.");
  const rows = queue.cases.map(record => {
    const chosen = record[method].filter(bin => bin.score * 100 >= cutoff);
    const matched = chosen.reduce((sum, bin) => sum + bin.matched, 0);
    const falseMarks = chosen.reduce((sum, bin) => sum + bin.unmatched, 0);
    return {sheet:record.image, labels:record.nDoors, candidates:matched+falseMarks,
      matched, falseMarks, outstanding:record.nDoors-matched};
  });
  const totals = {labels:0, candidates:0, matched:0, falseMarks:0, outstanding:0};
  for (const row of rows) for (const key of Object.keys(totals)) totals[key] += row[key];
  return {method, cutoff, rows, ...totals};
}

export const defaults = Object.freeze({minutesPerMark:2, minutesPerSheet:4, packs:6,
  reviewers:2, hoursPerDay:4, consequencePct:10, reworkGbp:150, materialM2:1.5});

export function modelScenario(replay, inputs) {
  const limits = {minutesPerMark:240, minutesPerSheet:480, packs:1000, reviewers:200, hoursPerDay:24,
    consequencePct:100, reworkGbp:100000, materialM2:1000};
  for (const [name,max] of Object.entries(limits)) {
    const val = inputs[name];
    if (!Number.isFinite(val) || val < 0 || val > max ||
        (["packs","reviewers","hoursPerDay"].includes(name) && val===0) ||
        (["packs","reviewers"].includes(name) && !Number.isInteger(val)))
      throw new Error("Check the range and unit for each assumption.");
  }
  const minutes = replay.rows.length * inputs.minutesPerSheet + replay.candidates * inputs.minutesPerMark;
  const incidents = replay.outstanding * inputs.consequencePct / 100;
  return {firstPassMinutes:minutes, queueDays:minutes * inputs.packs / (60 * inputs.hoursPerDay * inputs.reviewers),
    expectedReworkGbp:incidents * inputs.reworkGbp, expectedMaterialM2:incidents * inputs.materialM2};
}

/** Finite shop exercise in productive hours. Whole batches pass from preparation to assembly. */
export function scheduleWorkshop(jobs, {prepStations, assemblyStations, hoursPerDay, targetDays}) {
  for (const lanes of [prepStations,assemblyStations])
    if (!Number.isInteger(lanes) || lanes < 1 || lanes > 20) throw new Error("Use between one and 20 stations per process.");
  if (!Number.isFinite(hoursPerDay) || hoursPerDay <= 0 || hoursPerDay > 24 ||
      !Number.isInteger(targetDays) || targetDays < 1 || targetDays > 365)
    throw new Error("Enter a positive working window and productive hours per day.");
  const prep=Array(prepStations).fill(0), assembly=Array(assemblyStations).fill(0);
  const reserve=(lanes, earliest, duration)=>{
    const slot=lanes.indexOf(Math.min(...lanes));
    const start=Math.max(lanes[slot],earliest);
    lanes[slot]=start+duration;
    return {station:slot+1,start,finish:lanes[slot]};
  };
  const rows=jobs.map(job=>{
    if (!Number.isInteger(job.quantity) || job.quantity<1 ||
        ![job.prepHoursEach,job.assemblyHoursEach].every(x=>Number.isFinite(x) && x>=0) ||
        typeof job.eligible!=="boolean") throw new Error("Check quantities, stage durations and eligibility.");
    if (!job.eligible) return {id:job.id,quantity:job.quantity,reason:job.reason,prep:null,assembly:null,finishDay:null};
    const preparation=reserve(prep,0,job.prepHoursEach*job.quantity);
    const build=reserve(assembly,preparation.finish,job.assemblyHoursEach*job.quantity);
    return {id:job.id,quantity:job.quantity,prep:preparation,assembly:build,finishDay:build.finish/hoursPerDay};
  });
  return {rows,finishDay:Math.max(...assembly)/hoursPerDay,
    outsideWindow:rows.filter(row=>row.finishDay!==null && row.finishDay>targetDays).length,
    excluded:rows.filter(row=>!row.prep).length};
}

export const pilotColumns = ["project","pack","reviewer","method","minutes","missed_issues","unnecessary_holds","absolute_budget_error_gbp"];
const pilotMethods = ["manual","rules","assisted"];

function median(items) {
  if (!items.length) return null;
  const sorted = [...items].sort((a,b) => a-b), mid = Math.floor(sorted.length/2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}

/** Pair by project AND pack. Each row is one completed independent review, including a manual baseline. */
export function analysePilot(text) {
  if (typeof text !== "string" || text.length > 1000000) throw new Error("Use a CSV smaller than 1 MB.");
  const [header, ...records] = readCsv(text);
  if (!header || header.fields.join("|") !== pilotColumns.join("|")) throw new Error("Use the column headers from the pilot template.");
  if (!records.length || records.length > 5000) throw new Error("Supply between one and 5,000 review records.");
  const packs = new Map();
  for (const {line, fields} of records) {
    const [project,pack,reviewer,method,...metrics] = fields.map(field => field.trim());
    const fail = detail => {throw new Error("CSV line "+line+" · "+detail);};
    if (fields.length !== 8 || !project || !pack || !reviewer || !pilotMethods.includes(method)) fail("Check IDs, method and column count.");
    for (const [i,v] of metrics.entries()) {
      if (i===3 && v==="") continue;
      if (!/^\d+(?:\.\d+)?$/.test(v) || !Number.isFinite(Number(v)) ||
          ([1,2].includes(i) && !Number.isSafeInteger(Number(v)))) fail("Use non-negative numbers and whole issue counts.");
    }
    const key = JSON.stringify([project,pack]);
    if (!packs.has(key)) packs.set(key,new Map());
    if (packs.get(key).has(method)) fail("Duplicate method for the same project and pack.");
    packs.get(key).set(method,{reviewer,minutes:Number(metrics[0]),missed:Number(metrics[1]),
      holds:Number(metrics[2]),error:metrics[3] === "" ? null : Number(metrics[3])});
  }
  const comparisons = pilotMethods.slice(1).map(method => {
    const times = [], errors = [];
    let misses = 0, holds = 0, sharedReviewer = 0, baseMisses = 0, baseHolds = 0;
    for (const reviews of packs.values()) {
      const base=reviews.get("manual"), other=reviews.get(method);
      if (!base || !other) continue;
      times.push(base.minutes-other.minutes);
      if (base.error !== null && other.error !== null) errors.push(base.error-other.error);
      baseMisses += base.missed; misses += other.missed;
      baseHolds += base.holds; holds += other.holds;
      if (base.reviewer === other.reviewer) sharedReviewer++;
    }
    return {method, pairs:times.length, unpaired:packs.size-times.length, sharedReviewer,
      medianMinutesSaved:median(times), manualMisses:baseMisses, methodMisses:misses,
      manualHolds:baseHolds, methodHolds:holds, errorPairs:errors.length, medianBudgetErrorReduction:median(errors)};
  });
  return {packs:packs.size, completedReviews:records.length, comparisons};
}
