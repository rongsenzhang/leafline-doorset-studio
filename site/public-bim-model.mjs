import { isIfcMark, reconcile, scopeKey } from "./intake-model.mjs";

export const publicReceipt = "data/public-bim/schependomlaan.json";
export const receiptDigest = "a9281561a54bcbebace71c234ac12f63aad90b431acad620ff0a41b188cfd80d";
export const unknownStorey = "Storey unspecified in IFC";
const id = value => isIfcMark("IFC:" + value);
const text = (value, limit = 256) => typeof value === "string" && value.trim() && value.length <= limit;
const optionalText = value => value === null || typeof value === "string" && value.length <= 1024;
const step = n => Number.isSafeInteger(n) && n > 0;
const length = n => n === null || Number.isFinite(n) && n >= 0;
const properties = new Set(["FireRating","AcousticRating","IsExternal","SmokeStop"]);
const fail = (ok, why) => { if (!ok) throw Error(why); };
function source(s, kind) {
  fail(s?.kind === kind && text(s.name) && /^[0-9a-f]{64}$/.test(s.sha256) && step(s.bytes), "Invalid source identity or SHA-256.");
}
export function readIfcReceipt(doc) {
  fail(doc?.schema === "leafline.ifc-occurrences.v1" && text(doc.project) && id(doc.projectId)
    && text(doc.ifcSchema) && optionalText(doc.lengthUnit) && (doc.millimetresPerUnit === null ||
      Number.isFinite(doc.millimetresPerUnit) && doc.millimetresPerUnit > 0), "Unsupported IFC receipt or project metadata.");
  source(doc.model,"model");
  if (doc.review !== null) source(doc.review,"review");
  fail(Array.isArray(doc.doors) && doc.doors.length > 0 && doc.doors.length <= 5000 &&
    Number.isSafeInteger(doc.reviewTopicCount) && doc.reviewTopicCount >= 0, "Invalid IFC occurrence or review count.");
  const guids = new Set(), steps = new Set();
  for (const d of doc.doors) {
    fail(d && id(d.globalId) && !guids.has(d.globalId) && step(d.step) && !steps.has(d.step),
      "Repeated or invalid occurrence GlobalId or STEP identity.");
    guids.add(d.globalId); steps.add(d.step);
    fail([d.name,d.tag,d.storey,d.typeName].every(optionalText) && (d.storeyId === null || id(d.storeyId))
      && (d.typeStep === null || step(d.typeStep)) && length(d.overallWidth) && length(d.overallHeight),
      "Invalid occurrence identity, type or dimensions.");
    fail(d.properties && !Array.isArray(d.properties) && typeof d.properties === "object", "Invalid property set.");
    for (const [field, p] of Object.entries(d.properties)) {
      fail(properties.has(field) && p && ["occurrence","type"].includes(p.origin) && step(p.psetStep) &&
        (p.value === null || ["string","boolean"].includes(typeof p.value) || Number.isFinite(p.value)), "Invalid Pset_DoorCommon value.");
    }
    fail(Array.isArray(d.spaceBoundaries) && d.spaceBoundaries.every(s => s && step(s.relationStep) &&
      step(s.step) && id(s.globalId) && [s.name,s.longName].every(optionalText)), "Invalid IfcSpace boundary reference.");
    fail(Array.isArray(d.coordination) && d.coordination.length <= 1000 && (!d.coordination.length || doc.review) &&
      d.coordination.every(t => t && [t.id,t.title,t.status,t.member].every(x=>text(x,1000))), "Invalid selected-component BCF evidence.");
  }
  return doc;
}
export function propertyText(p) {
  if (!p) return "Absent";
  if (p.value === "") return "Empty string in source";
  if (p.value === null) return "Source value unset";
  return String(p.value);
}
export function modelSummary(doc) {
  const count = fn => doc.doors.filter(fn).length;
  const names = new Map();
  for (const d of doc.doors) {
    const key = JSON.stringify([d.storeyId,d.name]);
    names.set(key, (names.get(key) ?? 0) + 1);
  }
  return {count:doc.doors.length,storeys:new Set(doc.doors.map(d=>d.storeyId).filter(Boolean)).size,
    withDimensions:count(d=>d.overallWidth!==null && d.overallHeight!==null),
    repeatedNames:[...names.values()].filter(n=>n>1).reduce((a,b)=>a+b,0),
    withSpace:count(d=>d.spaceBoundaries.length>0),withBcf:count(d=>d.coordination.length>0),
    fireText:count(d=>typeof d.properties.FireRating?.value==="string" && d.properties.FireRating.value.trim()),
    acousticText:count(d=>typeof d.properties.AcousticRating?.value==="string" && d.properties.AcousticRating.value.trim())};
}
export function makeBimIntake(doc, selected=null) {
  readIfcReceipt(doc);
  const chosen = selected === null ? doc.doors : doc.doors.filter(d=>d.globalId===selected);
  fail(chosen.length,"Choose an IFC occurrence that exists in the source.");
  const cite = (s,id,kind) => {
    const record = {id,kind,name:s.name,sha256:s.sha256};
    if(typeof s.url==="string" && s.url.startsWith("https://")) record.href=s.url;
    if(typeof s.licenseUrl==="string") record.licenseUrl=s.licenseUrl;
    if(typeof s.attribution==="string") record.attribution=s.attribution;
    return record;
  };
  const sources = [cite(doc.model,"drawing","drawing")];
  if(doc.review) sources.push(cite(doc.review,"bcf","coordination"));
  const drawing = chosen.map(d=>{
    const mark="IFC:"+d.globalId, key=scopeKey({project:doc.project,level:d.storey??unknownStorey},mark);
    const scalar=field=>d[field]===null?"unset":String(d[field]);
    const propertyRefs = Object.entries(d.properties).map(([field,p])=>
      field+"="+propertyText(p)+" (#"+p.psetStep+")").join("; ");
    const locator = "IfcDoor #"+d.step+" · Name "+(d.name??"unset")+" · OverallWidth "+scalar("overallWidth")+
      " · OverallHeight "+scalar("overallHeight")+" "+(doc.lengthUnit??"(unit unknown)")+" · Pset_DoorCommon: "+(propertyRefs || "absent");
    return {key,sourceId:"drawing",method:"IFC",text:mark,entityId:d.globalId,locator,
      ifc:{name:d.name,tag:d.tag,storeyId:d.storeyId,typeName:d.typeName,typeStep:d.typeStep,overallWidth:d.overallWidth,
        overallHeight:d.overallHeight,lengthUnit:doc.lengthUnit,properties:d.properties,spaceBoundaries:d.spaceBoundaries},
      coordination:d.coordination.map(t=>({...t,sourceId:"bcf",globalId:d.globalId}))};
  });
  const revision={current:doc.ifcSchema+" · "+doc.model.sha256.slice(0,12),baseline:null};
  return reconcile({context:{project:doc.project,level:chosen.length===1?drawing[0].key.level:"Selected model storeys"},
    sources,revision,drawing,current:[],previous:[],specification:[],issues:[{code:"model-evidence-only",
      message:"IFC identity and model claims retained. Independent door schedule, specification, priced scope and technical approval outstanding."}]});
}

export async function verifyIfcBytes(doc, bytes) {
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),
    b=>b.toString(16).padStart(2,"0")).join("");
  if (digest !== doc.model.sha256) throw Error("The IFC file differs from the receipt’s SHA-256.");
  const expected = new Map(doc.doors.map(d=>[d.step,d.globalId]));
  const pattern = /^[ \t]*#(\d+)\s*=\s*IFCDOOR(?:STANDARDCASE|ELEMENTEDCASE)?\s*\(\s*'([0-3][0-9A-Za-z_$]{21})'/gim;
  let count=0, matches=0;
  for(const m of new TextDecoder("latin1").decode(bytes).matchAll(pattern)){
    count++;const index=Number(m[1]);
    if(expected.get(index)===m[2]){matches++;expected.delete(index);}
  }
  return {sha256:digest,linesScanned:count,matched:matches,complete:!expected.size&&count===matches};
}
