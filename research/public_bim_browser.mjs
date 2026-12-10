/** Run against a static site/ server. Supplying QA_BIM_IFC adds a raw-file browser cross-check. */
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const api=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright");
const engine=process.env.QA_BROWSER||"chromium";
const b=await api[engine].launch(process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{});
const base=new URL("public-bim.html",process.env.QA_BASE_URL||"http://127.0.0.1:8000/");
async function download(page,selector) {
  const ready=page.waitForEvent("download");
  await page.locator(selector).click();
  const file=await ready,parts=[];
  for await(const p of await file.createReadStream())parts.push(p);
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}
try{
  for(const width of [320,1280]) {
    const context=await b.newContext({viewport:{width,height:840},acceptDownloads:true});
    try {
      const p=await context.newPage(),errors=[];p.on("pageerror",e=>errors.push(e.message));await p.goto(base.href);
      await p.getByText("Published receipt fingerprint verified.",{exact:true}).waitFor();
      assert.equal(await p.locator("#occurrence option").count(),205);
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await p.getByRole("button",{name:"Inspect a wall host"}).click();
      assert.match(await p.locator("#detail").innerText(),/IfcRelVoidsElement #72057/);
      assert.match(await p.locator("#detail").innerText(),/FireRating is absent/);
      await p.getByRole("button",{name:"Inspect a proxy host"}).click();
      assert.match(await p.locator("#detail").innerText(),/IfcBuildingElementProxy #263912/);
      await p.getByRole("button",{name:"Inspect a missing host"}).click();
      assert.match(await p.locator("#detail").innerText(),/No explicit IfcRelFillsElement/);
      await p.locator("#topic").selectOption("selected");assert.equal(await p.locator("#occurrence option").count(),6);
      await p.locator("#query").fill("absent-search");assert.equal(await p.locator("#one").isDisabled(),true);
      await p.locator("#query").fill("");await p.locator("#occurrence").selectOption("1uxuNhGl5C28Agr6eD5Bmj");
      if(process.env.QA_BIM_IFC && width===1280) {
        await p.getByText("Cross-check the original IFC file",{exact:true}).click();await p.locator("#verify-file").setInputFiles(process.env.QA_BIM_IFC);
        await p.locator("#verified").getByText(/205 \/ 205.*complete/).waitFor();
      }
      const intake=await download(p,"#download");assert.equal(intake.records.length,205);
      if(process.env.QA_BIM_IFC && width===1280)assert.equal(intake.sources[0].browserFileCheck.complete,true);
      await p.locator("#one").click();await p.locator("#record-title").getByText("10 Appartementen Schependomlaan").waitFor();
      const bom=await download(p,'[data-export="bom-json"]');
      assert.equal(bom.lines.length,3);
      assert.deepEqual(bom.lines[0].sourceRefs.map(s=>s.documentId),["drawing","bcf"]);
      assert.match(bom.lines[0].sourceRefs[1].href,/bcfzip/);assert.equal(bom.productionReleased,false);
      await p.goto(base.href);await p.locator("#all").click();await p.locator("#line option").nth(204).waitFor({state:"attached"});
      const full=await download(p,'[data-export="bom-json"]');assert.equal(full.lines.length,615);assert.deepEqual(errors,[]);
      console.log(engine,width,"205 model occurrences, 6 reviewed selectors, single/full handover and width passed.");
    }finally{await context.close();}
  }
}finally{await b.close();}
