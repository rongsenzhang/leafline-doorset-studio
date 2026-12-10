/** Exercise both hosted-assistance interfaces with all inference calls intercepted. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { sources, sourceDigest } from "../worker/sources.mjs";

const require = createRequire(import.meta.url);
const playwright = require(process.env.PLAYWRIGHT_PATH || "playwright");
const engine = process.env.QA_ENGINE || "chromium";
assert(["chromium", "webkit"].includes(engine));
const root = fileURLToPath(new URL("../site/", import.meta.url));
const types = {
  ".html": "text/html",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json",
};

async function serve() {
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(
        new URL(request.url, "http://localhost").pathname,
      );
      const file = resolve(
        root,
        "." + (pathname === "/" ? "/index.html" : pathname),
      );
      if (!file.startsWith(resolve(root) + sep)) {
        response.writeHead(404).end();
        return;
      }
      const bytes = await readFile(file);
      response
        .writeHead(200, {
          "content-type": types[extname(file)] || "text/plain",
        })
        .end(bytes);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", ok);
  });
  return {
    url: "http://127.0.0.1:" + server.address().port + "/",
    close: () => server.close(),
  };
}

const example =
  "🚪 D07 was FD30S.\nPlease price FD60S; the acoustic target is awaiting confirmation.";
const labelled = [
  ["opening", "D07", "requested"],
  ["fire", "FD30S", "superseded"],
  ["fire", "FD60S", "requested"],
  ["acoustic", "awaiting confirmation", "uncertain"],
];
const fields = labelled.map(([field, quote, context]) => {
  const start = example.indexOf(quote);
  return { field, quote, context, start, end: start + quote.length };
});
const extraction = {
  mode: "live",
  model: "mock",
  revision: "mock-r1",
  fields,
  discarded: 1,
};
function review(intent, mode) {
  return {
    mode,
    door: "D02",
    intent,
    revision: "west-wing.r1." + sourceDigest,
    model: "mock",
    summary: "Read <em>literal</em> source text.",
    nextStep: "Which revision governs the price?",
    statements: [
      { text: "The schedule and specification differ.", refs: ["S1", "S2"] },
    ],
    citations: sources.D02,
  };
}

async function test(browser, base) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const calls = [];
    const savedFixture = JSON.parse(await readFile(resolve(root,"sample/worked-extraction.json"),"utf8"));
    let simulateWrongExample = false;
    let mocked = { status: 200, body: extraction };
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (simulateWrongExample && url.pathname.endsWith("/sample/worked-extraction.json")) {
        return route.fulfill({status:200,contentType:"application/json",
          body:JSON.stringify({...savedFixture,text:"An unrelated enquiry must not be shown."})});
      }
      if (["/extract", "/review", "/health"].includes(url.pathname)) {
        const cors = {
          "Access-Control-Allow-Origin": base.origin,
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Allow-Methods": "POST, OPTIONS",
        };
        if (request.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers: cors });
        calls.push({
          path: url.pathname,
          method: request.method(),
          body: request.postDataJSON(),
        });
        return route.fulfill({
          status: mocked.status,
          headers: { ...cors, "Content-Type": "application/json" },
          body: JSON.stringify(mocked.body),
        });
      }
      // Even when pointed at production, only same-origin static reads may use the network.
      if (
        url.origin === base.origin &&
        ["GET", "HEAD"].includes(request.method())
      )
        return route.continue();
      return route.abort("blockedbyclient");
    });
    const failed = [];
    page.on("pageerror", (e) => failed.push(e.message));
    const at = (hash) =>
      page.goto(new URL(hash, base).href, { waitUntil: "networkidle" });
    const text = page.getByLabel("Enquiry excerpt", { exact: true });
    const check = page.getByRole("checkbox", {
      name: "I agree to send this excerpt to OpenAI.",
    });
    const send = page.getByRole("button", { name: "Send excerpt to OpenAI" });
    const saved = page.locator("#enquiry .recorded-excerpt");
    const savedToggle = saved.getByText("View recorded D07 extraction",{exact:true});
    const outcome = page.locator('#enquiry [role="status"]');
    const returnsStatus = async (status, regex) => {
      await status.filter({ hasText: regex }).waitFor();
    };
    const submit = async () => {
      await check.check();
      await send.click();
    };
    await at("#enquiry");
    await send.waitFor({ state: "visible" });
    assert(await send.isDisabled());
    const allowance = page.locator("#enquiry form").getByText(/All visitors share 30 live extraction attempts per day.*00:00 UTC/);
    assert(await allowance.isVisible());
    assert(await allowance.evaluate(el=>el.nextElementSibling?.matches("label.excerpt-consent")));
    assert.equal(await text.inputValue(), savedFixture.text);
    await text.fill(example);
    await savedToggle.click();
    await saved.getByText(/Recorded on .*D07 sample/).waitFor();
    assert.equal(await saved.locator(".recorded-source").textContent(),savedFixture.text);
    await saved.getByText(/new request still names D07.*second occurrence has no model citation/).waitFor();
    assert.match(await saved.locator(".excerpt-unknowns").innerText(),/Only superseded citations.*opening id/i);
    assert.equal(await text.inputValue(),example);
    assert(!(await check.isChecked()));
    assert.equal(calls.length,0);
    const savedRows=saved.locator(".excerpt-grid li");
    for(const [value,contextLabel] of [["FD30S","superseded"],["FD60S","requested"]]){
      const record=savedRows.filter({has:page.getByText(value,{exact:true})});
      assert.equal(await record.getAttribute("data-context"),contextLabel);
      assert.match(await record.innerText(),/Method ·/);
    }
    await savedToggle.click();
    await check.check();
    await text.fill("too short");
    assert(!(await check.isChecked()));
    await check.check();
    assert(await send.isDisabled());
    await text.fill(example);
    assert(!(await check.isChecked()));
    assert.deepEqual(calls, []);
    await submit();
    await returnsStatus(outcome, /Live extraction/);
    assert.deepEqual(calls, [
      { path: "/extract", method: "POST", body: { text: example } },
    ]);
    const rows = page.locator("#enquiry .excerpt-result .excerpt-grid li");
    assert.equal(await rows.count(), fields.length);
    for (const field of fields) {
      const record = rows.filter({
        has: page.locator("blockquote", { hasText: field.quote }),
      });
      assert.equal(
        await record.locator("blockquote").innerText(),
        example.slice(field.start, field.end),
      );
      assert(
        (await record.innerText()).includes(
          "[" + field.start + ", " + field.end + ")",
        ),
      );
      assert.equal(await record.getAttribute("data-context"), field.context);
    }
    assert.match(
      await page.locator(".excerpt-result .excerpt-unknowns").innerText(),
      /No cited value.*dimensions/i,
    );
    assert(await send.isDisabled());

    mocked.body = {
      ...extraction,
      fields: [{ ...fields[0], end: fields[0].end + 1 }],
    };
    await submit();
    await returnsStatus(outcome, /could not be traced/);
    assert.equal(await rows.count(), 0);
    mocked.body = { ...extraction, fields: [] };
    await submit();
    await page
      .getByText(
        "The service returned no source-linked fields for this excerpt.",
      )
      .waitFor();

    for (const [reason, status, expected] of [
      ["unconfigured", 503, /unconfigured/],
      ["busy", 409, /already in progress/],
      ["invalid_request", 400, /could not accept/],
      ["storage_unavailable", 503, /ledger/],
      ["upstream_unavailable", 502, /temporarily unavailable/],
      ["unverified_output", 502, /could not verify/],
      ["invalid_credential", 503, /authenticate/],
      ["provider_quota", 503, /provider quota/],
      ["provider_rate_limited", 503, /limiting/],
      ["model_unavailable", 503, /model is unavailable/],
      ["provider_access_denied", 503, /denied access/],
      ["upstream_request_rejected", 503, /rejected/],
      ["extract_daily_limit", 429, /30 shared attempts.*00:00 UTC/],
    ]) {
      if (reason === "extract_daily_limit")
        await page.clock.install({ time: new Date("2026-12-31T23:58:00Z") });
      mocked = { status, body: { error: reason } };
      await submit();
      await returnsStatus(outcome, expected);
      if (reason.startsWith("extract_")) assert(await check.isDisabled());
    }
    await context.setOffline(true);
    const beforeSaved = calls.length;
    await savedToggle.click();
    await saved.getByText(/Recorded on .*D07 sample/).waitFor();
    assert.equal(await text.inputValue(),example);
    assert.equal(calls.length,beforeSaved);
    assert(await send.isDisabled());
    await page.clock.fastForward(120001);
    await returnsStatus(outcome,/daily allowance has reset/);
    assert(await check.isEnabled());
    assert(!(await check.isChecked()));
    assert(await send.isDisabled());
    assert.equal(await text.inputValue(),example);
    assert.equal(calls.length,beforeSaved);
    await context.setOffline(false);
    simulateWrongExample=true;
    await page.reload();
    await savedToggle.click();
    await saved.getByText("The published example could not be loaded and verified.").waitFor();
    assert.equal(await saved.locator(".recorded-source").count(),0);
    simulateWrongExample=false;
    await saved.getByRole("button",{name:"Reload recorded example"}).click();
    await saved.getByText(/Recorded on .*D07 sample/).waitFor();

    const tally = calls.length;
    await at("#opening-D02");
    const panel = page.locator("#sample-assistant");
    const clarify = panel.getByRole("button", {
      name: "Draft clarification question",
    });
    await clarify.waitFor({ state: "visible" });
    assert.equal(calls.length, tally);
    mocked = { status: 200, body: review("clarify", "live") };
    await clarify.click();
    await returnsStatus(panel.getByRole("status"), /Live AI draft/);
    assert.deepEqual(calls.at(-1), {
      path: "/review",
      method: "POST",
      body: { door: "D02", intent: "clarify" },
    });
    assert.deepEqual(
      await panel.locator("blockquote").allTextContents(),
      sources.D02.map((ref) => ref.text),
    );
    assert.equal(await panel.locator(".assistant-summary em").count(), 0);
    assert.match(
      await panel.locator(".assistant-summary").innerText(),
      /<em>literal/,
    );
    mocked.body = review("handover", "cached");
    await panel.getByRole("button", { name: "Draft team handover" }).click();
    await returnsStatus(panel.getByRole("status"), /Saved AI draft/);
    const wrong = review("clarify", "live");
    wrong.citations = wrong.citations.map((c) => ({ ...c, line: 9 }));
    mocked.body = wrong;
    await clarify.click();
    await returnsStatus(panel.getByRole("status"), /could not be matched/);
    assert.equal(await panel.locator("blockquote").count(), 0);
    mocked = { status: 429, body: { error: "budget_exhausted" } };
    await clarify.click();
    await returnsStatus(panel.getByRole("status"), /allowance/);
    assert(await clarify.isDisabled());
    assert.equal(calls.filter((c) => c.path === "/health").length, 0);
    assert.deepEqual(failed, []);
    console.log(
      "PASS " +
        engine +
        " visitor consent, recorded sample after caps and offline, exact UTF-16 evidence, provider errors, two-source AI review and cache states (mocked transport).",
    );
  } finally {
    await context.close();
  }
}

const server = process.env.QA_BASE_URL ? null : await serve();
const base = new URL(process.env.QA_BASE_URL || server.url);
let browser;
try {
  browser = await playwright[engine].launch({
    headless: true,
    ...(process.env.QA_BROWSER_PATH
      ? { executablePath: process.env.QA_BROWSER_PATH }
      : {}),
  });
  await test(browser, base);
} finally {
  if (browser) await browser.close();
  server?.close();
}
