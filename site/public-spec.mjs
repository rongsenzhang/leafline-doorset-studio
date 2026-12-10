const entries = [
  ["clearWidth", "Effective clear width", "effectiveClearWidthMm", 1],
  ["durability", "Mechanical durability class", "mechanicalDurabilityClass", 2],
  ["strength", "Mechanical strength class", "mechanicalStrengthClass", 3],
  ["vision", "Vision panel", "visionPanelEntry", 4],
  ["ironmongery", "Ironmongery set", "ironmongerySetCode", null],
];

export function fieldsFor(data, type) {
  const row = data.rows.find(r => r.typeCode === type);
  if (!row) throw Error("Choose an observed DfE type.");
  return entries.map(([id,label,key,note]) => ({
    id, label, value:row[key], display: String(row[key]) + (id === "clearWidth" ? " mm" : ""),
    source:row.refs[id],footnote:data.footnotes.find(f => f.id === note) ?? null,
  }));
}

export function compareProject(row, model, mark) {
  const line = model.initial.lines.find(r => r.id === mark);
  const source = model.initial.sources.find(r => r.id === "schedule-b-" + mark);
  if (!line || !source) throw Error("The requested West Wing opening is unavailable.");
  return {scope:"project-opening", project:"West Wing", revision:"B", location:line.location,
    mark,projectSource:source.href,typeCode:row.typeCode,matchingCharacters:row.typeCode === mark,
    approvedTypeMapping:null,assignedProjectFields:[],pricingAuthority:false,productionAuthority:false};
}

function cellText(items, box, pageHeight) {
  const [left,top,right,bottom] = box;
  return items.filter(item => item.str?.trim()).filter(item => {
    const x=item.transform[4]+0.2, y=pageHeight-item.transform[5];
    return x >= left && x < right && y >= top && y < bottom;
  }).map(item => item.str.trim()).join(" ").replace(/\s+/g," ");
}

export async function verifyOriginal(file, data) {
  if (file.size !== data.bytes) throw Error("The size differs from the recorded DfE edition. Choose the linked C01 PDF.");
  const bytes = await file.arrayBuffer();
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), n => n.toString(16).padStart(2,"0")).join("");
  if (hash !== data.sha256) throw Error("The file fingerprint differs from the recorded DfE edition.");
  const pdf = await import("./intake-vendor/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc = new URL("./intake-vendor/pdf.worker.mjs",import.meta.url).href;
  const task = pdf.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useWorkerFetch:false,useWasm:false,disableFontFace:true,enableXfa:false,stopAtErrors:true});
  try {
    const doc = await task.promise;
    if (doc.numPages !== data.pageCount) throw Error("Unexpected PDF page count.");
    const p = await doc.getPage(128);
    const {items} = await p.getTextContent();
    for (const row of data.rows) {
      const fields = fieldsFor(data,row.typeCode);
      const sourceType = cellText(items,row.refs.type.boxPt,p.view[3]).replace(/\s/g,"");
      if (sourceType !== row.typeCode + row.typeFootnote) throw Error("The PDF type or superscript differs.");
      for (const field of fields) {
        if (cellText(items,field.source.boxPt,p.view[3]) !== String(field.value)) throw Error("A PDF value differs in " + field.label + ".");
      }
      if (cellText(items,row.refs.closerNote.boxPt,p.view[3]) !== row.closerNote) throw Error("A PDF closer note differs.");
    }
    return {sha256:hash,verifiedRows:data.rows.length,fieldsPerRow:7,page:128};
  } finally {
    await task.destroy();
  }
}
