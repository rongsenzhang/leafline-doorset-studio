// Portable OOXML review export. The BOM, evidence and unresolved issues share trace IDs.
import {zipSync,strToU8} from "./intake-vendor/fflate.mjs";

const mainNS="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relNS="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageNS="http://schemas.openxmlformats.org/package/2006/relationships";
const header='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const escapeXml=value=>String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[c]);
function cell(ref,value,style) {
  if(value==null)return "";
  if(typeof value==="number")return '<c r="'+ref+'" s="'+style+'"><v>'+value+'</v></c>';
  if(typeof value==="boolean")return '<c r="'+ref+'" t="b" s="'+style+'"><v>'+Number(value)+'</v></c>';
  if(String(value).length>32767)throw Error("A cell exceeds Excel’s text limit. Use the JSON export for this handover.");
  return '<c r="'+ref+'" t="inlineStr" s="'+style+'"><is><t xml:space="preserve">'+escapeXml(value)+'</t></is></c>';
}
function sheet(rows,widths) {
  if(rows.length>1048576)throw Error("This handover exceeds Excel’s row limit. Use the JSON export.");
  const cols=widths.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join("");
  const data=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>cell(String.fromCharCode(65+j)+(i+1),v,i===0?1:0)).join("")+'</row>').join("");
  return header+'<worksheet xmlns="'+mainNS+'"><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+data+'</sheetData><autoFilter ref="A1:'+String.fromCharCode(64+widths.length)+rows.length+'"/></worksheet>';
}
export function reviewWorkbook(bom) {
  const review=[["Trace ID","Project","Floor","Opening","Review category","Opening quantity","Nominal width (mm)","Nominal height (mm)","Dimension basis","Component SKU","Component quantity","Machining size","Unit allowance (GBP)","Rate ID","Production released"]];
  const evidence=[["Trace ID","Source ID","Document","Location","SHA-256","Source link or path"]];
  const issues=[["Trace ID","Outstanding finding"]];
  const seen=new Set();
  for(const line of bom.lines) {
    review.push([line.traceId,line.project,line.level,line.opening,line.category,line.openingQuantity,line.nominalWidthMm,line.nominalHeightMm,line.dimensionBasis,line.componentSKU,line.componentQuantity,line.manufacturingDimensions,line.budgetUnitAllowanceGBP,line.rateId,line.productionReleased]);
    if(seen.has(line.traceId))continue;
    seen.add(line.traceId);
    for(const source of line.sourceRefs)evidence.push([line.traceId,source.id,source.title,source.locator,source.sha256,source.href]);
    for(const finding of line.unresolved)issues.push([line.traceId,finding]);
  }
  const sections=[
    ["Review BOM",review,[31,26,22,14,40,20,22,22,36,19,22,20,25,22,24]],
    ["Opening evidence",evidence,[31,28,46,68,70,95]],
    ["Outstanding findings",issues,[31,112]],
  ];
  const parts={};
  function put(path,xml){parts[path]=strToU8(xml);}
  function relationships(rows){return header+'<Relationships xmlns="'+packageNS+'">'+rows.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+relNS+'/'+type+'" Target="'+target+'"/>').join("")+'</Relationships>';}
  put("_rels/.rels",relationships([["rId1","officeDocument","xl/workbook.xml"]]));
  put("[Content_Types].xml",header+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+[["workbook","sheet.main"],["styles","styles"],...sections.map((_,i)=>["worksheets/sheet"+(i+1),"worksheet"])].map(([name,type])=>'<Override PartName="/xl/'+name+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+type+'+xml"/>').join("")+'</Types>');
  put("xl/workbook.xml",header+'<workbook xmlns="'+mainNS+'" xmlns:r="'+relNS+'"><sheets>'+sections.map(([name],i)=>'<sheet name="'+name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+'</sheets></workbook>');
  put("xl/_rels/workbook.xml.rels",relationships([...sections.map((_,i)=>["rId"+(i+1),"worksheet","worksheets/sheet"+(i+1)+".xml"]),["rId4","styles","styles.xml"]]));
  put("xl/styles.xml",header+'<styleSheet xmlns="'+mainNS+'"><fonts count="2"><font><sz val="10"/><name val="Helvetica Neue"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Helvetica Neue"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF373A39"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFill="1" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>');
  sections.forEach(([,rows,widths],i)=>put("xl/worksheets/sheet"+(i+1)+".xml",sheet(rows,widths)));
  return zipSync(parts,{level:4});
}
