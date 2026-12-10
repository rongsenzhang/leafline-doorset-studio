/** Run against a locally served site/ or a published Pages URL supplied in QA_BASE_URL. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const playwright = require(process.env.PLAYWRIGHT_PATH || "playwright");
const engine = process.env.QA_BROWSER || "chromium";
const base = new URL(process.env.QA_BASE_URL || "http://127.0.0.1:8000/");
const browser = await playwright[engine].launch({
  headless: true,
  ...(process.env.QA_BROWSER_PATH && { executablePath: process.env.QA_BROWSER_PATH }),
});

async function checkWidth(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1),
    "The page should fit the viewport without horizontal scrolling");
}

async function exportFile(page, kind) {
  const pending = page.waitForEvent("download");
  await page.locator('[data-case-export="' + kind + '"]').click();
  const download = await pending;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  assert.equal(await download.failure(), null);
  return { text: Buffer.concat(chunks).toString("utf8"), name: download.suggestedFilename() };
}

async function screenshot(page, label) {
  if (!process.env.QA_SCREENSHOTS) return;
  await mkdir(process.env.QA_SCREENSHOTS, { recursive: true });
  await page.screenshot({path: join(process.env.QA_SCREENSHOTS, engine + "-" + page.viewportSize().width + "-" + label + ".png")});
}

async function checkCases(viewport) {
  const mobile = viewport.width < 600;
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [], writes = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", request => { if (!["GET", "HEAD"].includes(request.method())) writes.push(request.method()); });
    await page.goto(base.href);
    await page.locator(".hero a[href='#case-D02']").click();
    const stage = name => page.locator('[data-case-stage="' + name + '"]').waitFor();
    const advance = () => page.locator('[data-case-action="advance"]').click();
    const line = id => page.locator('[data-case-budget-line="' + id + '"]');
    const evidence = page.locator(".qc-evidence");
    await stage("conflict");
    assert.match(await evidence.innerText(), /FD30S/);
    assert.match(await evidence.innerText(), /FD60S/);
    assert.match(await line("D01").innerText(), /£220\.00/);
    assert.match(await line("D02").innerText(), /Excluded/);
    assert.equal(await page.getByRole("button", { name: "Rev C", exact: true }).isDisabled(), true);
    await checkWidth(page);
    await screenshot(page, "d02-conflict");
    await advance();
    await stage("rfi-open");
    const openRfi = await exportFile(page, "rfi");
    assert.match(openRfi.text, /"open"/);
    await advance();
    await stage("revision-applied");
    assert.match(await line("D02").innerText(), /Excluded/);
    await page.locator('[data-case-revision="B"]').click();
    assert.match(await evidence.innerText(), /FD30S/);
    await page.locator('[data-case-revision="C"]').click();
    assert.match(await evidence.innerText(), /FD60S/);
    await page.reload();
    await stage("revision-applied");
    await advance();
    await stage("repriced");
    assert.match(await line("D01").innerText(), /£220\.00/);
    assert.match(await line("D02").innerText(), /£343\.75/);
    assert.match(await page.locator(".qc-money").innerText(), /£563\.75/);
    assert.match(await page.locator(".qc-states").innerText(), /technical review/i);
    await checkWidth(page);
    const budget = await exportFile(page, "budget");
    assert.match(budget.text, /"D01"[^\r\n]*"220\.00"/);
    assert.match(budget.text, /"D02"[^\r\n]*"343\.75"/);
    const rfi = await exportFile(page, "rfi");
    assert.match(rfi.text, /"answered"/);
    assert.match(rfi.text, /Rev C/);
    const handover = JSON.parse((await exportFile(page, "handover")).text);
    assert.equal(handover.schema, "leafline.worked-quote.v2");
    assert.deepEqual(handover.snapshots.map(s => s.subtotalPence), [22000, 22000, 22000, 56375]);
    assert.equal(handover.current.deltaPence, 34375);
    assert.equal(handover.current.approval.production, false);
    assert.equal(handover.current.approval.customerQuote, false);
    await page.locator('.qc-next a[href="#case-D05"]').click();
    const panel = page.locator(".hardware-result");
    const outcome = () => panel.getAttribute("data-outcome");
    await page.locator('[data-outcome="hold"]').waitFor();
    assert.match(await panel.innerText(), /50 mm over/);
    assert.match(await panel.innerText(), /6 kg over/);
    await checkWidth(page);
    await screenshot(page, "d05-hold");
    await page.locator("[data-width-mm]").fill("1100");
    await page.locator("[data-weight-kg]").fill("80");
    assert.equal(await outcome(), "within");
    await page.locator("[data-width-mm]").fill("1101");
    assert.equal(await outcome(), "hold");
    await page.locator("[data-width-basis]").selectOption("opening");
    assert.equal(await outcome(), "clarify");
    await page.locator("[data-width-basis]").selectOption("leaf");
    await page.locator("[data-width-mm]").fill("1100");
    await page.locator("[data-weight-kg]").fill("");
    assert.equal(await outcome(), "clarify");
    await page.getByRole("button", {name:"Reset D05 example"}).click();
    assert.equal(await outcome(), "hold");
    await page.locator('.case-switch a[href="#case-D02"]').click();
    await stage("repriced");
    await page.locator('[data-case-action="reset"]').click();
    await page.locator('[data-case-action="confirm-reset"]').click();
    await stage("conflict");
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
    console.log("PASS " + engine + " " + viewport.width + "×" + viewport.height + " · D02 revision, rates, 3 downloads and replay · D05 limits, missing and wrong dimension");
  } finally {
    await context.close();
  }
}

try {
  for (const viewport of [{width:1440,height:900}, {width:390,height:844}, {width:320,height:740}]) {
    await checkCases(viewport);
  }
  const context = await browser.newContext({javaScriptEnabled:false, viewport:{width:390,height:844}});
  const page = await context.newPage();
  await page.goto(base.href + "#case-D02");
  const summary = page.locator("#quote-case .case-summary");
  assert.match(await summary.innerText(), /FD30S.*FD60S/s);
  assert.match(await summary.innerText(), /£220\.00/);
  await checkWidth(page);
  await context.close();
  console.log("PASS JavaScript-disabled D02 evidence and starting subtotal");
} finally {
  await browser.close();
}
