import {assemblySources} from "./assembly.mjs";

const index={
  "DS-RANGE":"acoustic sound range door leaf sets",
  "AC-METRIC":"acoustic rw dnt,w descriptor noise room speech doorset",
  "IFCC-15":"certificate family core halspan strebord moralt flamebreak safehinge report fd90 FD120",
  "IFCC-REGISTER":"issuer certificate current status register",
  "ZOO-LOCK":"lock sashlock ZDL hardware CF850 FD30 FD60",
  "BLUE-SCOPE":"shadow gap frame depth wall junction Blue60 configuration",
  "BLUE-GAP":"perimeter frame wall foam packer width gap",
  "BLUE-SIGN":"signature signed declaration controlled copy applicant",
  "BLUE-VALIDITY":"expiry re-evaluation May 2027 Blue60",
  "ADB-2029":"England approved document transition BS 476 EN classification 2029 fire resistance",
};
function words(s){return [...new Set(s.toLowerCase().match(/[a-z0-9]+/g)||[])];}
export function sourceSearch(query) {
  const tokens=words(query);if(!tokens.length)return [];
  return Object.entries(index).map(([id,terms])=>{
    const source=assemblySources[id],vocabulary=new Set(words([terms,id,source.title,source.locator].join(" ")));
    return {id,source,matches:tokens.filter(t=>vocabulary.has(t))};
  }).filter(row=>row.matches.length).sort((a,b)=>b.matches.length-a.matches.length || a.id.localeCompare(b.id)).slice(0,5);
}
