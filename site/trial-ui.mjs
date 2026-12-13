import { replayQueue, modelScenario, defaults, analysePilot, scheduleWorkshop, compareBatchPlans } from "./review-trial.mjs";

const el = id => document.getElementById(id);
const format = new Intl.NumberFormat("en-GB", {maximumFractionDigits:2});
const currency = new Intl.NumberFormat("en-GB", {style:"currency",currency:"GBP"});
let queue, report;
function table(target, title, headers, rows) {
  const node = document.createElement("table");
  node.setAttribute("aria-label",title);
  const head = node.createTHead().insertRow();
  for (const label of headers) {
    const th = document.createElement("th");
    th.scope = "col"; th.textContent = label; head.append(th);
  }
  const body = node.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const value of row) tr.insertCell().textContent = value ?? "—";
  }
  target.replaceChildren(node);
}
function drawTradeoff(points, selected) {
  const ns="http://www.w3.org/2000/svg";
  function shape(tag, attrs, parent, label) {
    const element=document.createElementNS(ns,tag);
    for(const [k,v] of Object.entries(attrs)) element.setAttribute(k,v);
    if(label!==undefined) element.textContent=label;
    parent.append(element); return element;
  }
  const root=el("tradeoff"); root.replaceChildren();
  const svg=shape("svg",{viewBox:"0 0 450 155",role:"img","aria-labelledby":"trade-caption"},root);
  shape("title",{id:"trade-caption"},svg,"Estimated review minutes versus conditional rework cost at different cutoffs. The filled circle shows the selected first pass. Values appear in the sensitivity table.");
  const xmax=Math.max(1,...points.map(s=>s.firstPassMinutes)), ymax=Math.max(1,...points.map(s=>s.expectedReworkGbp));
  const x=s=>56+362*s.firstPassMinutes/xmax, y=s=>110-77*s.expectedReworkGbp/ymax;
  shape("path",{d:"M56 23 V111 H427",fill:"none",stroke:"#878b87"},svg);
  shape("text",{x:5,y:15},svg,"Conditional rework (£)");
  shape("text",{x:47,y:36,"text-anchor":"end"},svg,format.format(ymax));
  shape("text",{x:47,y:113,"text-anchor":"end"},svg,"0");
  shape("text",{x:56,y:132},svg,"0");
  shape("text",{x:418,y:132,"text-anchor":"end"},svg,format.format(xmax));
  shape("text",{x:237,y:149,"text-anchor":"middle"},svg,"First-pass minutes per pack");
  shape("polyline",{points:points.map(p=>x(p)+","+y(p)).join(" "),fill:"none",stroke:"#555b57","stroke-width":2},svg);
  for(const p of points) shape("circle",{cx:x(p),cy:y(p),r:3,fill:"#fff",stroke:"#555b57"},svg);
  shape("circle",{cx:x(selected),cy:y(selected),r:6,fill:"#aa342e",stroke:"#fff","stroke-width":2},svg);
}
function update() {
  if (!queue) return;
  const method = el("method").value, cutoff = Number(el("cutoff").value);
  const replay = replayQueue(queue,method,cutoff);
  el("score").textContent = cutoff + "%";
  el("queue-result").textContent = replay.candidates + " marks selected. " + replay.matched + " of " +
    replay.labels + " labelled doors matched, " + replay.falseMarks + " extra marks and " + replay.outstanding + " labelled doors still to find.";
  const track = document.createElement("div"), bar = document.createElement("span");
  track.className = "trial-bars"; bar.style.width = (100 * replay.matched / replay.labels) + "%"; track.append(bar);
  el("queue-bars").replaceChildren(track);
  table(el("drawing-breakdown"),"Drawing results",["Drawing","Marks","Matches","Extra","Still to find"],
    replay.rows.map(r=>[r.sheet,r.candidates,r.matched,r.falseMarks,r.outstanding]));
  const inputs = Object.fromEntries(Object.keys(defaults).map(id=>[id,el(id).valueAsNumber]));
  try {
    const scenario = modelScenario(replay,inputs);
    el("scenario-result").textContent = format.format(scenario.firstPassMinutes)+" minutes per pack and "+
      format.format(scenario.queueDays)+" working days of review for this backlog. Conditional rework exposure per pack is "+
      currency.format(scenario.expectedReworkGbp)+" and "+format.format(scenario.expectedMaterialM2)+" m².";
    const points=[];
    const bands = [80,85,90,95,100].map(t=>{
      const r = replayQueue(queue,method,t), estimate = modelScenario(r,inputs);
      points.push(estimate);
      return [t+"%",r.candidates,r.outstanding,format.format(estimate.firstPassMinutes),currency.format(estimate.expectedReworkGbp)];
    });
    drawTradeoff(points,scenario);
    table(el("sensitivity"),"Sensitivity to the first-pass cutoff",["Cutoff","Selected","Still to find","Minutes / pack","Rework / pack"],bands);
    report={schema:"leafline.review-trial.v1",basis:queue.dataset,matching:queue.matching,replay,assumptions:inputs,scenario};
    el("save-scenario").disabled=false;
  } catch (error) {
    report=null; el("save-scenario").disabled=true; el("sensitivity").replaceChildren(); el("tradeoff").replaceChildren();
    el("scenario-result").textContent=error.message;
  }
}
function downloadReport(data,name) {
  if (!data) return;
  const a=document.createElement("a"), blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  a.href=URL.createObjectURL(blob); a.download=name;
  document.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
el("save-scenario").addEventListener("click",()=>downloadReport(report,"leafline-review-experiment.json"));
for (const id of ["method","cutoff",...Object.keys(defaults)]) el(id).addEventListener("input",update);
async function readAsset(path) {
  const response=await fetch(path);
  if(!response.ok) throw new Error("The sample file could not be loaded. Reload to retry.");
  return response.text();
}
let request=0;
async function showPilot(label,read) {
  const current=++request;
  el("pilot-result").replaceChildren(); el("pilot-status").textContent="Opening "+label+"…";
  try {
    const text = await read();
    if (request !== current) return;
    const data = analysePilot(text);
    el("pilot-status").textContent = label+" · "+data.completedReviews+" review records across "+data.packs+" project/pack pairs.";
    const headers = ["Measure","Rules vs manual","Assisted vs manual"];
    const values = [
      ["Paired packs",r=>r.pairs],["Unpaired packs",r=>r.unpaired],["Pairs with same reviewer",r=>r.sharedReviewer],
      ["Median minutes saved",r=>r.medianMinutesSaved === null ? null : format.format(r.medianMinutesSaved)],
      ["Missed issues · manual / method",r=>r.pairs ? r.manualMisses+" / "+r.methodMisses : null],
      ["Unnecessary holds · manual / method",r=>r.pairs ? r.manualHolds+" / "+r.methodHolds : null],
      ["Pairs with budget errors recorded",r=>r.errorPairs],
      ["Median reduction in absolute budget error",r=>r.medianBudgetErrorReduction === null ? null : currency.format(r.medianBudgetErrorReduction)]
    ];
    table(el("pilot-result"),"Paired results",headers,values.map(([name,f])=>[name,...data.comparisons.map(f)]));
  } catch(error) { if (request === current) el("pilot-status").textContent=error.message; }
}
el("try-pilot").addEventListener("click",()=>showPilot("Fictional pilot example",()=>readAsset("sample/pilot-example.csv")));
el("pilot-file").addEventListener("change",()=>{
  const file=el("pilot-file").files[0];
  if (file) showPilot(file.name,async()=>{
    if(file.size>1000000) throw new Error("Use a pilot CSV smaller than 1 MB.");
    return file.text();
  });
});
try { queue=JSON.parse(await readAsset("sample/review-queue.json")); update(); }
catch(e) { el("queue-result").textContent=e.message; }

function dispatchChart(comparison, target) {
  const policies=[
    ["Arrival order", comparison.first],
    ["Resequenced", comparison.bestWhole],
    ["Split lots", comparison.bestSplit],
  ];
  const max=Math.max(target,...policies.map(([,plan])=>plan.finishDay));
  const chart=el("dispatch-chart");
  chart.replaceChildren();
  for (const [name,plan] of policies) {
    const row=document.createElement("div");
    const title=document.createElement("strong"), track=document.createElement("div");
    const fill=document.createElement("span"), deadline=document.createElement("i");
    const outcome=document.createElement("span"), sequence=document.createElement("small");
    title.textContent=name;
    sequence.textContent=plan.order.map(id=>id.replace("Training batch ","")).join(" → ");
    title.append(sequence);
    track.className="days-track";
    track.setAttribute("aria-hidden","true");
    fill.style.width=100*plan.finishDay/max+"%";
    fill.className=plan.late ? "over-window" : "";
    deadline.style.left=100*target/max+"%";
    track.append(fill,deadline);
    outcome.textContent=format.format(plan.finishDay)+" days · "+plan.late+" late";
    row.append(title,track,outcome);
    chart.append(row);
  }
}

try {
  const jobs=JSON.parse(await readAsset("sample/workshop-batches.json"));
  let dispatch;
  el("save-dispatch").onclick=()=>downloadReport(dispatch,"leafline-workshop-comparison.json");
  function showCapacity() {
    dispatch=null;
    el("save-dispatch").disabled=true;
    for (const id of ["dispatch-chart","lot-table","capacity-table","dispatch-summary","capacity-status"]) el(id).replaceChildren();
    try {
      const inputs={prepStations:el("prepStations").valueAsNumber,assemblyStations:el("assemblyStations").valueAsNumber,
        hoursPerDay:el("shopHours").valueAsNumber,targetDays:el("targetDays").valueAsNumber};
      const maxLot=el("lot-limit").valueAsNumber,setupMinutes=el("setup-time").valueAsNumber;
      const comparison=compareBatchPlans(jobs,inputs,maxLot,setupMinutes);
      const run=scheduleWorkshop(jobs,inputs,setupMinutes/60);
      const difference=comparison.first.finishDay-comparison.bestSplit.finishDay;
      const effect=Math.abs(difference)<1e-8 ? "at the same time as" :
        format.format(Math.abs(difference))+" working days "+(difference>0?"earlier than":"later than");
      el("dispatch-summary").textContent="The split plan finishes "+effect+" arrival order. The vertical line marks day "+inputs.targetDays+". Late counts refer to complete batches.";
      dispatchChart(comparison,inputs.targetDays);
      el("capacity-status").textContent="Last scheduled batch ends after "+format.format(run.finishDay)+" working days. "+
        run.outsideWindow+" scheduled batch(es) exceed the target. "+run.excluded+" opening is excluded pending review.";
      const station=stage=>stage ? "Station "+stage.station+" · "+format.format(stage.start)+"–"+format.format(stage.finish)+" h" : "Held";
      table(el("capacity-table"),"Workshop schedule",["Batch","Quantity","Preparation","Assembly","Finish day"],
        run.rows.map(r=>[r.id,r.quantity,station(r.prep),station(r.assembly),r.finishDay===null?r.reason:format.format(r.finishDay)]));
      table(el("lot-table"),"Split plan",["Batch","Lot size","Preparation","Assembly","Finish day"],
        comparison.bestSplit.lots.map(lot=>[lot.id,lot.quantity,station(lot.prep),station(lot.assembly),format.format(lot.finishDay)]));
      dispatch={schema:"leafline.workshop-comparison.v1",basis:"Illustrative workload and setup time per process",jobs,inputs,maxLot,setupMinutes,comparison};
      el("save-dispatch").disabled=false;
    } catch(e) {el("dispatch-summary").textContent=e.message;}
  }
  for(const id of ["prepStations","assemblyStations","shopHours","targetDays","lot-limit","setup-time"]) el(id).addEventListener("input",showCapacity);
  showCapacity();
} catch(e) {el("capacity-status").textContent=e.message;}
