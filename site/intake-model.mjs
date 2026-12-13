// Data comparison only. Every match retains its original document locator.
const markPattern = /^(?:D|DR)[-_.]?(?:[A-Z]{1,3}[-_.])?\d{1,4}(?:[-_.][A-Z\d]{1,4}|[A-Z])?$/i;
export function doorMark(value) {
  const label = String(value ?? "").trim().toUpperCase();
  return markPattern.test(label) ? label : null;
}
// A mark such as 01.12 or 101A may also denote a room. Only a worksheet
// identity can introduce it. Never run this as an unscoped drawing search.
export function scheduleMark(value) {
  const label = String(value ?? "").trim().toUpperCase();
  if (doorMark(label)) return label;
  if (!/^(?=.{1,32}$)(?=.*[0-9])[A-Z0-9]+(?:[-_.][A-Z0-9]+)*$/.test(label)) return null;
  if (/^(?:FD\d+S?|EI?\d+|\d+(?:\.\d+)?(?:MM|CM|DB|KG)|\d{4}-\d{2}-\d{2})$/.test(label)) return null;
  return label;
}
export function openingRegister(rows) {
  const keys = new Set(), labels = new Set();
  for (const row of rows) {
    const cells = row.values;
    if (cells.mark?.formula || cells.project?.formula || cells.level?.formula) continue;
    if (!worksheetScopeMatches(row.key,cells) || scheduleMark(cells.mark?.value)!==row.key.mark) continue;
    keys.add(composite(row.key));
    labels.add(row.key.mark);
  }
  const registered = (scope, mark) => keys.has(composite({...scope,mark}));
  // A cross-scope hit can explain an exclusion. Only the scoped lookup can join evidence.
  registered.hasLabel = mark => labels.has(mark);
  return registered;
}
// A compressed IFC GlobalId is case-sensitive. Authoring names can repeat within a floor.
export const isIfcMark = value => typeof value === "string" && /^IFC:[0-3][0-9A-Za-z_$]{21}$/.test(value);
export const intakeMark = value => isIfcMark(value) ? value : doorMark(value);
export const checkedFields = ["fire", "acoustic", "width", "height", "finish", "evidence"];
export const optionalFields = ["smoke","wallThickness","supplyScope","glazing","visionPanel","hardwareSet","handing","requestedDelivery"];
export const fieldTitles = {mark:"Door mark",location:"Location",quantity:"Quantity",fire:"Fire rating",acoustic:"Acoustic rating",
  width:"Width",height:"Height",finish:"Finish",evidence:"Evidence ref.",project:"Project",level:"Level",smoke:"Smoke rating",
  wallThickness:"Wall thickness",supplyScope:"Supply scope",glazing:"Glazing",visionPanel:"Vision panel",
  hardwareSet:"Hardware set",handing:"Handing",requestedDelivery:"Requested delivery date"};
const normal = value => String(value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
export function worksheetScopeMatches(key, cells) {
  return ["project","level"].every(field => {
    const explicit = normal(cells[field]?.value);
    return !explicit || explicit === normal(key[field]);
  });
}
const composite = key => JSON.stringify([normal(key.project), normal(key.level), key.mark]);
export const scopeKey = (context, mark) => ({project:context.project.trim(), level:context.level.trim(), mark});

function calendarDate(year,month,day) {
  const dt=new Date(Date.UTC(year,month-1,day));
  return year>=1900 && year<=9999 && dt.getUTCFullYear()===year && dt.getUTCMonth()+1===month &&
    dt.getUTCDate()===day ? dt.toISOString().slice(0,10) : null;
}
export function deliveryDate(value, excelSystem) {
  const text=normal(value);
  const iso=text.match(/^(\d{4})-(\d{2})-(\d{2})(?:t00:00:00(?:\.0+)?z?)?$/);
  if(iso)return calendarDate(+iso[1],+iso[2],+iso[3]);
  const uk=text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if(uk)return calendarDate(+uk[3],+uk[2],+uk[1]);
  if(excelSystem && /^\d{1,7}$/.test(text)) {
    const n=Number(text);
    if(n<0 || (excelSystem==="1900" && (n===0 || n===60))) return null;
    const epoch=excelSystem==="1904" ? Date.UTC(1904,0,1) : Date.UTC(1899,11,n<60 ? 31 : 30);
    const dt=new Date(epoch+n*86400000);
    return dt.getUTCFullYear()<=9999 ? dt.toISOString().slice(0,10):null;
  }
  return null;
}
function fieldValue(field, value, cell) {
  const text = normal(value);
  if (field === "fire") return text.replace(/\s/g, "");
  if (field === "smoke") return text.replace(/^s[\s_-]*(a|200)$/,"s$1");
  if (field === "wallThickness") {
    const number=text.match(/^(\d+(?:\.\d+)?)\s*(mm|cm|m)?$/);
    if(number) return String(Math.round(Number(number[1])*({mm:1,cm:10,m:1000}[number[2]??cell?.headerUnit??"mm"])*1000000)/1000000);
  }
  if(field==="requestedDelivery") return deliveryDate(text,cell?.excelDateSystem)??text;
  if(field==="handing") {
    if(/^(?:lh|left[ -]hand(?:ed)?)$/.test(text))return "lh";
    if(/^(?:rh|right[ -]hand(?:ed)?)$/.test(text))return "rh";
  }
  if (["width","height","acoustic"].includes(field)) {
    const pattern = field === "acoustic" ? /^(\d+(?:\.\d+)?)\s*(?:db)?$/ : /^(\d+(?:\.\d+)?)\s*(?:mm)?$/;
    const number = text.match(pattern);
    return number ? String(Number(number[1])) : text;
  }
  return text;
}

export function parseSpec(text, context, sourceId = "spec", registered = () => false) {
  const records = [], issues = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  if (lines.length > 12000) throw Error("The specification exceeds the 12,000-line limit.");
  let scope = {...context};
  for (const [i, raw] of lines.entries()) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const header = trimmed.match(/^(project|level)\s*:\s*(.{1,120})$/i);
    if (header) { scope = {...scope, [header[1].toLowerCase()]: header[2].trim()}; continue; }
    const tagged = trimmed.match(/^([^:\s]+)\s*:\s*(.+)$/);
    const mark = tagged && scheduleMark(tagged[1]);
    if (!mark || (!doorMark(mark) && !registered(scope,mark))) {
      issues.push({code:"unassigned-spec-line",message:"Specification line " + (i+1) + " has no supported opening mark in this scope."}); continue;
    }
    const values = {}, notes = [];
    for (const part of tagged[2].split(";")) {
      const clause = part.trim().replace(/\.$/, "");
      if (!clause) continue;
      const match = clause.match(/^(fire|acoustic|width|height|finish|evidence|quantity|smoke(?: rating| classification)?|wall thickness|supply scope|glazing|vision panel|hardware set|ironmongery set|handing|requested delivery(?: date)?|delivery date)\s*(?::|=|\s)\s*(.+)$/i);
      if (!match) { notes.push("Unrecognised clause: " + clause); continue; }
      const label=match[1].toLowerCase();
      const field={"smoke rating":"smoke","smoke classification":"smoke","wall thickness":"wallThickness",
        "supply scope":"supplyScope","vision panel":"visionPanel","hardware set":"hardwareSet","ironmongery set":"hardwareSet",
        "requested delivery":"requestedDelivery","requested delivery date":"requestedDelivery","delivery date":"requestedDelivery"}[label]??label;
      const value = match[2].trim();
      if (Object.hasOwn(values, field)) { notes.push("Repeated " + field + " clause."); continue; }
      values[field] = value;
    }
    records.push({key:scopeKey(scope,mark),sourceId,line:i+1,text:raw,values,notes});
  }
  if (!records.length) issues.push({code:"empty-specification",message:"The specification contains no supported door-marked lines."});
  return {records,issues};
}

export function reconcile({context,sources,drawing,current,previous,specification,revision,issues=[],drawingPages=[]}) {
  const grouped = new Map();
  function add(kind, entries) {
    for (const entry of entries) {
      const id = composite(entry.key);
      if (!grouped.has(id)) grouped.set(id,{key:{...entry.key},drawing:[],schedule:[],previousSchedule:[],specification:[],issues:[],changes:[]});
      const {key,...evidence} = entry;
      grouped.get(id)[kind].push(evidence);
    }
  }
  add("drawing",drawing); add("schedule",current); add("specification",specification); add("previousSchedule",previous);
  for (const row of grouped.values()) {
    const flag = (code,message,field) => row.issues.push({code,message,...(field ? {field} : {})});
    for (const [kind,label] of [["drawing","drawing mark"],["schedule","current schedule row"],["specification","specification line"]]) {
      if (!row[kind].length) flag("missing-"+kind,"Missing " + label + ".");
      if (row[kind].length > 1) flag("duplicate-"+kind, row[kind].length + " matching " + label + " records need review.");
    }
    if (row.previousSchedule.length > 1) flag("duplicate-baseline","Multiple baseline rows use this opening key.");
    if (!intakeMark(row.key.mark)) {
      flag("schedule-defined-mark", "Confirm this worksheet-defined mark against the plan. Room labels and dimensions can use the same text.", "mark");
    }
    if (row.drawing.some(item=>item.method==="OCR")) flag("unverified-ocr","OCR label needs human verification against the source scan.");
    for (const evidence of row.drawing) {
      for (const topic of evidence.coordination ?? []) {
        flag("coordination-topic","BCF review (" + topic.status + "): " + topic.title + ". Check the selected component before specification.");
      }
    }
    const scheduled = row.schedule[0]?.values, specified = row.specification[0]?.values;
    if (row.schedule.length === 1) {
      for (const [field, cell] of Object.entries(scheduled)) {
        if (cell.formula) flag("formula-cell",cell.cell + " contains a formula and requires review.",field);
      }
      if (fieldValue("quantity",scheduled.quantity?.value) !== "1") {
        flag("opening-quantity","A mark identifies one opening. Review missing or grouped quantities.","quantity");
      }
    }
    if (row.specification.some(entry => entry.notes?.length)) flag("unparsed-specification","One or more specification clauses need manual interpretation.");
    if (row.schedule.length === 1 && row.specification.length === 1) {
      if (specified.quantity!==undefined && fieldValue("quantity",specified.quantity)!==fieldValue("quantity",scheduled.quantity?.value)) {
        flag("source-conflict","Schedule and specification disagree on quantity.","quantity");
      }
      for (const field of [...checkedFields,...optionalFields]) {
        const a = fieldValue(field, scheduled[field]?.value,scheduled[field]), b = fieldValue(field,specified[field]);
        const label=optionalFields.includes(field)?fieldTitles[field].toLowerCase():field;
        if(optionalFields.includes(field) && !a && !b) continue;
        if (!a || !b) { flag("missing-field","Missing " + label + " in the schedule or specification.",field); continue; }
        if (a !== b) flag("source-conflict","Schedule and specification disagree on " + label + ".",field);
        if ([a,b].some(value=>/^(?:tbc|tbd|unknown|pending|unspecified|to be confirmed)$/.test(value))) {
          flag("unresolved-value","The "+label+" requires clarification.",field);
        }
        if(field==="requestedDelivery" && (!deliveryDate(scheduled[field].value,scheduled[field].excelDateSystem) || !deliveryDate(specified[field]))) {
          flag("unrecognised-value","Requested delivery requires an explicit calendar date.",field);
        }
        if(field==="smoke" && !/^(?:s|sa|s200|none|no smoke requirement)$/.test(a)) {
          flag("unrecognised-value","Smoke notation requires human interpretation.",field);
        }
        if (field === "fire" && !/^fd(?:30|60|90|120)s?$/.test(a)) flag("unrecognised-fire","Fire notation requires human interpretation.",field);
        if (["width","height","acoustic","wallThickness"].includes(field) && (!/^\d+(?:\.\d+)?$/.test(a) || Number(a)<=0)) {
          flag("unrecognised-value","Use an explicit positive " + (field === "acoustic" ? "dB" : "millimetre") + " value.",field);
        }
      }
    }
    if (revision.baseline) {
      if (row.schedule.length === 1 && !row.previousSchedule.length) row.changes.push({field:"opening",from:null,to:"added"});
      if (row.previousSchedule.length === 1 && !row.schedule.length) row.changes.push({field:"opening",from:"present",to:null});
      if (row.previousSchedule.length === 1 && row.schedule.length === 1) {
        const old = row.previousSchedule[0].values;
        for (const field of ["quantity","location",...checkedFields,...optionalFields]) {
          const a = old[field]?.value ?? "", b = scheduled[field]?.value ?? "";
          if (fieldValue(field,a,old[field]) !== fieldValue(field,b,scheduled[field])) row.changes.push({field,from:a,to:b});
        }
      }
    }
    row.status = row.issues.length ? "held" : "aligned";
  }
  const records = [...grouped.values()].sort((a,b)=>composite(a.key).localeCompare(composite(b.key),"en",{numeric:true}));
  return {schema:"leafline.intake.v1",reconciliationVersion:"2.8",project:context.project,level:context.level,revision,sources,records,
    drawingPages,packIssues:issues,approval:{pricing:false,production:false}};
}
