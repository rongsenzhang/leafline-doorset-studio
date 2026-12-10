/** Run with a local HTTP server pointed at site/, or set QA_BASE_URL to a Pages preview. */
import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {loadQuoteCase} from "../site/quote-case.mjs";
import {workedSource} from "../site/handover-domain.mjs";
const engine=process.env.QA_BROWSER||"chromium";
const browser=await createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright")[engine].launch({
  ...(process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{})});
const base=new URL("handover.html",process.env.QA_BASE_URL||"http://127.0.0.1:8000/");
const quote=await loadQuoteCase({readText:path=>readFile(new URL("../site/"+path,import.meta.url),"utf8")});
async function contents(button) {
  const page=button.page(),ready=page.waitForEvent("download");await button.click();
  const file=await ready,chunks=[];for await(const chunk of await file.createReadStream())chunks.push(chunk);
  return {name:file.suggestedFilename(),text:Buffer.concat(chunks).toString()};
}
async function upload(page,doc) {
  await page.locator("#import-file").setInputFiles({name:"transfer.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(doc))});
}
try {
  for(const width of [320,390,1440]){
    const context=await browser.newContext({viewport:{width,height:850},isMobile:width<500,hasTouch:width<500,acceptDownloads:true});
    const page=await context.newPage(),errors=[],outbound=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if(/^https?:/.test(r.url()) && new URL(r.url()).origin!==base.origin)outbound.push(r.url());});
    page.setDefaultTimeout(7000);
    try{
      await page.goto(base.href+"#worked-D02-0");
      await page.getByText("Checked Rev B sources",{exact:true}).count();
      await page.locator("#role-body").getByText("£220.00").waitFor();
      await page.goto(base.href+"?repriced#worked-D02-3");
      await page.locator("#role-body").getByText("£563.75").waitFor();
      await page.locator("#line").selectOption("1");
      await page.getByRole("button",{name:"Technical",exact:true}).click();
      await page.locator("#decision").selectOption("requested");
      await page.locator("#reason").fill("Clarify the assembly evidence for Rev C.");
      await page.getByRole("button",{name:"Save decision"}).click();
      await page.locator("#decisions").getByText(/Technical.*D02.*Clarification requested/).waitFor();
      const trace=JSON.parse((await contents(page.getByRole("button",{name:"Download traceability JSON"}))).text);
      const locator=await page.locator("#trace-link").getAttribute("href");
      assert.ok(locator.endsWith(trace.records[1].id));
      const label=await contents(page.getByRole("button",{name:"Download printable label"}));
      assert.ok(label.name.startsWith(trace.records[1].id));assert.match(label.text,/<path d=/);
      if(process.env.QA_QR_PNG && width===390) {
        const url=await page.locator("#qr-image").evaluate(async el=>{
          await el.decode();const c=document.createElement("canvas");c.width=el.naturalWidth;c.height=el.naturalHeight;
          c.getContext("2d").drawImage(el,0,0);return c.toDataURL("image/png");
        });
        await writeFile(process.env.QA_QR_PNG,Buffer.from(url.split(",")[1],"base64"));
        await writeFile(process.env.QA_QR_PNG+".expected",locator);
      }
      const est=JSON.parse((await contents(page.getByRole("button",{name:"Download estimator JSON"}))).text);
      assert.equal(est.illustrativeD02Margin.grossMarginOnBudgetValuePercent,9.09);
      assert.equal(est.customerQuotationIssued,false);
      const bom=JSON.parse((await contents(page.getByRole("button",{name:"Download BOM JSON"}))).text);
      assert.equal(bom.productionReleased,false);
      const csv=await contents(page.getByRole("button",{name:"Download BOM CSV"}));
      assert.match(csv.text,/"review_category"/);assert.match(csv.text,/"Hardware pack"/);
      await page.reload();
      await page.locator("#decisions").getByText(/Clarification requested/).waitFor();
      await page.getByRole("button",{name:"Commercial",exact:true}).click();
      await page.locator("#role-body").getByText("Customer quotation authority").waitFor();
      const other=await context.newPage();
      await other.goto(base.href+"#worked-D02-3");await other.locator("#review").waitFor();
      await page.locator("#reason").fill("Escalate the remaining approval questions.");
      await page.locator("#decision").selectOption("escalated");
      await page.getByRole("button",{name:"Save decision"}).click();
      await page.locator("#decisions").getByText(/Commercial.*Escalated/).waitFor();
      await other.locator("#reason").fill("A stale note must not overwrite the latest entry.");
      await other.getByRole("button",{name:"Save decision"}).click();
      await other.getByText(/changed in another tab/).waitFor();await other.close();
      await page.goto(base.href+"?scan#trace-"+trace.records[1].id);
      await page.locator("#decisions").getByText(/Escalated/).waitFor();assert.equal(await page.locator("#line").inputValue(),"1");
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      const corrupted=structuredClone(trace);corrupted.decisions[0].reason="Tampered reason";
      await upload(page,corrupted);await page.getByText(/integrity check/).waitFor();
      await page.goto(base.href+"?assembly#assembly-D08");
      await page.locator("#record-title").getByText(/D08/).waitFor();await page.getByRole("button",{name:"Technical",exact:true}).click();
      await page.locator("#line-evidence").getByText(/Human assessment and production authority outstanding/).waitFor();
      await page.goto(base.href+"?hardware#hardware-D05");
      await page.locator("#record-title").getByText(/D05/).waitFor();
      assert.equal(await page.locator("#line").locator("option").count(),1);
      if(process.env.QA_INTAKE_FILE){
        await page.locator("#import-file").setInputFiles(process.env.QA_INTAKE_FILE);
        await page.waitForFunction(()=>document.querySelector("#line")?.options.length===4);
        await page.locator("#role-body").getByText("Unpriced",{exact:true}).waitFor();
        assert.equal(await page.locator("#line option").count(),4);
      }
      const fresh=await browser.newContext({viewport:{width,height:800},acceptDownloads:true});
      const scan=await fresh.newPage();
      await scan.goto(base.href+"#trace-"+trace.records[1].id);
      await scan.getByText(/needs its matching traceability pack/).waitFor();
      assert(await scan.locator("#review").isHidden());
      await upload(scan,workedSource(quote,0));await scan.getByText(/does not match the scanned trace ID/).waitFor();
      assert(await scan.locator("#review").isHidden());
      await upload(scan,trace);await scan.locator("#decisions").getByText(/Technical.*D02/).waitFor();
      assert.equal(await scan.locator("#line").inputValue(),"1");await fresh.close();
      assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
      console.log("PASS",engine,width,"px · D02 revision intent, role exports, durable decisions, stale-tab rejection, verified import, QR recovery and hard holds");
    }finally{await context.close();}
  }
}finally{await browser.close();}
