import assert from "node:assert/strict";
import {createRequire} from "node:module";

const engine = process.env.QA_BROWSER || "chromium";
const libraries = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const browser = await libraries[engine].launch(process.env.QA_BROWSER_PATH ? {executablePath: process.env.QA_BROWSER_PATH} : {});
const route = new URL("public-rates.html", process.env.QA_BASE_URL || "http://127.0.0.1:8000/");

async function readReceipt(page) {
  const ready = page.waitForEvent("download");
  await page.getByRole("button", {name:"Download calculation"}).click();
  const download = await ready;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString());
}

async function fits(page, width) {
  assert.ok(await page.evaluate(viewport => document.documentElement.scrollWidth <= viewport + 1, width), "Overflow at " + width);
}

try {
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({viewport:{width,height:850},isMobile:width < 500,hasTouch:width < 500,acceptDownloads:true});
    const page = await context.newPage();
    const errors = [],external = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => {if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== route.origin) external.push(r.url());});
    page.setDefaultTimeout(7000);
    try {
      await page.goto(route.href);
      const result = page.locator("#rate-result");
      await result.getByText("£61.19", {exact:true}).waitFor();
      assert.ok(await page.locator("#set-controls").isHidden());
      assert.ok(await page.locator("#kit-controls").isHidden());
      await page.getByLabel("Quantity", {exact:true}).fill("3");
      assert.match(await result.innerText(), /£183\.57[\s\S]*£438\.39[\s\S]*£254\.82/);
      await page.getByLabel("Published VAT basis").selectOption("ex");
      assert.match(await result.innerText(), /£152\.97[\s\S]*Price unavailable/);
      assert.ok(!(await result.innerText()).includes("£0.00"));
      await fits(page,width);
      await page.getByRole("button",{name:"Prehung doorset"}).click();
      await page.getByLabel("Quantity", {exact:true}).fill("1");
      await result.getByText("£541.00",{exact:true}).waitFor();
      await page.locator("#check-d02").click();
      await page.locator("#d02-result").getByText(/nominal width and height match/).waitFor();
      const receipt = await readReceipt(page);
      assert.equal(receipt.lines[0].sku,"WPFD1G926-Fire-Set");
      assert.equal(receipt.workedCaseComparison.appliedBudgetRate,null);
      assert.equal(receipt.workedCaseComparison.requiredFire,"FD60S");
      assert.equal(receipt.workedCaseComparison.requiredAcousticDb,35);
      await page.getByLabel("Door leaf size").selectOption("set-686");
      assert.equal(await page.locator("#d02-result").innerText(),"");
      await page.locator("#check-d02").click();
      await page.locator("#d02-result").getByText(/nominal size differs/).waitFor();
      await result.getByText("£532.00",{exact:true}).waitFor();
      await fits(page,width);
      await page.getByRole("button",{name:"Pocket kit"}).click();
      assert.equal(await page.getByLabel("Published VAT basis").inputValue(),"ex");
      await result.getByText("£608.00",{exact:true}).waitFor();
      await page.getByLabel("Quantity", {exact:true}).fill("2");
      await page.getByLabel("Door width (mm)").fill("927");
      await result.getByText("£1,608.00",{exact:true}).waitFor();
      await page.getByLabel("Door width (mm)").fill("1251");
      await result.getByText(/no matching row/).waitFor();
      assert.equal((await readReceipt(page)).lines.length,0);
      await page.getByLabel("Quantity", {exact:true}).fill("0");
      assert.ok(await page.locator("#download").isDisabled());
      await fits(page,width);
      assert.deepEqual(errors,[]);
      assert.deepEqual(external,[]);
      console.log(engine + " " + width + "px: closer channels, both doorset holds, kit widths and downloaded receipts passed.");
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
