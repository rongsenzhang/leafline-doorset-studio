import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFile} from "node:fs/promises";
const base=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:8927/");
const engine=process.env.QA_BROWSER||"chromium";
const browser=await createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright")[engine]
  .launch(process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{});
const report=JSON.parse(await readFile(new URL("../site/data/door-recall-v27.json",import.meta.url)));
const diagonal=JSON.parse(await readFile(new URL("../site/data/door-diagnostics-v26.json",import.meta.url)));
const original=JSON.parse(await readFile(new URL("../site/sample/v28/slider-detail.observations.json",import.meta.url)));
const intent=JSON.parse(await readFile(new URL("../site/sample/v28/slider-detail.intent.json",import.meta.url)));
async function fits(p) {
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Horizontal overflow");
}
try {
  for(const width of [320,390,1440]) {
    const ctx=await browser.newContext({viewport:{width,height:850},hasTouch:width<600,isMobile:width<600});
    try {
      const p=await ctx.newPage(), errors=[];
      p.on("pageerror",e=>errors.push(e.message));
      await p.goto(base.href);
      await p.locator('a[href="sliding-doors.html"]').first().click();
      await p.waitForFunction(()=>!document.querySelector("#reason").disabled);
      assert.equal(await p.locator(".trace li").count(),5);
      for(const [key,n] of Object.entries(diagonal.exclusiveOutcomes)) {
        if(key==="matched") continue;
        await p.locator("#reason").selectOption(key);
        assert.match(await p.locator("#reason-detail").innerText(), new RegExp("\\b"+n+"\\b"));
      }
      for(const variant of ["rescored","v27"]) for(const scope of ["all",...Object.keys(report.stages.v27.perClass)]) {
        await p.locator("#variant").selectOption(variant);
        await p.locator("#scope").selectOption(scope);
        const result=report.stages[variant], pop=scope==="all"?result.micro:result.perClass[scope];
        assert.equal(await p.locator("#measurements tr").first().locator("td").last().textContent(),pop.tp.toLocaleString("en-GB"));
        assert.equal(await p.locator("#measurements tr").nth(1).locator("td").last().textContent(),pop.fp.toLocaleString("en-GB"));
      }
      assert.equal(await p.locator(".group-record").count(),4);
      assert.equal(await p.locator("#residual > table tbody tr").count(),6);
      assert.match(await p.locator("#residual .finding").innerText(),/4,182 of 4,647.*2,009 of 2,160/);
      await p.locator("#swing-trace summary").click();
      assert.equal(await p.locator("#swing-trace table").count(),3);
      assert.match(await p.locator("#swing-trace").innerText(),/573/);
      assert.match(await p.locator("#proposal-ceiling").innerText(),/276/);
      await fits(p);
      await p.locator("#open-review").click();
      await p.getByText("Source drawing verified.",{exact:true}).waitFor();
      assert.equal(await p.locator("#sheet rect").count(),original.detections.length);
      assert.match(await p.locator("#proposal-detail").innerText(),/v2.7 new geometry/);
      assert.match(await p.locator("#stage-note").innerText(),/42.1%.*99.0%/);
      for (const [mark,stage] of [["A","original"],["B","rescored"],["D","geometry"]]) {
        const button=p.locator('#stage-tour [data-mark="'+mark+'"]');
        await button.click();
        assert.equal(await button.getAttribute("aria-pressed"),"true");
        assert.equal(await p.locator("#proposal").inputValue(),String(original.detections.findIndex(d=>d.stage===stage)));
        await fits(p);
      }
      await p.locator("#verdict").selectOption("clarify");
      await p.getByRole("button",{name:"Show full drawing"}).click();
      const index=original.detections.findIndex(d=>d.stage==="rescored");
      assert(index>=0);
      await p.locator("#proposal").selectOption(String(index));
      assert.match(await p.locator("#proposal-detail").innerText(),/v2.7 rescored/);
      await p.getByRole("button",{name:"Zoom to selected door"}).click();
      await p.locator("#verdict").selectOption("appears-door");
      await p.getByRole("button",{name:"Show full drawing"}).click();
      await p.locator("#author-key summary").click();
      await p.waitForFunction(()=>document.querySelectorAll("#sheet rect[stroke-dasharray]").length===4);
      assert.match(await p.locator("#key-locations").innerText(),/C · South partition/);
      await p.locator('#stage-tour [data-mark="C"]').click();
      const missing=intent.openings.find(o=>o.id==="C");
      assert.equal(await p.locator("#miss-x").inputValue(),String((missing.box[0]+missing.box[2])/2));
      assert.equal(await p.locator("#miss-y").inputValue(),String((missing.box[1]+missing.box[3])/2));
      assert(await p.locator("#verdict").isDisabled());
      assert.equal(await p.locator("#manual-list li").count(),0);
      await p.locator("#add-miss").click();
      await p.locator('#stage-tour [data-mark="C"]').click();
      await p.locator("#add-miss").click();
      assert.match(await p.locator("#review-status").innerText(),/already recorded/);
      const download=p.waitForEvent("download");await p.locator("#download").click();
      const stream=await(await download).createReadStream(),chunks=[];
      for await(const c of stream)chunks.push(c);
      const review=JSON.parse(Buffer.concat(chunks));
      assert.equal(review.schema,"leafline.door-review.v27");
      assert.equal(review.source.sha256,intent.source.sha256);
      assert.equal(review.detections[index].review,"appears-door");
      assert.equal(review.detections.find(row=>row.stage==="geometry").review,"clarify");
      assert.equal(review.reportedMisses.length,1);
      assert.equal(review.status,"review-required");
      await fits(p);assert.deepEqual(errors,[]);
      await p.goto(new URL("door-recall.html?example=v27-original#review",base).href);
      await p.getByText("Source drawing verified.",{exact:true}).waitFor();
      assert.equal(await p.locator("#sheet rect").count(),2);
      assert(await p.locator("#stage-tour").isHidden());
      assert.deepEqual(errors,[]);
      console.log("PASS",engine,width,"all class results, four-opening tour, geometry, manual review, export and original three-door replay");
    } finally {await ctx.close();}
  }
  const ctx=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:840}});
  try {
    const p=await ctx.newPage();await p.goto(new URL("sliding-doors.html",base).href);
    assert.equal(await p.locator(".trace li").count(),5);
    assert.equal(await p.locator("#measurements tr").count(),6);
    assert.equal(await p.locator(".group-record").count(),4);
    assert.match(await p.locator("#residual").textContent(),/3,514 of the 4,182/);
    assert.match(await p.locator("#gain").innerText(),/additional matches/);
    console.log("PASS",engine,"static counts and paired comparison without JavaScript");
  } finally {await ctx.close();}
} finally {await browser.close();}
