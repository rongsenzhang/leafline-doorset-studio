import assert from "node:assert/strict";
import {createRequire} from "node:module";
const engine=process.env.QA_BROWSER || "chromium";
const browser=await createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright")[engine].launch(process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{});
const base=new URL("public-spec.html",process.env.QA_BASE_URL||"http://127.0.0.1:8000/");
try {
  for(const width of [320,390,1440]){
    const ctx=await browser.newContext({viewport:{width,height:850},isMobile:width<500,hasTouch:width<500});
    try {
      const page=await ctx.newPage(),errors=[],outbound=[];
      page.on("pageerror",e=>errors.push(e.message));
      page.on("request",r=>{if(/^https?:/.test(r.url()) && new URL(r.url()).origin!==base.origin)outbound.push(r.url());});
      await page.goto(base.href);
      await page.locator("#fields").getByText("825 mm").waitFor();
      assert.match(await page.locator("#condition").innerText(), /unless required by the fire strategy/);
      await page.locator("#compare").click();
      await page.locator("#comparison").getByText(/Both records say D02/).waitFor();
      assert.match(await page.locator("#comparison").innerText(),/No project fields were assigned/);
      await page.locator("#types").selectOption("D01");
      assert.equal(await page.locator("#comparison").innerText(),"");
      assert.match(await page.locator("#condition").innerText(),/Approved Document B or M/);
      assert.ok(await page.locator("#printed").evaluate(async img=>{await img.decode();return img.naturalWidth>1000;}));
      assert.ok(await page.evaluate(v=>document.documentElement.scrollWidth<=v+1,width));
      await page.locator("#local-pdf").setInputFiles({name:"other.pdf",mimeType:"application/pdf",buffer:Buffer.from("other")});
      await page.locator("#verification").getByText(/size differs/).waitFor();
      if(process.env.QA_DFE_MANUAL){
        await page.locator("#local-pdf").setInputFiles(process.env.QA_DFE_MANUAL);
        await page.waitForFunction(()=>!document.querySelector("#verification").textContent.includes("Checking") && document.querySelector("#verification").textContent.length>4);
        assert.match(await page.locator("#verification").innerText(),/Verified the original SHA-256 and all 14 selected cells/);
      }
      assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
      console.log(engine+" "+width+"px: D01/D02, project mapping hold, PDF edition check"+(process.env.QA_DFE_MANUAL?" including 14 source cells":"")+ " passed.");
    } finally {await ctx.close();}
  }
} finally {await browser.close();}
