/** Run against a local static server or set QA_BASE_URL to the published site. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const browserName = process.env.QA_BROWSER || "chromium";
if (!["chromium","webkit"].includes(browserName)) throw Error("Unsupported QA_BROWSER");
const browser = await (browserName === "webkit" ? webkit : chromium).launch({
  ...(process.env.QA_BROWSER_PATH ? {executablePath:process.env.QA_BROWSER_PATH} : {}),
});
const address = new URL("swiss-catalogue.html?siteId=210&buildingId=399&planId=1054&floorId=1588#floor-detail",
  process.env.QA_BASE_URL || "http://127.0.0.1:8000/");
try {
  for (const width of [320,390,1440]) {
    const page = await browser.newPage({viewport:{width,height:860},isMobile:width<500,hasTouch:width<500});
    const requested = [], errors = [];
    page.on("request",r=>{if(r.url().includes("/data/swiss-openings/")) requested.push(r.url());});
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(address.href);
    const panel = page.locator("#catalogue-geometry");
    const load = panel.getByRole("button",{name:"View door geometry"});
    await load.waitFor();
    assert.equal(requested.length,0);
    const download = page.waitForResponse(r=>r.url().includes("/data/swiss-openings/"));
    await load.click();
    assert.ok((await (await download).body()).length <= 45_498);
    await panel.getByRole("status").getByText("19 source rows loaded.").waitFor();
    assert.equal(requested.length,1);
    const pick = panel.getByLabel("Opening in geometries.csv");
    assert.equal(await pick.locator("option").count(),19);
    assert.equal(await panel.locator("svg path").count(),19);
    await pick.selectOption("1");
    const bbox = await panel.locator("svg").getAttribute("viewBox");
    await panel.getByRole("checkbox",{name:"Zoom to selected opening"}).check();
    assert.notEqual(await panel.locator("svg").getAttribute("viewBox"),bbox);
    await panel.getByText("View polygon vertices").click();
    assert.equal(await panel.locator(".opening-coordinates li").count(),4);
    assert.match(await panel.locator(".opening-reading").innerText(),/ENTRANCE_DOOR/);
    await panel.locator('svg path[data-index="0"]').dispatchEvent("click");
    assert.equal(await pick.inputValue(),"0");
    assert.match(await panel.locator(".opening-reading").innerText(),/DOOR/);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true);
    const input = page.getByLabel("Exact source ID");
    await input.fill("980");
    await panel.getByText(/zero ordinary or entrance doors/).waitFor();
    assert.equal(await panel.locator("svg").count(),0);
    assert.equal(requested.length,1);
    await input.fill("99999999");
    await panel.waitFor({state:"hidden"});
    assert.equal(await panel.locator("svg").count(),0);
    await input.fill("7277");  // Largest floor in the upstream catalogue.
    await page.route("**/data/swiss-openings/*.bin",route=>route.fulfill({status:200,body:"damaged"}),{times:1});
    await load.click();
    await panel.getByText(/could not be loaded or verified/).waitFor();
    assert.equal(await panel.locator("svg").count(),0);
    await panel.getByRole("button",{name:"Retry door geometry"}).click();
    await panel.getByText("436 source rows loaded.").waitFor();
    assert.equal(await panel.locator("svg path").count(),436);
    await pick.selectOption("435");
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),true);
    assert.deepEqual(errors,[]);
    console.log("PASS",browserName,width,"px · single-shard loading, source rows, zoom, zero/partial states, corrupt response and retry, 436-opening floor");
    await page.close();
  }
} finally { await browser.close(); }
