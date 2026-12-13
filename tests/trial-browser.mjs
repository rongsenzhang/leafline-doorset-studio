import assert from "node:assert/strict";
import {createRequire} from "node:module";
const require = createRequire(import.meta.url);
const playwright=require(process.env.PLAYWRIGHT_PATH || "playwright");
const name=process.env.QA_BROWSER || "chromium";
const base=new URL(process.env.QA_BASE_URL || "http://127.0.0.1:8000/");
const browser=await playwright[name].launch({...(process.env.QA_BROWSER_PATH && {executablePath:process.env.QA_BROWSER_PATH}),headless:true});
async function trial(viewport) {
  const context=await browser.newContext({viewport,isMobile:viewport.width<600,hasTouch:viewport.width<600,acceptDownloads:true});
  try {
    const page=await context.newPage(), errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.goto(new URL("trial.html",base).href);
    const queue=page.locator("#queue-result");
    await queue.filter({hasText:"13 marks selected"}).waitFor();
    await page.locator("#method").selectOption("baseline");
    await queue.filter({hasText:"180 marks selected"}).waitFor();
    await page.locator("#cutoff").focus();await page.keyboard.press("End");
    assert.equal(await page.locator("#score").textContent(),"100%");
    const chosen=await queue.innerText();assert(!chosen.startsWith("180 marks"));
    await page.getByText("Scenario assumptions",{exact:true}).click();
    await page.locator("#consequencePct").fill("0");
    assert.match(await page.locator("#scenario-result").innerText(), /£0\.00/);
    await page.locator("#reviewers").fill("");
    assert(await page.locator("#save-scenario").isDisabled());
    await page.locator("#reviewers").fill("3");
    const down=page.waitForEvent("download");await page.locator("#save-scenario").click();
    const download=await down, chunks=[];
    for await(const c of await download.createReadStream()) chunks.push(c);
    const report=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    assert.equal(report.assumptions.reviewers,3);assert.equal(report.scenario.expectedReworkGbp,0);
    await page.locator("#capacity-status").filter({hasText:"2 scheduled batch(es) exceed"}).waitFor();
    await page.locator("#targetDays").fill("20");
    assert.match(await page.locator("#capacity-status").innerText(),/0 scheduled batch\(es\) exceed/);
    assert.match(await page.locator("#capacity-table").innerText(),/Technical evidence pending/);
    await page.locator("#lot-limit").fill("0");
    assert(await page.locator("#save-dispatch").isDisabled());
    assert.equal(await page.locator("#dispatch-chart").innerText(),"");
    await page.locator("#lot-limit").fill("1");
    await page.locator("#setup-time").fill("35.294117647058826");
    await page.locator("#capacity details summary").click();
    const pending=page.waitForEvent("download");
    await page.locator("#save-dispatch").click();
    const parts=[];
    for await(const c of await (await pending).createReadStream()) parts.push(c);
    const plan=JSON.parse(Buffer.concat(parts).toString("utf8"));
    assert.equal(plan.comparison.orders,6);
    assert.equal(plan.comparison.bestSplit.late,0);
    assert.equal(plan.comparison.bestSplit.lots.length,50);
    assert.deepEqual(plan.comparison.held,["West Wing D02"]);
    await page.locator("#try-pilot").click();
    await page.locator("#pilot-status").filter({hasText:"8 review records across 3 project/pack pairs"}).waitFor();
    await page.locator("#pilot-file").setInputFiles({name:"anonymous-pilot.csv",mimeType:"text/csv",buffer:Buffer.from(
      "project,pack,reviewer,method,minutes,missed_issues,unnecessary_holds,absolute_budget_error_gbp\nA,1,R1,manual,30,2,1,45\nA,1,R2,assisted,18,0,1,12\n")});
    await page.locator("#pilot-status").filter({hasText:"2 review records across 1 project/pack pairs"}).waitFor();
    const row=page.locator("#pilot-result tr").filter({hasText:"Median minutes saved"});
    assert.match(await row.innerText(),/12/);
    await page.locator("#pilot-file").setInputFiles({name:"invalid.csv",mimeType:"text/csv",buffer:Buffer.from("wrong,data\n1,2")});
    await page.locator("#pilot-status").filter({hasText:"column headers"}).waitFor();
    assert.equal(await page.locator("#pilot-result table").count(),0);
    await page.locator("#transfer summary").click();
    await page.getByText("M26–32 · Knowledge transfer.",{exact:true}).waitFor();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    assert.deepEqual(errors,[]);
    console.log("PASS "+name+" "+viewport.width+"px · detector replay, workload, pilot input and export");
  } finally {await context.close();}
}
try {for(const vp of [{width:1440,height:900},{width:390,height:844},{width:320,height:740}]) await trial(vp);}
finally {await browser.close();}
