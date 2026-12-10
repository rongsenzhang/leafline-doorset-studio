import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const api = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const engine = process.env.QA_BROWSER || "chromium";
const browser = await api[engine].launch(process.env.QA_BROWSER_PATH ? {executablePath: process.env.QA_BROWSER_PATH} : {});
const url = new URL("public-geometry.html", process.env.QA_BASE_URL || "http://127.0.0.1:8000/");
try {
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({viewport: {width, height: 850}, isMobile: width < 600, hasTouch: width < 600});
    try {
      const page = await context.newPage();
      const errors = [], requests = [];
      page.on("pageerror", err => errors.push(err.message));
      page.on("request", r => requests.push([r.method(), r.url()]));
      await page.goto(url.href);
      await page.locator("#cad-counts").getByText(/8,391 matched out of 14,607/).waitFor();
      await page.getByLabel("Door type", {exact:true}).selectOption("double");
      assert.match(await page.locator("#cad-counts").innerText(), /2,904 matched out of 4,775/);
      await page.getByLabel("Detection method").selectOption("baseline");
      assert.match(await page.locator("#cad-counts").innerText(), /0 matched out of 4,775/);
      assert.match(await page.locator("#cad-negative").innerText(), /117 of 1,034/);
      await page.getByLabel("Door type", {exact:true}).selectOption("sliding");
      assert.match(await page.locator("#cad-counts").innerText(), /1,990 missed/);
      await page.getByLabel("Detection method").selectOption("fitted");
      assert.match(await page.locator("#cad-hard").innerText(), /undefined/);
      assert.match(await page.locator("#cad-negative").innerText(), /34 of 1,034/);
      await page.getByText("Inspect the split and exclusions").click();
      for (const [stage, summary] of [["fit", /784 of 796/], ["calibration", /134 of 139/], ["test", /3,283 of 3,819/]]) {
        await page.getByLabel("Evaluation stage").selectOption(stage);
        assert.match(await page.locator("#cad-cohort").innerText(), summary);
      }
      await page.getByRole("link", {name:"Raster detector", exact:true}).click();
      assert.equal(new URL(page.url()).hash, "#raster");
      await page.locator("#raster-counts").getByText(/2,725 matched out of 14,607/).waitFor();
      assert.match(await page.locator("#raster-metrics").innerText(), /26.5%/);
      assert.match(await page.locator("#raster-negative").innerText(), /223 of 1,034/);
      assert.match(await page.locator("#raster-protocol").innerText(), /27,046 parameters.*10 epochs.*784 crops.*0.44/);
      const rasterDoor = page.getByLabel("Raster door type");
      await rasterDoor.selectOption("sliding");
      assert.match(await page.locator("#raster-counts").innerText(), /8 matched out of 1,990.*1,982 missed.*245 false predictions/);
      await rasterDoor.selectOption("folding");
      assert.match(await page.locator("#raster-counts").innerText(), /0 matched out of 42/);
      assert.match(await page.locator("#raster-hard").innerText(), /undefined/);
      await rasterDoor.selectOption("double");
      assert.match(await page.locator("#raster-counts").innerText(), /963 matched out of 4,775/);
      await page.getByText("Inspect calibration thresholds").click();
      const calibration = page.getByLabel("Calibration score threshold");
      assert.equal(await calibration.inputValue(), "0.44");
      assert.match(await page.locator("#raster-calibration").innerText(), /134 calibration crops.*41.1%.*selected/);
      await calibration.selectOption("0.12");
      assert.match(await page.locator("#raster-calibration").innerText(), /13.7%.*held-out results use 0.44/);
      assert.match(await page.locator("#raster-counts").innerText(), /963 matched out of 4,775/);
      await page.getByLabel("Source-labelled subtype").selectOption("ENTRANCE_DOOR");
      assert.match(await page.locator("#swiss-heading").innerText(), /21,869/);
      assert.match(await page.locator("#swiss-predictions").innerText(), /11,997/);
      await page.getByLabel("Classification method").selectOption("baseline");
      assert.match(await page.locator("#swiss-predictions").innerText(), /21,869 · 100.0%/);
      assert.match(await page.locator("#swiss-all").innerText(), /48.5%/);
      assert.match(await page.locator("#swiss-cohort").innerText(), /294 separate sites/);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), true);
      assert.deepEqual(errors, []);
      assert(requests.every(([method, address]) => method === "GET" && new URL(address).origin === url.origin));
      if (process.env.QA_SCREENSHOTS) {
        await page.getByLabel("Door type", {exact:true}).selectOption("all");
        await page.getByLabel("Classification method").selectOption("geometryModel");
        await rasterDoor.selectOption("all");
        await page.getByText("Inspect calibration thresholds").click();
        await page.getByText("Inspect the split and exclusions").click();
        await page.evaluate(() => window.scrollTo(0,0));
        await mkdir(process.env.QA_SCREENSHOTS, {recursive:true});
        await page.screenshot({path: join(process.env.QA_SCREENSHOTS, engine + "-" + width + "-geometry.png"), fullPage:true});
      }
      console.log(engine + " " + width + "px passed CAD, split, raster, calibration, Swiss, network and viewport checks");
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
