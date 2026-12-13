const byId = id => document.getElementById(id);
const count = n => n.toLocaleString("en-GB");
const pct = n => n == null ? "—" : (100*n).toFixed(1)+"%";
async function json(path) {
  const response = await fetch("data/"+path+".json");
  if (!response.ok) throw Error("Missing public results");
  return response.json();
}
const measures = [["Matched doors","tp",count],["False positive boxes","fp",count],["Missed doors","fn",count],
                  ["Recall","recall",pct],["Precision","precision",pct],["F1","f1",pct]];
function results(report) {
  const full = byId("variant").value === "v27", scope = byId("scope");
  const selected = report.stages[byId("variant").value], baseline = report.stages.v26;
  const [a,b] = [baseline,selected].map(stage => scope.value === "all" ? stage.micro : stage.perClass[scope.value]);
  byId("model-column").textContent = full ? "v2.7" : "Rescored";
  const population = b.tp + b.fn;
  byId("comparison-label").textContent = scope.selectedOptions[0].textContent + " · " +
    count(population) + (population === 1 ? " labelled door" : " labelled doors");
  byId("gain").textContent = b.tp + b.fp === 0
    ? "Neither version produces this door type. Precision is undefined."
    : count(b.tp-a.tp)+" additional matches · "+count(b.fp-a.fp)+" additional false boxes.";
  byId("measurements").replaceChildren(...measures.map(([name,key,fmt]) => {
    const row=document.createElement("tr"), label=document.createElement("th");
    label.scope="row"; label.textContent=name; row.append(label);
    row.insertCell().textContent=fmt(a[key]); row.insertCell().textContent=fmt(b[key]);return row;
  }));
  const old=baseline.negativeCrops, recent=selected.negativeCrops;
  byId("empty-crops").textContent = "Across all door types, crops with an alarm changed from "+count(old.withFalseAlarm)+" to "+count(recent.withFalseAlarm)+" out of "+count(old.crops)+" door-free crops. False boxes on those crops changed from "+count(old.falseAlarmCandidates)+" to "+count(recent.falseAlarmCandidates)+".";
}
function diagnosis(d) {
  const key=byId("reason").value, n=d.exclusiveOutcomes[key], stage=d.stageCoverage;
  const details={
    below_score:["Below the score threshold",count(n)+" labelled doors had an overlapping raw candidate, but every overlapping box scored below 0.90. These doors were lost before duplicate suppression.","A score is the forest’s vote for the candidate. It is not a measured probability of being a door."],
    suppressed_nms:["Suppressed by another box",count(n)+" labelled doors still had a passing candidate, but no overlapping candidate survived non-maximum suppression.","A higher-ranked sliding box suppresses a lower-ranked box when their mutual IoU exceeds 0.40. The retained box may fall short of 0.50 IoU with the door label."],
    assignment_competition:["One-to-one assignment",count(n)+" additional doors were lost between suppression and final assignment. All "+count(stage.nmsSurvivor)+" labels covered by a surviving box received a match.","Matching gives each box and each labelled opening at most one use."],
    no_raw:["No sufficiently overlapping box",count(n)+" labelled sliding doors had no v2.6 raw candidate at IoU ≥ 0.50.","A different score threshold alone cannot recover an opening from this group. The detector must propose a different location or extent."]
  };
  if (key === "below_score") {
    const bands=d.belowCutoffBestVote.intervals;
    const below=bands.filter(v => v.upperExclusive<=0.75).reduce((sum,v)=>sum+v.instances,0);
    details[key][2]=count(below)+" of these "+count(n)+" did not reach 0.75 even with their best overlapping box. Votes are model scores.";
  } else if (key === "suppressed_nms") {
    details[key][2]="Both removed boxes had IoU 1.00 with their labels. Their higher-scoring replacements had IoU just under 0.50 and matched neither door.";
  }
  const [title,detail,extra]=details[key];
  byId("reason-title").textContent=title;byId("reason-detail").textContent=detail;byId("reason-extra").textContent=extra;
}
try {
  const [report, d]=await Promise.all([json("door-recall-v27"),json("door-diagnostics-v26")]);
  for (const id of ["variant","scope"]) {
    byId(id).disabled=false;byId(id).onchange=()=>results(report);
  }
  byId("reason").disabled=false;byId("reason").onchange=()=>diagnosis(d);
  results(report);diagnosis(d);
  const [low,high]=report.recallDelta95;
  byId("uncertainty").textContent="Across all six door types, the paired 95% bootstrap interval for the full detector’s recall change is "+(100*low).toFixed(1)+" to "+(100*high).toFixed(1)+" percentage points (1,000 resamples of filename groups).";
  const g=report.cohorts.no_raw;
  byId("proposal-ceiling").textContent="Of the original "+count(g.labels)+" without a suitable box, "+count(g.coveredByNewGeometry)+" received an overlapping raw proposal from the new geometry, and "+count(g.matchedFinal)+" became final matches.";
} catch {
  byId("load-status").textContent="Interactive comparison could not load. The fixed results and linked JSON files remain available.";
}
