import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFile} from "node:fs/promises";
const type=process.env.QA_BROWSER||"chromium";
const base=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:8926/");
const browser=await createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright")[type].launch(
  process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{}
);
const example=new URL("../site/sample/v26/reviewer-plan.svg",import.meta.url);
const record=JSON.parse(await readFile(new URL("../site/sample/v26/reviewer-plan.observations.json",import.meta.url)));
const benchmark=JSON.parse(await readFile(new URL("../site/data/door-recall-v26.json",import.meta.url)));
const noOverflow=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
try {
  for (const width of [320,390,1440]) {
    const ctx=await browser.newContext({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600});
    try {
      const page=await ctx.newPage(), errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      await page.goto(base.href);
      await page.locator('a[href="door-recall.html"]').first().click();
      await page.getByText("Source drawing verified.",{exact:true}).waitFor();
      assert(await noOverflow(page));
      await page.waitForFunction(()=>!document.querySelector("#kind").disabled);
      for(const kind of ["sliding","all","single","double","folding","revolving","rolling"]) {
        await page.locator("#kind").selectOption(kind);
        const result=kind==="all"?benchmark.enhanced.micro:benchmark.enhanced.perClass[kind];
        assert.equal(await page.locator("#scores tr").nth(1).locator("td").last().innerText(),result.fp.toLocaleString("en-GB"));
        assert.equal(await page.locator("#scores tr").nth(0).locator("td").last().innerText(),(100*result.recall).toFixed(1)+"%");
      }
      await page.locator("#kind").selectOption("sliding");
      await page.getByText("How the comparison was scored",{exact:true}).click();
      await page.locator("#threshold").selectOption({index:0});
      assert.match(await page.locator("#calibration-detail").innerText(),/calibration results/);
      assert.equal(await page.locator("#scores tr").nth(1).locator("td").last().innerText(),benchmark.enhanced.perClass.sliding.fp.toLocaleString("en-GB"));
      await page.getByText("How the comparison was scored",{exact:true}).click();
      assert.equal(await page.locator("#sheet rect").count(),3);
      const fullView=await page.locator("#sheet").getAttribute("viewBox");
      await page.getByRole("button",{name:"Zoom to selected door"}).click();
      assert.notEqual(await page.locator("#sheet").getAttribute("viewBox"),fullView);
      await page.getByRole("button",{name:"Show full drawing"}).click();
      assert.equal(await page.locator("#sheet").getAttribute("viewBox"),fullView);
      await page.locator("#verdict").selectOption("clarify");
      await page.locator("#missed-form summary").click();
      await page.locator("#add-miss").click();
      assert.match(await page.locator("#review-status").innerText(),/inside the source viewBox/);
      await page.locator("#miss-x").fill("31");await page.locator("#miss-y").fill("32");
      await page.locator("#add-miss").click();assert.equal(await page.locator("#sheet circle").count(),1);
      const waiting=page.waitForEvent("download");await page.locator("#download").click();
      const stream=await(await waiting).createReadStream(), chunks=[];
      for await(const c of stream) chunks.push(c);
      const review=JSON.parse(Buffer.concat(chunks));
      assert.equal(review.source.sha256,record.source.sha256);assert.equal(review.status,"review-required");
      assert.deepEqual(review.reportedMisses,[{type:"sliding",centre:[31,32],status:"review-required"}]);
      assert.equal(review.detections.find(d=>d.type==="sliding").review,"clarify");
      await page.getByRole("button",{name:"Remove missed door 1"}).click();
      await page.getByText("Open a local detector receipt",{exact:true}).click();
      const upload=(name,obj)=>({name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(obj))});
      await page.locator("#receipt").setInputFiles(upload("bad.json",{schema:"other"}));
      await page.locator("#review-status").getByText(/valid v2.6/).waitFor();
      await page.locator("#receipt").setInputFiles(upload("receipt.json",record));
      await page.locator("#drawing-label").getByText(/Local receipt.*boxes only/).waitFor();
      await page.locator("#drawing").setInputFiles({name:"wrong.svg",mimeType:"image/svg+xml",buffer:Buffer.from("<svg/>")});
      await page.locator("#review-status").getByText(/hash differs/).waitFor();
      assert.equal(await page.locator("#sheet image").count(),0);
      await page.locator("#drawing").setInputFiles({name:"reviewer-plan.svg",mimeType:"image/svg+xml",buffer:await readFile(example)});
      await page.getByText("Source drawing verified.",{exact:true}).waitFor();
      await page.locator("#receipt").setInputFiles(upload("empty.json",{...record,detections:[]}));
      await page.locator("#proposal-detail").getByText(/no doors/).waitFor();
      assert(await page.locator("#verdict").isDisabled());
      await page.locator("#example").click();await page.getByText("Source drawing verified.",{exact:true}).waitFor();
      if(process.env.QA_V26_SHOTS) {
        await page.locator("#review").scrollIntoViewIfNeeded();
        await page.screenshot({path:process.env.QA_V26_SHOTS+"-"+type+"-"+width+".png"});
      }
      await page.locator('a[href="compartment-controls.html"]').click();
      await page.locator("#relationship").getByText(/share an assigned area/).waitFor();
      await page.locator("#model").selectOption("incorrect");
      assert.match(await page.locator("#relationship").innerText(),/missing/);
      assert.match(await page.locator("#totals").innerText(),/2 of 4.*6 room/);
      assert.match(await page.locator("#clause").innerText(),/E falls outside/);
      assert.match(await page.locator("#duration").innerText(),/15 minutes to the door/);
      await page.locator("#opening").selectOption("314953");
      assert.match(await page.locator("#relationship").innerText(),/different assigned/);
      assert(await noOverflow(page));
      assert.deepEqual(errors,[]);
      console.log("PASS",type,width,"home, seven held-out results, drawing hash, review/export, misses, source rejection and two IFC controls");
    } finally {await ctx.close();}
  }
  const context=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
  try {
    const page=await context.newPage();await page.goto(new URL("door-recall.html",base).href);
    assert.equal(await page.locator("#scores tr").count(),6);
    assert.match(await page.locator("#caption").innerText(),/1,990 labelled doors/);
    assert.equal(await page.locator("#scores tr").nth(2).locator("td").last().innerText(),benchmark.enhanced.perClass.sliding.tp.toLocaleString("en-GB"));
  } finally {await context.close();}
} finally {await browser.close();}
