import assert from "node:assert/strict";
import { createRequire } from "node:module";

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const engine = process.env.QA_BROWSER || "chromium";
const browser = await playwright[engine].launch(process.env.QA_BROWSER_PATH ? {executablePath:process.env.QA_BROWSER_PATH} : {});
const url = new URL("fire-links.html", process.env.QA_BASE_URL || "http://127.0.0.1:8000/");
try {
  for (const width of [320, 1440]) {
    const context = await browser.newContext({viewport:{width, height:820}, isMobile:width < 600, hasTouch:width < 600});
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", err => errors.push(err.message));
      assert.equal((await page.goto(url.href)).status(), 200);
      await page.getByLabel("Record the conclusion").waitFor();
      assert.equal(await page.locator(".fire-case:visible").count(), 1);
      await page.getByRole("button", {name:"Check conclusion"}).click();
      assert.equal(await page.locator("#feedback").innerText(), "Choose a conclusion first.");
      await page.getByRole("combobox").selectOption("same");
      await page.locator("#check").click();
      assert.match(await page.locator("#feedback").innerText(), /Recheck/);
      for (const [id, answer] of [["opening-101a", "boundary"], ["opening-113a", "same"], ["opening-101b", "repeat"]]) {
        await page.locator('.ar-case-nav a[href="#'+id+'"]').click();
        await page.locator("#"+id).waitFor();
        await page.getByRole("combobox").selectOption(answer);
        await page.locator("#check").click();
        assert.match(await page.locator("#feedback").innerText(), /^Correct\./);
        assert.equal(await page.locator(".ar-case-nav a[aria-current]").getAttribute("href"), "#"+id);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await page.getByRole("link", {name:/101A · Area boundary/}).click();
      await page.locator("summary").click();
      assert.match(await page.locator("details").innerText(), /17 source line segments/);
      await page.waitForFunction(() => [...document.querySelectorAll(".fire-case img")].every(img => img.complete && img.naturalWidth > 0));
      const download = await context.request.get(new URL("data/fire-links-v26/review.json", url).href);
      assert.equal((await download.json()).manualCases, 3);
      await page.getByRole("link", {name:/Back to fire-boundary evidence/}).click();
      assert.match(page.url(), /door-recall\.html#fire$/);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
  const context = await browser.newContext({javaScriptEnabled:false});
  try {
    const page = await context.newPage();
    await page.goto(url.href);
    assert.equal(await page.locator(".fire-case:visible").count(), 3);
    assert.equal(await page.locator("#review-exercise").isVisible(), false);
  } finally { await context.close(); }
  console.log(engine+" passed the project evidence review at 320px, 1440px and without JavaScript.");
} finally { await browser.close(); }
