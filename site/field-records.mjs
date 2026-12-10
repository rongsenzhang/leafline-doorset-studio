const $=id=>document.getElementById(id);
function item(parent,text,tag="p") { const el=document.createElement(tag);el.textContent=text;parent.append(el);return el; }
async function get(path) {
  const res=await fetch("data/public-records/"+path+".json");
  if(!res.ok)throw Error("The evidence file could not be opened.");
  return res.json();
}
export function outerSize(rule,basis,width,height) {
  if(basis!=="structural")return null;
  const w=Number(width),h=Number(height);
  if(![w,h].every(Number.isFinite) || w<=rule.widthOffset+rule.widthTolerance || h<=rule.heightOffset+rule.heightTolerance)return null;
  return {width:w-rule.widthOffset,height:h-rule.heightOffset};
}
async function readOriginal(file,sources,observations) {
  if(file.size>16*1024*1024)throw Error("Select a pinned A101 original under 16 MiB.");
  const bytes=await file.arrayBuffer();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
  const edition=["permit","construction"].find(k=>sources[k].sha256===digest);
  if(!edition)throw Error("The fingerprint differs from both published A101 editions. Use the general Intake page for another project.");
  const pdf=await import("./intake-vendor/pdf.mjs");
  pdf.GlobalWorkerOptions.workerSrc=new URL("./intake-vendor/pdf.worker.mjs",import.meta.url).href;
  const job=pdf.getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useWasm:false,disableFontFace:true,useSystemFonts:true});
  try {
    const doc=await job.promise,page=await doc.getPage(1),viewport=page.getViewport({scale:1});
    const {items}=await page.getTextContent(),plan=[],schedule=[];
    for(const entry of items){
      const text=(entry.str||"").trim();
      if(!/^\d{3}$/.test(text))continue;
      const t=pdf.Util.transform(viewport.transform,entry.transform),x=t[4],y=t[5],size=Math.hypot(t[2],t[3]);
      if(x>=150 && x<=1280 && y>=65 && y<=1325 && size>=9 && size<10)plan.push(text);
      if(x>=1660 && x<=1715 && y>=1984 && y<=2022)schedule.push(text);
    }
    const known=observations[edition],same=(a,b)=>[...a].sort().join(",")===[...b].sort().join(",");
    if(!same(plan,known.marks.map(m=>m.mark)) || !same(schedule,known.scheduleIds))throw Error("This browser’s PDF readings differ from the archived result. Check the source and worksheet regions.");
    return {edition,plan,schedule};
  } finally { await job.destroy(); }
}
async function start() {
  const [data,sources,ocr]=await Promise.all([get("observations"),get("sources"),get("ocr")]);
  const marks=$("marks"),windows=$("windows");
  function drawing() {
    const key=$("issue").value,record=data[key];marks.replaceChildren();
    $("open-pdf").href=sources[key].url;
    if(key==="offices"){
      $("drawing-count").textContent="Two inset-glazed doors and one sidelight door are called out on the plan.";
      $("drawing-note").textContent="The office schedule gives the same quantities. A location and door type are available, with no shared instance ID.";
      for(const field of ["inset","sidelight"])item(marks,field+" · plan "+record.plan[field]+" / schedule "+record.schedule[field]);
      return;
    }
    $("drawing-count").textContent="Three door marks, two scheduled rows and one existing door referenced in the notes.";
    $("drawing-note").textContent="Four room numbers were excluded from door counts. The permit and construction PDFs store different rotations, with the same door identities in the inspected regions.";
    for(const row of record.marks)item(marks,row.mark+" · "+(record.scheduleIds.includes(row.mark)?"Scheduled":"Existing reference only")+" · page 1 ("+row.xy.join(", ")+")");
  }
  $("issue").onchange=drawing;drawing();
  const right=ocr.rows.filter(r=>r.equal).length;
  $("ocr-result").textContent="Raster transcription matched "+right+" of "+ocr.rows.length+" visually labelled door/room number crops across the two issues. These cover six label positions repeated in two drawings. The crops were provided to the recogniser, which measures transcription separately from locating the labels.";
  const tasks=data.operations.batches;
  for(const b of tasks)$("task").add(new Option(b.task+" · "+b.name,b.task));
  function programme(){const group=tasks.filter(b=>$("task").value==="all"||b.task===$("task").value);
    const total=f=>group.reduce((n,b)=>n+b[f],0);
    $("task-result").textContent=total("records")+" door–activity records · "+total("onTime")+" labelled on time · "+total("late")+" labelled late.";
    windows.replaceChildren();for(const b of group)item(windows,b.task+" · "+b.start+" to "+b.finish+" · XML task "+b.programmeUIDs.join(", "));
  }
  $("task").onchange=programme;programme();
  const rule=data.fitting,n=v=>Number(v.toFixed(3)).toLocaleString("en-GB",{maximumFractionDigits:3});
  function sizing(){const result=outerSize(rule,$("basis").value,$("opening-width").value,$("opening-height").value);
    $("size-result").textContent=result? n(result.width)+" × "+n(result.height)+" mm nominal. Width "+n(result.width-rule.widthTolerance)+"–"+n(result.width+rule.widthTolerance)+" mm. Height "+n(result.height-rule.heightTolerance)+"–"+n(result.height+rule.heightTolerance)+" mm.":"Outer size withheld. Confirm structural-opening dimensions in millimetres.";
    $("shipping").textContent=rule[$("leaves").value]||"Dispatch arrangement requires confirmation.";
  }
  $("size-form").addEventListener("input",sizing);$("size-form").addEventListener("submit",e=>e.preventDefault());sizing();
  let revision=0;
  $("a101-file").onchange=async e=>{
    const current=++revision,file=e.target.files[0];if(!file)return;
    $("file-status").textContent="Checking the fingerprint and reading the PDF…";
    try{
      const v=await readOriginal(file,sources,data);if(current!==revision)return;
      $("issue").value=v.edition;drawing();
      $("file-status").textContent="Original verified. Read plan "+v.plan.sort().join(", ")+" and schedule "+v.schedule.sort().join(", ")+" on this device.";
    }catch(error){if(current===revision)$("file-status").textContent=error.message;}
  };
  for(const source of Object.values(sources)){const row=item($("source-list"),"","li");const link=item(row,source.title,"a");link.href=source.url;row.append(" · "+source.attribution+" · "+source.rights);}
}
if(typeof document!=="undefined") start().catch(e=>{$("field-status").textContent=e.message;});
