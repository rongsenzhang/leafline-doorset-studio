import {featureNames,referenceReview,replayReference} from "./fire-reference.mjs";
const el=id=>document.getElementById(id);
let data,current,pending=0;
function render() {
  const feature=el("feature").value;
  const isOpening=data.figure.openings.some(o=>o.id===feature);
  el("context").disabled=!isOpening;
  if(!isOpening)el("context").value="unknown";
  current=referenceReview(data,feature,el("context").value);
  el("feature-name").textContent=current.featureLabel;
  el("guidance").textContent=current.guidance;
  const pos=current.evidence;
  el("position").textContent=pos.wallGapPt?"The printed Fd label falls in the wall interruption from "+pos.wallGapPt.join(" to ")+" PDF points down the page.":
    feature==="wall"?"The three filled wall segments and their source coordinates are in the download.":"The printed source contains one Fd mark in this legend and two inside the plan.";
  el("refs").replaceChildren(...current.references.map(r=>{
    const li=document.createElement("li"),a=document.createElement("a");
    a.href=r.href;a.textContent=r.key+" · printed p. "+r.printedPage+" / PDF p. "+r.pdfPage+" ↗";li.append(a);return li;
  }));
  for(const b of el("hit-buttons").children)b.setAttribute("aria-pressed",String(b.value===feature));
}
function mount(data) {
  const [l,t,r,b]=data.figure.planCropPt;
  for(const f of data.figure.openings){
    const [x0,y0,x1,y1]=f.boxPt,button=document.createElement("button");
    // Keep the diagram buttons in Safari’s default Tab sequence alongside the feature selector.
    button.tabIndex = 0;
    button.setAttribute("aria-controls","evidence-reader");button.value=f.id;button.type="button";button.className="hotspot";button.setAttribute("aria-label","Inspect "+featureNames[f.id]);
    button.style.left=((x0+x1)/2-l)/(r-l)*100+"%";button.style.top=((y0+y1)/2-t)/(b-t)*100+"%";
    button.addEventListener("click",()=>{el("feature").value=f.id;render();});el("hit-buttons").append(button);
  }
  render();el("source-file").disabled=false;el("export").disabled=false;
}
for(const id of ["feature","context"])el(id).addEventListener("change",()=>{if(data)render();});
el("source-file").addEventListener("change",async e=>{
  const seq=++pending,file=e.target.files[0];el("file-status").textContent="";
  if(!file)return;
  el("file-status").textContent="Reading this file on your device…";
  try{
    const result=await replayReference(file,data);
    if(seq===pending)el("file-status").textContent="Verified SHA-256, "+result.planLabels+" plan Fd labels, "+result.legendLabels+" legend Fd label and clause markers on PDF pages "+result.referencePages.join(", ")+".";
  }catch(error){if(seq===pending)el("file-status").textContent=error.message;}
});
el("export").addEventListener("click",()=>{
  if(!current)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(current,null,2)+"\n"],{type:"application/json"}));
  const a=document.createElement("a");a.href=url;a.download="leafline-figure-3-1-"+current.feature+".json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
});
try {
  const res=await fetch(new URL("./data/fire-reference-v26/source.json",import.meta.url));if(!res.ok)throw Error();
  data=await res.json();mount(data);
}catch{el("guidance").textContent="The source observations could not be loaded. The complete diagram and official PDF links are available.";}
