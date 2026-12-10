/** Source rates are integer pence. Each comparison keeps its own tax, unit and supply basis. */
export function selection(data,{mode,quantity,basis,variant,width,height,thickness}) {
  if(!["closer","doorset","kit"].includes(mode) || !["inc","ex"].includes(basis)) throw Error("Choose a published rate case and VAT basis.");
  const positive=(value,max)=>/^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value)) && Number(value)<=max;
  if(!positive(quantity,1000)) throw Error("Enter a whole quantity from 1 to 1,000.");
  const n=Number(quantity);
  let offers=data.offers.filter(o=>o.case===mode),missing=[];
  if(mode==="doorset") {
    offers=offers.filter(o=>o.id===variant);
    if(!offers.length) throw Error("Select one of the two checked doorset variants.");
  }
  if(mode==="kit") {
    if(![width,height,thickness].every(v=>positive(v,10000))) throw Error("Enter positive whole millimetres for all three dimensions.");
    offers=offers.filter(o=>Number(width)>=o.constraints.minWidth && Number(width)<=o.constraints.maxWidth &&
      Number(height)<=o.constraints.maxHeight && Number(thickness)===o.constraints.thickness);
    if(!offers.length)missing.push("These dimensions have no matching row among the two checked kits. Review the complete catalogue and obtain a project-specific rate.");
  }
  const lines=offers.map(o=>{
    const rate=o[basis];
    if(rate===null) missing.push(o.label+" has no verified unit price on the selected VAT basis.");
    if(rate!==null && (!Number.isSafeInteger(rate) || rate<=0 || !Number.isSafeInteger(n*rate)))throw Error("Unusable published rate.");
    return {id:o.id,sku:o.sku,channel:o.label,unit:o.unit,quantity:n,unitPence:rate,totalPence:rate===null?null:rate*n,
      sourceIds:o.ref};
  });
  const differencePence=mode==="closer" && lines.length===2 && lines.every(l=>l.totalPence!==null) ?
    Math.abs(lines[0].totalPence-lines[1].totalPence):null;
  const ids=new Set(lines.flatMap(l=>l.sourceIds).concat(mode==="kit"?["portman"]:[]));
  return {schema:"leafline.public-rate-check.v1",snapshot:data.observedOn,mode,currency:data.currency,basis,quantity:n,
    selectedVariant:mode==="doorset"?variant:null,dimensionsMm:mode==="kit"?{width:Number(width),height:Number(height),thickness:Number(thickness)}:null,
    lines,differencePence,missing,companyAcquisitionCost:null,installedPrice:null,assemblyApproval:null,
    supplyScope:data.caseScope[mode],evidence:data.sources.filter(s=>ids.has(s.id))};
}

export function compareD02(model,offer) {
  let state=model.initial;
  while(state.revision!=="C" && state.nextAction)state=model.advance(state,state.nextAction);
  const line=state.lines.find(l=>l.id==="D02"),src=state.sources.find(s=>s.id==="schedule-c-D02");
  if(!line || !src || offer.case!=="doorset")throw Error("The Rev C doorset evidence is unavailable.");
  const [,,,w,h]=src.quote.split(",");
  return {opening:"D02",revision:state.revision,source:src.href,requiredFire:line.requestedFire,
    requiredAcousticDb:line.acousticDb,reportedFire:offer.merchantFireDesignation,reportedAcousticDb:offer.acousticEvidenceDb,
    requiredWidthMm:Number(w),requiredHeightMm:Number(h),
    nominalSizeMatches:Number(w)===offer.dimensions.leafWidth && Number(h)===offer.dimensions.leafHeight,
    appliedBudgetRate:null,approval:false};
}
