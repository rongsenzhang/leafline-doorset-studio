import {unzipSync} from "./intake-vendor/fflate.mjs";
import {scheduleMark,scopeKey} from "./intake-model.mjs";
const MiB = 1024 * 1024;
const headers = {
  mark:["mark","door","doorid","doormark","doornumber","opening","openingid","id"],location:["location","room","description"],
  fire:["fire","firerating","firerequirement"],acoustic:["acoustic","acousticdb","acousticrating","acousticratingdb"],
  width:["width","widthmm"],height:["height","heightmm"],quantity:["quantity","qty"],finish:["finish"],
  evidence:["evidence","evidenceref","evidencereference"],project:["project","projectid"],level:["level","floor","storey"],
  smoke:["smoke","smokerating","smokeclassification"],wallThickness:["wallthickness","wallthicknessmm","wallthicknesscm","wallthicknessm"],
  supplyScope:["supplyscope","scopeofsupply"],glazing:["glazing","glazingtype"],visionPanel:["visionpanel","visionpaneltype"],
  hardwareSet:["hardwareset","ironmongeryset"],handing:["handing","doorhanding"],
  requestedDelivery:["requesteddeliverydate","requesteddelivery","deliverydate","requireddeliverydate"],
};
const normalized = value => String(value).trim().toLowerCase().replace(/[^a-z0-9]/g,"");
const aliases = new Map(Object.entries(headers).flatMap(([field,names])=>names.map(name=>[name,field])));
const descendants = (node,name) => Array.from(node.getElementsByTagNameNS("*",name));
function xml(bytes,label) {
  if (!bytes) throw Error("Missing workbook part: " + label);
  const utf16 = bytes[0]===255 && bytes[1]===254 ? "utf-16le" : bytes[0]===254 && bytes[1]===255 ? "utf-16be" : "utf-8";
  const text = new TextDecoder(utf16,{fatal:true}).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("Unsupported XML declarations in the workbook.");
  const doc = new DOMParser().parseFromString(text,"application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw Error("Malformed workbook XML: " + label);
  return doc;
}
function texts(node) { return descendants(node,"t").map(t=>t.textContent).join(""); }

export function readWorkbook(buffer) {
  if (buffer.byteLength > 8*MiB) throw Error("Choose an XLSX under 8 MiB.");
  let total = 0, entries = 0;
  const selectedParts = new Set();
  const content = unzipSync(new Uint8Array(buffer),{filter(file) {
    if (++entries > 1500) throw Error("Too many ZIP entries in the workbook.");
    if (!/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(file.name)) return false;
    if (selectedParts.has(file.name)) throw Error("Duplicate XML part in the workbook.");
    selectedParts.add(file.name);
    total += file.originalSize;
    if (file.originalSize > 9*MiB || total > 25*MiB) throw Error("Workbook text exceeds the decompression limit.");
    return true;
  }});
  const wb = xml(content["xl/workbook.xml"],"workbook"), rels = xml(content["xl/_rels/workbook.xml.rels"],"workbook relationships");
  const shared = content["xl/sharedStrings.xml"] ? descendants(xml(content["xl/sharedStrings.xml"],"shared strings"),"si").map(texts) : [];
  const targets = new Map(descendants(rels,"Relationship").filter(rel=>
    /\/worksheet$/.test(rel.getAttribute("Type")) && rel.getAttribute("TargetMode") !== "External"
  ).map(rel=>{
    const target = rel.getAttribute("Target");
    const path = new URL(target,"https://workbook.invalid/xl/workbook.xml");
    return [rel.getAttribute("Id"),path.origin === "https://workbook.invalid" ? decodeURIComponent(path.pathname.slice(1)) : null];
  }));
  const sheets = new Map();
  for (const sheet of descendants(wb,"sheet")) {
    const id = sheet.getAttribute("r:id") || [...sheet.attributes].find(a=>a.localName==="id")?.value;
    const name = sheet.getAttribute("name"), part = targets.get(id);
    if (name && part && content[part]) {
      if (sheets.has(name)) throw Error("Duplicate worksheet name in the workbook.");
      sheets.set(name,part);
    }
  }
  if (!sheets.size || sheets.size > 30) throw Error("Expected one to thirty worksheet tabs in the XLSX.");
  const excelDateSystem=["1","true"].includes(descendants(wb,"workbookPr")[0]?.getAttribute("date1904")) ? "1904":"1900";
  return {names:[...sheets.keys()], sheets, shared, content,excelDateSystem};
}

export function readSheet(workbook, name, context, sourceId) {
  const path = workbook.sheets.get(name);
  if (!path) throw Error("Selected worksheet is missing.");
  const allRows = descendants(xml(workbook.content[path],name),"row");
  if (allRows.length > 5000) throw Error("The worksheet exceeds the 5,000-row limit.");
  const records=[], issues=[];
  const seenRows = new Set();
  let columns, wallHeaderUnit, scoped = {...context};
  for (const row of allRows) {
    const cells = new Map();
    const number = Number(row.getAttribute("r"));
    if (!Number.isSafeInteger(number) || number < 1) throw Error("Worksheet row has an invalid source address.");
    if (seenRows.has(number)) throw Error("Duplicate worksheet row address.");
    seenRows.add(number);
    for (const cell of descendants(row,"c")) {
      const ref = cell.getAttribute("r")?.match(/^([A-Z]{1,3})(\d+)$/);
      if (!ref || Number(ref[2]) !== number) throw Error("Invalid source cell address.");
      if (cells.has(ref[1])) throw Error("Duplicate value at source cell "+ref[0]+".");
      const type = cell.getAttribute("t"), v = descendants(cell,"v")[0]?.textContent ?? "";
      if (type === "s" && (!/^\d+$/.test(v) || Number(v)>=workbook.shared.length)) throw Error("Invalid shared string index.");
      const value = type==="s" ? workbook.shared[Number(v)] : type==="inlineStr" ? texts(cell) : v;
      if (value.length > 20000) throw Error("A worksheet cell exceeds the supported size.");
      cells.set(ref[1],{cell:ref[0],value,numeric:!type || type==="n",...(descendants(cell,"f").length ? {formula:true} : {})});
    }
    if (!columns) {
      const mapped = [...cells].map(([col,cell])=>[aliases.get(normalized(cell.value)),col]).filter(([key])=>key);
      if (mapped.some(([field])=>field==="mark") && mapped.length>=2) {
        columns = Object.fromEntries(mapped);
        if (Object.keys(columns).length !== mapped.length) throw Error("Duplicate schedule headers on row " + number + ".");
        if(columns.wallThickness) wallHeaderUnit=normalized(cells.get(columns.wallThickness).value).match(/^wallthickness(mm|cm|m)$/)?.[1];
      } else {
        for (const cell of cells.values()) {
          const scope = cell.value.match(/^(Project|Level)\s*:\s*(.{1,120})$/i);
          if (scope) scoped[scope[1].toLowerCase()] = scope[2].trim();
        }
      }
      continue;
    }
    if (![...cells.values()].some(c=>String(c.value).trim())) continue;
    const values = Object.fromEntries(Object.entries(columns).map(([key,col])=>{
      const {numeric,...evidence}=cells.get(col) ?? {cell:col+number,value:""};
      if(key==="requestedDelivery" && numeric && /^\d{1,7}$/.test(evidence.value)) evidence.excelDateSystem=workbook.excelDateSystem;
      if(key==="wallThickness" && wallHeaderUnit) evidence.headerUnit=wallHeaderUnit;
      return [key,evidence];
    }));
    const mark = scheduleMark(values.mark.value);
    if (!mark) { issues.push({code:"unassigned-schedule-row",message:name+"!"+values.mark.cell+" has no supported door mark."}); continue; }
    const project = values.project?.value.trim() || scoped.project;
    const level = values.level?.value.trim() || scoped.level;
    records.push({key:scopeKey({project,level},mark),sourceId,sheet:name,row:number,values});
  }
  if (!columns) throw Error("No schedule header found on “"+name+"”. Choose a worksheet with Mark and at least one schedule field.");
  if (!records.length) issues.push({code:"empty-schedule",message:"Worksheet "+name+" contains no supported opening records."});
  return {records,issues};
}
