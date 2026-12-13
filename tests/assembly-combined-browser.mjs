import assert from "node:assert/strict";
import { createRequire } from "node:module";

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const engine = process.env.QA_BROWSER || "chromium";
const base = new URL(process.env.QA_BASE_URL || "http://127.0.0.1:8000/");
const url = new URL("assembly.html#combined", base).href;
const browser = await playwright[engine].launch(process.env.QA_BROWSER_PATH ? { executablePath: process.env.QA_BROWSER_PATH } : {});
try {
  for (const width of [320, 390, 1440]) {
    const context = await browser.newContext({ viewport:{width, height:850}, hasTouch:width<600, isMobile:width<600 });
    try {
      const page = await context.newPage();
      const errors = [];
      page.setDefaultTimeout(15000);
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(new URL("index.html#case-D05", base).href);
      await page.locator("[data-width-mm]").fill("1000");
      await page.locator("[data-weight-kg]").fill("72");
      assert.match(await page.locator("#hardware-result-title").innerText(), /review required/);
      assert.match(await page.locator(".hardware-action").innerText(), /unpriced/);
      assert.match(await page.locator(".hardware-variant").innerText(), /ZDC0024A.*950 mm and 60 kg/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.locator("[data-mounting-example]").click();
      await page.waitForURL(url);
      const root = page.locator("#combined");
      const check = id => root.locator('[data-id="' + id + '"]');
      const field = key => root.locator("#combined-" + key);
      const preset = name => root.locator('[data-example="' + name + '"]');
      const status = () => root.locator(".ar-ledger").getAttribute("data-status");
      await field("opening").waitFor();
      assert.equal(await status(), "hold");
      assert.match(await check("closer").innerText(), /950 mm and 72 kg exceeds 60 kg/);
      assert.match(await check("pair").innerText(), /threshold seal/);
      await check("closer").locator("summary").click();
      assert.match(await check("closer").locator("a").getAttribute("href"), /zoohardware/);
      await field("closer").selectOption("ZDC0024");
      assert.equal(await check("closer").getAttribute("data-state"), "missing");
      await preset("earlier").click();
      assert.match(await check("route").innerText(), /Prior notice/);
      await preset("revised").click();
      assert.equal(await status(), "review");
      await field("heightMm").fill("2800");
      assert.equal(await check("size").getAttribute("data-state"), "outside");
      await field("heightMm").fill("2100");
      await field("opening").fill("=A1");
      assert.equal(await root.locator(".ar-handover").isVisible(), false);
      await field("opening").fill("113.A");
      await root.locator("summary").filter({hasText:"Fire and smoke records"}).click();
      await field("classificationRef").fill("");
      assert.equal(await status(), "clarify");
      await field("classificationRef").fill("Demo-EN-02");
      assert.equal(await status(), "review");
      await page.reload();
      assert.equal(await field("opening").inputValue(), "113.A");
      assert.equal(await status(), "review");
      if (width < 600) {
        await root.locator(".ar-jump").click();
        assert.equal(await page.evaluate(() => document.activeElement.tagName), "H3");
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await root.locator(".ar-handover").click();
      await page.locator("#record-title").getByText(/113\.A/).waitFor();
      const waiting = page.waitForEvent("download");
      await page.locator('[data-export="trace"]').click();
      const parts = [];
      for await (const part of await (await waiting).createReadStream()) parts.push(part);
      const trace = JSON.parse(Buffer.concat(parts));
      assert.equal(trace.original.schema, "leafline.combined-inputs.v2.8");
      assert.equal(trace.original.inputs.opening, "113.A");
      assert.equal(trace.original.inputs.classificationRef, "Demo-EN-02");
      assert.equal(trace.authority.production, false);
      await page.goto(url);
      assert.equal(await field("opening").inputValue(), "113.A");
      await root.getByRole("button", { name: "Reset this example" }).click();
      assert.equal(await status(), "hold");
      await page.locator('.ar-case-nav a[href="#D08"]').click();
      await page.locator("#D08 .ar-ledger").waitFor();
      assert.deepEqual(errors, []);
      console.log("PASS " + engine + " " + width + " · combined evidence, transition, retained edits and traced handover");
    } finally {
      await context.close();
    }
  }
  const page = await browser.newPage({javaScriptEnabled:false});
  await page.goto(url);
  assert.match(await page.locator("#combined .ar-static").innerText(), /Initial finding · Hold/);
  console.log("PASS " + engine + " · combined case fallback and original sources without JavaScript");
} finally {
  await browser.close();
}
