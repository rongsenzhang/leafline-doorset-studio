import {doorMark,scopeKey} from "./intake-model.mjs";

// Packed path opcodes are pinned to Mozilla PDF.js 6.5.438 DrawOPS. The
// display-list ordinal identifies this reader's operator, not a CAD entity ID.
async function vectorEvidence(page, viewport, pdf) {
  const ops=await page.getOperatorList(), names=pdf.OPS;
  const summary={page:page.pageNumber,paths:0,lines:0,cubicCurves:0,quadraticCurves:0,skippedGroups:0,
    coordinateUnit:"PDF viewport points",candidateLimitReached:false};
  const curves=[],stack=[];
  let transform=viewport.transform, nested=0;
  if (ops.fnArray.length>180000) throw Error("A PDF page exceeds the vector-operator limit.");
  for (let i=0;i<ops.fnArray.length;i++) {
    const op=ops.fnArray[i],args=ops.argsArray[i];
    if (op===names.paintFormXObjectBegin || op===names.beginGroup) {nested++;summary.skippedGroups++;continue;}
    if (op===names.paintFormXObjectEnd || op===names.endGroup) {nested=Math.max(0,nested-1);continue;}
    if (nested) continue;
    if (op===names.save) {stack.push(transform);continue;}
    if (op===names.restore) {transform=stack.pop()??viewport.transform;continue;}
    if (op===names.transform) {transform=pdf.Util.transform(transform,args);continue;}
    if (op!==names.constructPath || !args?.[2] || args[0]===names.endPath) continue;
    const data=args[1]?.[0], bounds=args[2];
    if (!ArrayBuffer.isView(data) || bounds.length!==4) continue;
    const counts=[0,0,0,0,0],lengths=[2,2,6,4,0];
    let pos=0;
    while (pos<data.length) {
      const code=data[pos++];
      if (!Number.isInteger(code) || code<0 || code>=lengths.length || pos+lengths[code]>data.length) {
        throw Error("Unknown PDF.js packed path format.");
      }
      counts[code]++;pos+=lengths[code];
    }
    summary.paths++;summary.lines+=counts[1];summary.cubicCurves+=counts[2];summary.quadraticCurves+=counts[3];
    if (!counts[2]) continue;
    if (curves.length>=2500) {summary.candidateLimitReached=true;continue;}
    const [a,b,c,d,e,f]=transform;
    const points=[bounds[0],bounds[2]].flatMap(x=>[bounds[1],bounds[3]].map(y=>[a*x+c*y+e,b*x+d*y+f]));
    const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
    const x=Math.min(...xs),y=Math.min(...ys);
    curves.push({operator:i+1,x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y,cubicCurves:counts[2]});
  }
  return {summary,curves};
}

function nearCurves(mark,paths) {
  const cx=mark.x+mark.width/2,cy=mark.y+mark.height/2;
  const near=[];
  for(const path of paths) {
    const dx=Math.max(0,path.x-cx,cx-(path.x+path.width)),dy=Math.max(0,path.y-cy,cy-(path.y+path.height));
    const distance=Math.hypot(dx,dy);
    if(distance<=48) near.push({...path,distancePoints:Math.round(distance*100)/100});
  }
  return near.sort((a,b)=>a.distancePoints-b.distancePoints || a.operator-b.operator).slice(0,3);
}

export async function readPdf(bytes,context) {
  if (bytes.byteLength > 16*1024*1024) throw Error("Choose a PDF under 16 MiB.");
  const pdf = await import("./intake-vendor/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL("./intake-vendor/pdf.worker.mjs",import.meta.url).href;
  const loading = pdf.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useWasm:false,
    enableXfa:false,disableFontFace:true,useSystemFonts:true,useWorkerFetch:false,stopAtErrors:true});
  let document;
  try {
    document = await loading.promise;
    if (document.numPages > 20) throw Error("The drawing exceeds the 20-page limit.");
    const records=[],issues=[],pages=[];
    let items = 0;
    for (let n=1;n<=document.numPages;n++) {
      const page = await document.getPage(n), viewport = page.getViewport({scale:1});
      const content = await page.getTextContent();
      const {summary,curves}=await vectorEvidence(page,viewport,pdf);
      pages.push(summary);
      items += content.items.length;
      if (items > 80000) throw Error("The drawing exceeds the text-item limit.");
      const scope = {...context};
      const scopeValues = {project:new Set(),level:new Set()};
      for (const item of content.items) {
        const header = item.str?.trim().match(/^(project|level)\s*:\s*(.{1,120})$/i);
        if (header) scopeValues[header[1].toLowerCase()].add(header[2].trim());
      }
      for (const field of ["project","level"]) {
        const vals = [...scopeValues[field]];
        if (vals.length>1) throw Error("PDF page "+n+" names multiple "+field+" values. Split the drawing by scope.");
        if (vals.length) scope[field]=vals[0];
      }
      const before = records.length;
      for (const item of content.items) {
        const mark = doorMark(item.str);
        if (!mark) continue;
        const matrix = pdf.Util.transform(viewport.transform,item.transform);
        const [a,b,c,d,ox,oy] = matrix, advance = Math.max(1,Math.hypot(a,b));
        const style = content.styles[item.fontName] ?? {};
        const top = Number.isFinite(style.ascent) ? style.ascent : 0.85;
        const bottom = Number.isFinite(style.descent) ? style.descent : -0.2;
        const w = item.width * Math.hypot(viewport.transform[0],viewport.transform[1]);
        const corners = [top,bottom].flatMap(v=>[0,w].map(u=>[ox+c*v+a/advance*u,oy+d*v+b/advance*u]));
        const xs=corners.map(p=>p[0]),ys=corners.map(p=>p[1]);
        const x=Math.min(...xs), y=Math.min(...ys);
        records.push({key:scopeKey(scope,mark),sourceId:"drawing",page:n,text:item.str,x,y,
          width:Math.max(...xs)-x,height:Math.max(...ys)-y,pageWidth:viewport.width,pageHeight:viewport.height,
          locator:"PDF page "+n+" · standalone text label",coordinateUnit:"PDF points at viewport scale 1"});
      }
      if (records.length===before) issues.push({code:"no-page-labels",message:"PDF page "+n+" contains no supported standalone door labels. Review the drawing or supply an OCR receipt."});
      for(let index=before;index<records.length;index++) records[index].nearbyCurveCandidates=nearCurves(records[index],curves);
    }
    return {records,issues,pages,document,dispose:() => loading.destroy(),format:"PDF"};
  } catch (error) {
    await loading.destroy();
    throw error;
  }
}

export function readAdapter(text,context) {
  const doc = JSON.parse(text), src=doc?.source;
  if (doc.schema!=="leafline.drawing-marks.v1" || !src || !["DXF","IFC","OCR"].includes(src.format) ||
      typeof src.name!=="string" || !src.name.trim() || !/^[a-f0-9]{64}$/i.test(src.sha256) ||
      !Array.isArray(doc.marks) || doc.marks.length>10000) throw Error("Unsupported drawing receipt. Use a leafline.drawing-marks.v1 export.");
  const records=[], issues=[];
  for (const [index, item] of doc.marks.entries()) {
    const mark = doorMark(item?.mark);
    if (!mark || !item.locator || typeof item.locator!=="string" || item.locator.length>1000 ||
       !(typeof item.entityId==="string" && item.entityId || Number.isInteger(item.page) && item.page>0)) {
      issues.push({code:"invalid-adapter-mark",message:"Check drawing receipt record "+(index+1)+" and its source locator."});
      continue;
    }
    const project=item.project ?? context.project, level=item.level ?? context.level;
    if (![project,level].every(v=>typeof v==="string" && v.trim() && v.length<=120)) throw Error("A drawing receipt has an invalid project or level.");
    const evidence={key:scopeKey({project,level},mark),sourceId:"drawing",text:item.mark,locator:item.locator};
    evidence.method=src.format;
    if (typeof item.entityId==="string") evidence.entityId=item.entityId;
    if (Number.isInteger(item.page)) evidence.page=item.page;
    const coords=["x","y","width","height","pageWidth","pageHeight"];
    if (coords.some(k=>item[k]!==undefined)) {
      if (!coords.every(k=>Number.isFinite(item[k]) && item[k]>=0) || !item.pageWidth || !item.pageHeight ||
          item.x+item.width>item.pageWidth+1 || item.y+item.height>item.pageHeight+1) throw Error("A drawing receipt has an invalid coordinate frame.");
      for (const k of coords) evidence[k]=item[k];
      evidence.coordinateUnit=src.format==="OCR" ? "Image pixels" : "Adapter display units";
    }
    records.push(evidence);
  }
  for (const warning of doc.warnings ?? []) {
    if (typeof warning==="string") issues.push({code:"adapter-warning",message:warning.slice(0,1000)});
  }
  if (!records.length) issues.push({code:"empty-drawing",message:"The drawing receipt contains no supported opening records."});
  return {records,issues,format:src.format,original:{name:src.name,sha256:src.sha256,format:src.format}};
}
