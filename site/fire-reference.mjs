const contexts = {
  unknown:{title:"Figure alone",guidance:"The drawing gives no project, occupancy boundary, wall rating or doorset test evidence. Identify the wall’s role in the project fire strategy before selecting a clause.",refs:["diagram"]},
  buildings:{title:"Assume the wall separates buildings",guidance:"For this hypothetical location, §8.30(a) covers an escape doorset matching the wall’s fire resistance and fitted to Appendix C. Table C1 row 1 gives a 60-minute minimum for a door in a wall separating buildings. The wall’s required period still needs a project source. The same paragraph separately addresses a pipe meeting section 10.",refs:["shared","table"]},
  occupancies:{title:"Assume separate occupancies in one building",guidance:"Section 8.30(a) also addresses an escape doorset between separate occupancies in one building. The doorset matches the wall’s fire resistance and Appendix C applies. The applicable Table C1 position depends on further evidence.",refs:["shared","positions"]},
  other:{title:"Assume another compartment wall",guidance:"Section 8.31(a) refers fire doorsets in other compartment walls to Appendix C. Select the appropriate doorset position there after the wall and evacuation strategy are known. Section 8.31 also distinguishes services, chutes, atria and shafts.",refs:["other","positions"]},
};
export const featureNames = {upper:"Upper Fd",lower:"Lower Fd",wall:"Compartment wall",legend:"Legend Fd"};
export function referenceReview(data, feature, context="unknown") {
  if (!Object.hasOwn(featureNames,feature) || !Object.hasOwn(contexts,context)) throw Error("Unknown figure selection.");
  const f=data.figure, opening=f.openings.find(o=>o.id===feature);
  const selected=opening ? contexts[context] : contexts.unknown;
  const evidence=opening ? {boxPt:opening.boxPt,wallGapPt:opening.gapPt,scope:"printed opening symbol",symbol:"Fd"} :
    feature==="wall" ? {wallSegmentBoxesPt:f.wallSegmentBoxesPt,scope:"printed wall geometry"} : {boxPt:f.legendFdBoxPt,scope:"legend entry",symbol:"Fd"};
  const refIds = opening ? [...new Set(["refuge","diagram",...selected.refs])] : ["diagram"];
  return {schema:"leafline.fire-reference-review.v1",source:data.source,figure:f.id,feature,featureLabel:featureNames[feature],
    evidence,compartmentLabels:["A","B"],projectOpening:null,projectWallResistanceMinutes:null,projectDoorResistanceMinutes:null,
    projectProduct:null,productionAuthority:false,pricingAuthority:false,assumedContext:opening?context:null,
    guidance:opening?selected.guidance:feature==="wall"?"Three filled vector segments define the partition. Two interruptions align with the plan’s two Fd labels. Its required resistance period is unspecified here.":"Fd in the key defines the symbol. Its location sits outside the plan and contributes zero openings.",
    figureNote:{requiredIllustratedOpenings:f.openings.length,meaning:f.noteMeaning,sourceBoxPt:f.noteBoxPt,pdfPage:f.pdfPage},
    hypotheticalTableMinimumMinutes:opening&&context==="buildings"?data.references.table.minimumIntegrityMinutes:null,
    references:refIds.map(k=>({...data.references[k],linkBasis:["refuge","diagram"].includes(k)?"direct figure evidence":"conditional reviewer cross-reference",href:data.source.pdf+"#page="+data.references[k].pdfPage}))};
}

export async function replayReference(file, data) {
  const s=data.source, f=data.figure;
  if(file.size!==s.bytes)throw Error("The PDF size differs from the recorded 2026 edition.");
  const bytes=await file.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");
  if(hash!==s.sha256)throw Error("This PDF has a different fingerprint.");
  const lib=await import("./intake-vendor/pdf.mjs");
  lib.GlobalWorkerOptions.workerSrc=new URL("./intake-vendor/pdf.worker.mjs",import.meta.url).href;
  const task=lib.getDocument({data:new Uint8Array(bytes),useWorkerFetch:false,isEvalSupported:false,enableXfa:false,disableFontFace:true,useWasm:false});
  try {
    const doc=await task.promise;
    if(doc.numPages!==s.pageCount)throw Error("Unexpected source page count.");
    const page=await doc.getPage(f.pdfPage);
    const {items}=await page.getTextContent();
    const labels=items.filter(i=>i.str?.trim()==="Fd");
    const inside=(i,b)=>{const x=i.transform[4]+1,y=page.view[3]-i.transform[5];return x>b[0] && x<b[2] && y>b[1] && y<b[3];};
    if(labels.filter(i=>inside(i,f.planCropPt)).length!==2 || labels.filter(i=>inside(i,f.legendCropPt)).length!==1)throw Error("Unexpected plan and legend counts.");
    for(const b of [...f.openings.map(o=>o.boxPt),f.legendFdBoxPt]){
      if(labels.filter(i=>inside(i,b)).length!==1) throw Error("An Fd mark is outside its recorded source cell.");
    }
    for (const [n,terms] of [[41,["3.5","Diagram 3.1"]],[84,["8.30","8.31","same fire resistance as the wall"]],[179,["1 September 2029","60 minutes"]],[183,["2 September 2029"]]]) {
      const p=await doc.getPage(n), text=(await p.getTextContent()).items.map(i=>i.str?.trim()).filter(Boolean).join(" ").replace(/\s+/g," ");
      if(!terms.every(term=>text.includes(term)))throw Error("The expected clause markers were missing on PDF page "+n+".");
    }
    return {hash,planLabels:2,legendLabels:1,referencePages:[41,84,179,183]};
  } finally {await task.destroy();}
}
