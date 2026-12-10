/** Verify the public navigation and cross-page decision handoffs on both narrow and wide screens. */
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const require=createRequire(import.meta.url);
const playwright=require(process.env.PLAYWRIGHT_PATH || "playwright");
const engine=process.env.QA_BROWSER || "chromium", base=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:8000/");
const browser=await playwright[engine].launch({headless:true,...(process.env.QA_BROWSER_PATH&&{executablePath:process.env.QA_BROWSER_PATH})});
async function dataFrom(page,kind){
  const download=page.waitForEvent("download");
  await page.locator('[data-export="'+kind+'"]').click();
  const bytes=[];for await(const chunk of await (await download).createReadStream()) bytes.push(chunk);
  return JSON.parse(Buffer.concat(bytes).toString("utf8"));
}
try{
  for(const width of [390,1440]){
    const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width<600,hasTouch:width<600,acceptDownloads:true});
    const page=await ctx.newPage();page.setDefaultTimeout(15000);
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base.href);
    for(const address of ["intake.html","assembly.html","handover.html","trial.html"])
      assert.equal(await page.locator('.workflow-links a[href="'+address+'"]').isVisible(),true);
    await page.locator('.hero a[href="#case-D02"]').click();
    await page.locator('[data-case-stage="conflict"]').waitFor();
    await page.locator('a[href="handover.html#worked-D02-0"]').click();
    await page.locator("#review").waitFor();
    let trace=await dataFrom(page,"trace");
    assert.equal(trace.original.current.stage,"conflict"); assert.equal(trace.original.current.subtotalPence,22000);
    await page.goto(new URL("index.html#case-D05",base).href);
    await page.locator("[data-width-mm]").fill("1000");await page.locator("[data-weight-kg]").fill("82");
    await page.locator("[data-team-link]").click();await page.locator("#review").waitFor();
    trace=await dataFrom(page,"trace");assert.match(JSON.stringify(trace.original),/82/);
    assert.equal(trace.authority.production,false);
    await page.goto(new URL("assembly.html#D11",base).href);
    await page.locator('#D11 a[href="handover.html#assembly-D11"]').click();await page.locator("#review").waitFor();
    trace=await dataFrom(page,"trace");assert.equal(trace.original.opening,"D11");
    assert.equal(trace.installationChecklist.length,8);
    await page.goto(new URL("intake.html",base).href);
    await page.locator("#example-drawing").selectOption("IFC");await page.locator("#worked").click();
    await page.locator("#result-content").waitFor();
    await page.locator("#open-handover").click();await page.locator("#review").waitFor();
    trace=await dataFrom(page,"trace");
    assert.equal(trace.original.schema,"leafline.intake.v1");assert.equal(trace.records.length,4);
    assert.match(JSON.stringify(trace.original),/IfcDoor/);
    await page.goto(new URL("register.html",base).href);
    assert.match(await page.locator("main").innerText(),/25 distinct report references/);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    assert.deepEqual(errors,[]);await ctx.close();
    console.log("PASS "+engine+" "+width+" · home to all layers, active D02/D05/D11 decisions, IFC to team export and dated register");
  }
}finally{await browser.close();}
