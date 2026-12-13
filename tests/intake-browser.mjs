/** Exercise the real local PDF, OOXML and source-receipt readers in a browser. */
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
const require=createRequire(import.meta.url), playwright=require(process.env.PLAYWRIGHT_PATH||"playwright");
const engine=process.env.QA_BROWSER||"chromium",base=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:8000/");
const tmp=await mkdtemp(join(tmpdir(),"leafline-intake-"));
const root=fileURLToPath(new URL("../",import.meta.url));
execFileSync("python3",[join(root,"research/intake/qa_fixture.py"),tmp]);
const browser=await playwright[engine].launch({headless:true,...(process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{})});
async function exported(page) {
  const progress=page.waitForEvent("download");await page.locator("#save-intake").click();const dl=await progress;
  const parts=[];for await(const part of await dl.createReadStream())parts.push(part);
  return JSON.parse(Buffer.concat(parts).toString());
}
async function fits(page) {
  const [w,v]=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth]);
  assert(w<=v+1,"Horizontal overflow: "+w+" > "+v);
}
try {
 for(const width of [1440,390,320]) {
  const context=await browser.newContext({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600,acceptDownloads:true});
  try {
    const page=await context.newPage(), errors=[],writes=[];
    page.setDefaultTimeout(12000);
    page.on("pageerror",err=>errors.push(err.message));
    page.on("request",r=>{if(!["GET","HEAD"].includes(r.method()))writes.push(r.url());});
    await page.goto(new URL("intake.html",base).href);
    await page.getByRole("button",{name:"Open worked pack"}).click();
    await page.locator("#record").getByText("Schedule and specification disagree on fire.").waitFor();await fits(page);
    const initial=await exported(page);
    assert.equal(initial.records.length,4);assert.equal(initial.packIssues.length,0);
    const d02=initial.records.find(r=>r.key.mark==="D02");
    assert.equal(d02.status,"held");assert.equal(d02.schedule[0].values.fire.cell,"F7");
    assert.equal(d02.specification[0].line,2);assert.equal(d02.drawing[0].page,1);
    assert(Math.abs(d02.drawing[0].x-636.83)<0.05);
    assert.deepEqual(initial.drawingPages[0],{page:1,paths:47,lines:61,cubicCurves:4,quadraticCurves:0,skippedGroups:0,
      coordinateUnit:"PDF viewport points",candidateLimitReached:false});
    assert.equal(d02.drawing[0].nearbyCurveCandidates[0].operator,80);
    await page.getByText("Native vector evidence · page 1",{exact:true}).click();
    assert.match(await page.locator("#drawing-evidence").innerText(),/61 straight line segments/);
    await page.locator("#current-sheet").selectOption("Rev C");
    assert.equal(await page.locator("#baseline-sheet").inputValue(),"Rev B");
    const revised=await exported(page),changed=revised.records.find(r=>r.key.mark==="D02");
    assert.equal(changed.status,"aligned");assert.deepEqual(changed.changes,[{field:"fire",from:"FD30S",to:"FD60S"}]);
    assert.equal(revised.records.find(r=>r.key.mark==="D03").status,"held");
    assert.equal(revised.approval.pricing,false);
    if(width===1440) {
      for(const m of ["DXF","IFC","OCR"]) {
        await page.locator("#example-drawing").selectOption(m);
        await page.waitForFunction(fmt=>document.getElementById("scope").textContent.endsWith(fmt)&&!document.getElementById("result-content").hidden,m);
        const report=await exported(page);
        assert.equal(report.records.length,4);assert.equal(report.sources[0].original.format,m);
        const record=report.records.find(r=>r.key.mark==="D01");assert.equal(record.drawing[0].method,m);
        if(m==="OCR")assert(record.issues.some(i=>i.code==="unverified-ocr"));
        else assert.equal(typeof record.drawing[0].entityId,"string");
      }
      await page.getByText("Use my own files",{exact:true}).click();
      await page.locator("#project").fill("Manual project");await page.locator("#level").fill("Manual level");
      await page.locator("#drawing-file").setInputFiles(join(tmp,"rook.pdf"));
      await page.locator("#workbook-file").setInputFiles(join(tmp,"rook.xlsx"));
      await page.locator("#baseline-file").setInputFiles(join(tmp,"rook.xlsx"));
      await page.locator("#spec-file").setInputFiles(join(tmp,"rook.txt"));
      await page.getByRole("button",{name:"Read local files"}).click();
      await page.locator("#current-sheet option[value='Tender 07']").waitFor({state:"attached"});
      await page.locator("#current-sheet").selectOption("Change AA");await page.locator("#baseline-sheet").selectOption("Tender 07");
      const uploaded=await exported(page);
      assert.equal(uploaded.sources.length,4);
      assert.equal(await page.locator("#scope").innerText(),"Rook · 2 levels · PDF");
      assert.equal(uploaded.sources[0].sha256,createHash("sha256").update(await readFile(join(tmp,"rook.pdf"))).digest("hex"));
      assert.equal(uploaded.records.length,3);assert.equal(uploaded.packIssues[0].code,"unassigned-spec-line");
      const lower=uploaded.records.find(r=>r.key.level==="Lower"&&r.key.mark==="D07"),upper=uploaded.records.find(r=>r.key.level==="Upper");
      assert.equal(lower.key.project,"Rook");assert.equal(lower.drawing.length,2);assert(lower.issues.some(i=>i.code==="duplicate-drawing"));
      assert(lower.issues.some(i=>i.code==="missing-field" && i.field==="supplyScope"));
      assert.equal(upper.status,"aligned");assert.equal(upper.drawing[0].page,2);assert.equal(upper.schedule[0].values.fire.cell,"E3");
      assert.equal(upper.drawing[0].pageWidth,640);
      assert(Math.abs(upper.drawing[0].width/lower.drawing[0].width-2)<0.001,"PDF UserUnit must scale label widths");
      assert.equal(upper.schedule[0].values.wallThickness.headerUnit,"cm");assert.equal(upper.specification[0].values.wallThickness,"0.1 m");
      assert.equal(upper.schedule[0].values.requestedDelivery.excelDateSystem,"1900");
      assert.equal(upper.schedule[0].values.requestedDelivery.cell,"R3");assert.equal(upper.specification[0].values.requestedDelivery,"18/02/2027");
      assert.equal(upper.previousSchedule[0].sourceId,"previous");assert.equal(upper.changes[0].to,"FD60S");
      assert(uploaded.records.find(r=>r.key.mark==="D08").issues.some(i=>i.code==="missing-schedule"));
      assert.equal(await page.evaluate(()=>sessionStorage.getItem("leafline:pending-intake:v2.3")),null);
      await page.getByRole("button",{name:"Open in handover"}).click();
      await page.waitForURL("**/handover.html#intake");
    }
    await page.goto(new URL("intake.html#mixed-marks",base).href);
    await page.locator("#record").getByText("Schedule and specification disagree on fire.").waitFor();
    const mixed=await exported(page);
    assert.deepEqual(mixed.records.map(r=>r.key.mark).sort(),["01.12","101A","113.A","G01","L1-04"]);
    assert(mixed.records.every(r=>r.drawing.length===1 && r.specification.length===1 && r.schedule.length===1));
    assert.equal(mixed.records.find(r=>r.key.mark==="G01").drawing[0].page,1);
    assert(mixed.packIssues.some(i=>i.code==="other-scope-label" && i.message.includes("G01")));
    await page.locator("#current-sheet").selectOption("Change AA");
    assert.equal(await page.locator("#baseline-sheet").inputValue(),"Tender 07");
    const updated=await exported(page);
    assert.deepEqual(updated.records.find(r=>r.key.mark==="L1-04").changes,[{field:"fire",from:"FD30S",to:"FD60S"}]);
    assert(updated.records.every(r=>r.status==="held" && r.issues.some(i=>i.code==="schedule-defined-mark")));
    await fits(page);
    await page.locator("#open-handover").click();
    await page.waitForURL("**/handover.html#intake");
    await page.locator("#line option").nth(4).waitFor({state:"attached"});
    assert.equal(await page.locator("#line option").count(),5);
    await fits(page);
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    console.log("PASS",engine,width,"actual vector PDF / OOXML revisions / source receipts / evidence export");
  } finally {await context.close();}
 }
} finally {await browser.close();await rm(tmp,{force:true,recursive:true});}
