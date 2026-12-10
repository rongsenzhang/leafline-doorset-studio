import assert from "node:assert/strict";
import {createRequire} from "node:module";
const engine=process.env.QA_BROWSER||"chromium",base=new URL("fire-reference.html",process.env.QA_BASE_URL||"http://127.0.0.1:8000/");
const browser=await createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright")[engine].launch(process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{});
async function receipt(page){
  const waiting=page.waitForEvent("download");await page.locator("#export").click();const stream=await(await waiting).createReadStream();
  const chunks=[];for await(const c of stream)chunks.push(c);return JSON.parse(Buffer.concat(chunks).toString());
}
try {
  for(const width of [320,390,1440]){
    const ctx=await browser.newContext({viewport:{width,height:850},isMobile:width<500,hasTouch:width<500});
    try {
      const page=await ctx.newPage(),errors=[],outbound=[];
      page.on("pageerror",e=>errors.push(e.message));page.on("request",r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==base.origin)outbound.push(r.url());});
      await page.goto(base.href);await page.locator("#guidance").getByText(/no project/).waitFor();
      assert.ok(await page.getByRole("link",{name:"All fire evidence cases"}).isVisible());
      assert.equal(await page.getByRole("link",{name:"All fire evidence cases"}).getAttribute("href"),"door-recall.html#fire");
      assert.ok(await page.locator(".source-plan img").evaluate(async i=>{await i.decode();return i.naturalWidth===744;}));
      const upper=page.getByRole("button",{name:"Inspect Upper Fd"}), lower=page.getByRole("button",{name:"Inspect Lower Fd"});
      const hit=await upper.boundingBox();assert.ok(hit.width>=44 && hit.height>=44);
      await upper.focus();await page.keyboard.press("Tab");assert.equal(await lower.evaluate(b=>b===document.activeElement),true);
      await page.keyboard.press("Enter");assert.equal(await lower.getAttribute("aria-pressed"),"true");
      assert.equal(await page.locator("#refs a").count(),2);assert.equal(await page.locator("#feature").inputValue(),"lower");
      await page.locator("#context").selectOption("buildings");
      assert.match(await page.locator("#guidance").innerText(),/60-minute minimum/);
      const r=await receipt(page);assert.equal(r.feature,"lower");assert.equal(r.figureNote.requiredIllustratedOpenings,2);assert.equal(r.hypotheticalTableMinimumMinutes,60);assert.equal(r.projectDoorResistanceMinutes,null);
      await page.locator("#context").selectOption("occupancies");assert.doesNotMatch(await page.locator("#guidance").innerText(),/60-minute/);
      await page.locator("#context").selectOption("other");assert.match(await page.locator("#guidance").innerText(),/8\.31/);
      await page.locator("#feature").selectOption("wall");assert.equal(await page.locator("#context").isDisabled(),true);
      await page.locator("#feature").selectOption("legend");assert.match(await page.locator("#guidance").innerText(),/zero openings/);
      await page.locator("#source-file").setInputFiles({name:"wrong.pdf",mimeType:"application/pdf",buffer:Buffer.from("unknown source")});
      await page.locator("#file-status").getByText(/size differs/).waitFor();
      if(process.env.QA_ADB2_PDF){
        await page.locator("#source-file").setInputFiles(process.env.QA_ADB2_PDF);
        await page.waitForFunction(()=>document.querySelector("#file-status").textContent.length>4&&!document.querySelector("#file-status").textContent.startsWith("Reading"));
        assert.match(await page.locator("#file-status").innerText(),/Verified SHA-256, 2 plan Fd labels, 1 legend Fd label/);
      }
      assert.ok(await page.evaluate(w=>document.documentElement.scrollWidth<=w+1,width));
      assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
      console.log(engine+" "+width+"px: source-plan mark, legend rejection, three contexts, export and "+(process.env.QA_ADB2_PDF?"official PDF replay":"foreign PDF rejection")+" passed.");
    } finally {await ctx.close();}
  }
} finally {await browser.close();}
