/**
 * Browser workflow smoke checks. Install Playwright and its Chromium build, or
 * set PLAYWRIGHT_PATH and QA_BROWSER_PATH for an existing installation.
 * QA_BASE_URL may point to a Pages deployment; by default serve site/ locally.
 */
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp, readFile, rm, stat, writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {createRequire} from "node:module";
import {extname, resolve, sep} from "node:path";
import {fileURLToPath} from "node:url";

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_PATH || "playwright");
const root = fileURLToPath(new URL("../site/", import.meta.url));
const planPath = resolve(root, "sample/plan.png");

async function localServer() {
  const types = {".html": "text/html", ".mjs": "text/javascript", ".css": "text/css",
    ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
    ".txt": "text/plain", ".csv": "text/csv"};
  const server = createServer(async (request, response) => {
    try {
      const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      const name = resolve(root, "." + (path === "/" ? "/index.html" : path));
      if (!name.startsWith(resolve(root) + sep) || !(await stat(name)).isFile()) {
        response.writeHead(404).end();
        return;
      }
      response.setHeader("content-type", types[extname(name)] || "application/octet-stream");
      response.end(await readFile(name));
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((ok, fail) => {server.once("error", fail); server.listen(0, "127.0.0.1", ok);});
  return {url: "http://127.0.0.1:" + server.address().port + "/", close: () => server.close()};
}

async function checkWidth(page, stage) {
  const dimensions = await page.evaluate(() => ({
    actual: document.documentElement.scrollWidth,
    available: document.documentElement.clientWidth
  }));
  assert(dimensions.actual <= dimensions.available + 1, stage + " exceeds viewport: " + JSON.stringify(dimensions));
}

async function contents(downloadPromise) {
  const download = await downloadPromise;
  const chunks = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk);
  assert.equal(await download.failure(), null);
  return {name: download.suggestedFilename(), text: Buffer.concat(chunks).toString("utf8")};
}

async function navigation(page) {
  const nav = page.getByRole("navigation", {name: "Main navigation"});
  await nav.getByRole("link", {name: "Methods"}).click();
  await page.locator("#methods h1").waitFor({state: "visible"});
  const pooled = page.getByRole("table", {name: "Pooled door detection results"});
  await pooled.waitFor({state: "visible"});
  assert.match(await pooled.innerText(), /Leaf and arc/);
  await page.getByText("Results by drawing", {exact: true}).click();
  const cases = page.getByRole("table", {name: "Leaf-and-arc detector by drawing"});
  assert.equal(await cases.getByRole("row").count(), 6);
  await page.getByLabel("Enquiry text").fill("qxyz qabc");
  await page.getByRole("button", {name: "Suggest a team"}).click();
  await page.getByText(/Manual triage required/).waitFor({state: "visible"});
  await page.getByRole("button", {name: "Try a missed enquiry"}).click();
  await page.getByText(/author-labelled reader/).waitFor({state: "visible"});
  await checkWidth(page, "Methods");
  await nav.getByRole("link", {name: "Field notes"}).click();
  await page.locator("#fieldnotes h1").waitFor({state: "visible"});
  assert(await page.locator("#resource-links a").count() >= 3);
  await checkWidth(page, "Field notes");
  await nav.getByRole("link", {name: "Workspace"}).click();
  await page.locator("#workspace").waitFor({state: "visible"});
}

async function imageDecode(page) {
  const sample = await page.evaluate(async () => {
    const {analysePlan} = await import(new URL("./vision.mjs", document.baseURI));
    const path = new URL("./sample/plan.png", document.baseURI);
    const bytes = await (await fetch(path)).arrayBuffer();
    const src = URL.createObjectURL(new Blob([bytes], {type: "image/png"}));
    try {
      const authored = await analysePlan(path, {sample: true});
      const visitor = await analysePlan(src);
      const blank = document.createElement("canvas");
      blank.width = 100;
      blank.height = 80;
      const context = blank.getContext("2d");
      context.fillStyle = "white";
      context.fillRect(0, 0, 100, 80);
      const jpegBlob = await new Promise(ok => blank.toBlob(ok, "image/jpeg"));
      const jpeg = URL.createObjectURL(jpegBlob);
      const corrupt = URL.createObjectURL(new Blob(["invalid PNG"], {type: "image/png"}));
      try {
        const jpegPlan = await analysePlan(jpeg);
        let rejected = false;
        try { await analysePlan(corrupt); } catch (error) { rejected = /PNG or JPEG/.test(error.message); }
        return {width: authored.width, height: authored.height,
          sample: authored.detections.map(d => d.id).sort(), visitor: visitor.detections.map(d => d.id),
          jpegMarks: jpegPlan.detections.length, corruptRejected: rejected};
      } finally {
        URL.revokeObjectURL(jpeg);
        URL.revokeObjectURL(corrupt);
      }
    } finally {
      URL.revokeObjectURL(src);
    }
  });
  assert.deepEqual(sample, {width: 920, height: 480, sample: ["D01", "D02", "D03", "D04"], visitor: [null, null, null, null], jpegMarks: 0, corruptRejected: true});
}

async function checkSqlHandover(exported) {
  const directory = await mkdtemp(resolve(tmpdir(), "leafline-smoke-"));
  const archive = resolve(directory, "handover.json");
  const db = resolve(directory, "review.sqlite");
  const importer = fileURLToPath(new URL("../research/handover.py", import.meta.url));
  try {
    await writeFile(archive, exported);
    const run = args => execFileSync(process.env.PYTHON || "python3", [importer, ...args], {encoding: "utf8"});
    run(["import", archive, "--db", db]);
    const issues = run(["issues", "--db", db]);
    assert.match(issues, /D02/);
    assert.match(issues, /FD60S/);
  } finally {
    await rm(directory, {recursive: true, force: true});
  }
}

const clickAction = (page, action) => page.locator('[data-act="' + action + '"]').click();
const tab = (page, name) => page.locator('[data-tab="' + name + '"]').click();

async function enterRates(page) {
  for (const [key, value] of Object.entries({leaf: "100", frame: "40", hardware: "10",
    hours: "2", hourly: "25", markup: "10"})) {
    await page.locator('#rate-form [name="' + key + '"]').fill(value);
  }
  await page.locator("#rate-form button").click();
}

async function saveDownload(page, action) {
  const started = page.waitForEvent("download");
  await clickAction(page, action);
  return contents(started);
}

async function sampleWorkflow(page, savePath) {
  await page.getByRole("button", {name: "D02 drawing mark"}).waitFor();
  assert.equal(await page.locator("[data-marker]").count(), 4);
  assert.equal(await page.locator(".register .pill").allTextContents().then(xs => xs.join()), "Aligned,Clarify,Clarify,Aligned");
  await checkWidth(page, "Opening register");
  await clickAction(page, "sources");
  const source = page.getByRole("dialog", {name: "Pack sources"});
  assert.match(await source.getByLabel("schedule.csv").inputValue(), /D02,Consultation room/);
  assert.match(await source.getByLabel("specification.txt").inputValue(), /D02: Fire FD60S/);
  await page.getByRole("button", {name: "Close dialog"}).click();
  await page.getByRole("button", {name: "D02 drawing mark"}).click();
  assert.match(await page.locator("#door-detail .notice").innerText(), /FD30S.*FD60S/);
  await clickAction(page, "note");
  await page.locator("#note-role").selectOption("Compliance");
  await page.locator("#note").fill("Request the governing source for D02 before costing.");
  await page.locator("#note-form button").click();
  assert.match(await page.locator("#door-detail .pill").innerText(), /Clarify/);
  await clickAction(page, "to-budget");
  await enterRates(page);
  assert(await page.locator('[data-act="quote"]').isDisabled(), "A priced, held line cannot be exported alone");
  assert.match(await page.locator("#content").innerText(), /Included subtotal £0.00/);
  await page.locator("#row-select").selectOption("0");
  await enterRates(page);
  assert.match(await page.locator("#content").innerText(), /Included subtotal £220.00/);
  assert.match(await page.locator("#content").innerText(), /1 of 4 lines included/i);
  await checkWidth(page, "Budget");
  const quote = await saveDownload(page, "quote");
  assert.equal(quote.name, "leafline-budget.csv");
  assert.match(quote.text, /"D01".*"Included".*"220.00"/);
  assert.match(quote.text, /"D02".*"Clarification required"/);
  await tab(page, "handover");
  await page.getByText("Request the governing source for D02 before costing.", {exact: false}).waitFor();
  await checkWidth(page, "Handover");
  const rfi = await saveDownload(page, "rfi");
  assert.match(rfi.text, /"D02".*"fire".*"Compliance".*FD60S/);
  const handover = await saveDownload(page, "handover");
  const json = JSON.parse(handover.text);
  assert.equal(json.schema, "leafline.handover.v1");
  assert.equal(json.budget.subtotal, 220);
  assert.equal(json.budget.lines.find(line => line.door === "D02").included, false);
  assert.equal(json.source.plan.marks.length, 4);
  assert.match(json.source.plan.sha256, /^[a-f0-9]{64}$/);
  if (savePath) await writeFile(savePath, handover.text);
  await checkSqlHandover(handover.text);

  await tab(page, "review");
  await clickAction(page, "revise");
  const before = await page.locator("#rev-spec").inputValue();
  await page.locator("#rev-spec").fill(before.replace("D02: Fire FD60S", "D02: Fire FD30S"));
  await page.locator("#rev-note").fill("Synthetic revision test. The governing source now states FD30S for D02.");
  await page.locator("#revision-form button").click();
  assert.match(await page.locator("#pack-meta").innerText(), /Review 2/);
  assert.match(await page.locator("[data-row='1']").innerText(), /Aligned/);
  await tab(page, "budget");
  assert.match(await page.locator("#content").innerText(), /Included subtotal £0.00/);
  assert(await page.locator('[data-act="quote"]').isDisabled());
}

async function visitorWorkflow(page) {
  const csv = resolve(root, "sample/schedule.csv");
  const spec = resolve(root, "sample/specification.txt");
  await page.locator("#import-btn").click();
  await page.locator("#import-name").fill("Visitor QA case");
  await page.locator("#import-csv").setInputFiles(csv);
  await page.locator("#import-spec").setInputFiles(spec);
  await page.locator("#import-plan").setInputFiles({name:"invalid.png",mimeType:"image/png",buffer:Buffer.from("invalid")});
  await page.locator("#import-form button[type='submit'], #import-form button:not([type])").first().click();
  await page.locator("#dialog-error").filter({hasText:/PNG or JPEG/}).waitFor();
  await page.locator("#import-plan").setInputFiles([]);
  await page.locator("#import-form button:not([type])").click();
  await page.locator("#pack-title").filter({hasText:"Visitor QA case"}).waitFor();
  assert.match(await page.locator("#pack-status").innerText(), /drawing is needed/i);
  await tab(page, "budget");
  await enterRates(page);
  assert(await page.locator('[data-act="quote"]').isDisabled(), "A missing drawing must hold the budget");
  await page.locator("#import-btn").click();
  await page.locator("#import-name").fill("Visitor QA case");
  await page.locator("#import-csv").setInputFiles(csv);
  await page.locator("#import-spec").setInputFiles(spec);
  await page.locator("#import-plan").setInputFiles(planPath);
  await page.locator("#import-form button:not([type])").click();
  await page.getByRole("button", {name:"Unlinked candidate drawing mark"}).first().waitFor();
  await page.locator("#pack-title").filter({hasText:"Visitor QA case"}).waitFor();
  assert.match(await page.locator("#pack-status").innerText(), /4 drawing candidates/);
  assert.equal(await page.getByRole("button", {name:"Unlinked candidate drawing mark"}).count(),4);
  await clickAction(page, "draw-links");
  await page.locator("#draw-id").selectOption("D01");
  await page.locator("#draw-note").fill("Checked tag D01 and the corresponding swing.");
  await page.locator("#drawing-form button").click();
  assert.equal(await page.getByRole("button", {name:"D01 drawing mark"}).count(),1);
  assert.match(await page.locator("#pack-status").innerText(), /3 drawing candidates/);
  await clickAction(page, "draw-links");
  await page.locator("#draw-index").selectOption("new");
  await page.locator("#draw-x").fill("70");
  await page.locator("#draw-y").fill("80");
  await page.locator("#draw-id").selectOption("D04");
  await page.locator("#draw-note").fill("Synthetic manual-mark test.");
  await page.locator("#drawing-form button").click();
  await page.getByRole("button", {name:"D04 drawing mark"}).waitFor();
  await checkWidth(page, "Imported pack");
  await page.locator("#import-btn").click();
  await clickAction(page, "reset-sample");
  await clickAction(page, "confirm-reset");
  await page.getByRole("button", {name:"D02 drawing mark"}).waitFor();
  assert.equal(await page.locator(".register .pill").allTextContents().then(xs=>xs.join()), "Aligned,Clarify,Clarify,Aligned");
}

async function englishImport(page) {
  const general = "Please confirm the installation sequence for the whole corridor.";
  const enquiry = (await readFile(resolve(root, "sample/enquiry.txt"), "utf8")).trimEnd() + "\n" + general;
  await page.locator("#import-btn").click();
  await page.locator("#import-name").fill("English enquiry QA");
  await page.locator("#import-csv").setInputFiles(resolve(root, "sample/schedule.csv"));
  await page.locator("#import-spec").setInputFiles({name:"english.txt",mimeType:"text/plain",buffer:Buffer.from(enquiry)});
  await page.locator("#import-natural").check();
  await page.locator("#import-plan").setInputFiles(planPath);
  await page.locator("#import-form button:not([type])").click();
  await page.locator("#pack-title").filter({hasText:"English enquiry QA"}).waitFor();
  for (const [index, id] of ["D01","D02","D03","D04"].entries()) {
    await clickAction(page,"draw-links");
    await page.locator("#draw-index").selectOption(String(index));
    await page.locator("#draw-id").selectOption(id);
    await page.locator("#draw-note").fill("Verified the opening on the authored test drawing.");
    await page.locator("#drawing-form button").click();
  }
  const held = page.locator("#pack-status p");
  assert.equal(await held.count(), 1, "Only the unparsed general instruction should hold the pack");
  assert((await held.innerText()).includes(general));
  assert.match(await held.innerText(), /line 9/);
  assert.match(await page.locator('[data-row="0"]').innerText(), /Pack hold/);
  await page.locator('[data-row="1"]').click();
  const evidence = page.locator("#door-detail .source-card").filter({hasText:"Door D02 is specified as FD60S"});
  await evidence.getByText("Extracted fields", {exact:true}).click();
  assert.match(await evidence.innerText(), /fire · .*FD60S.*line 3/i);
  assert.match(await evidence.innerText(), /acoustic · .*35 dB.*line 3/i);
  assert.match(await page.locator("#door-detail .notice").innerText(), /FD30S.*FD60S/);
  await tab(page, "budget");
  await enterRates(page);
  assert(await page.locator('[data-act="quote"]').isDisabled());
  await tab(page, "handover");
  const handover = JSON.parse((await saveDownload(page,"handover")).text);
  const d02 = handover.rows.find(row => row.id === "D02");
  assert.match(handover.source.specification.grammar, /supported English/);
  assert.equal(d02.specs[0].provenance.fire.line, 3);
  assert(d02.specs[0].text.includes(d02.specs[0].provenance.fire.text));
  assert.equal(handover.budget.lines.find(line => line.door === "D02").included, false);
  assert(handover.packHolds.some(reason => reason.includes(general)));
}

const configured = process.env.QA_BASE_URL;
const local = configured ? null : await localServer();
const base = new URL(configured || local.url);
const browser = await chromium.launch({headless:true,
  ...(process.env.QA_BROWSER_PATH ? {executablePath:process.env.QA_BROWSER_PATH} : {})});
try {
  for (const viewport of [{width:1440,height:900},{width:390,height:844},{width:320,height:740}]) {
    const mobile = viewport.width < 600;
    const context = await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,acceptDownloads:true});
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const failures = [];
    page.on("pageerror", error => failures.push(error.message));
    try {
      await page.goto(base.href, {waitUntil:"networkidle"});
      assert.match(await page.title(), /Leafline/);
      await checkWidth(page, "Landing page");
      await imageDecode(page);
      await navigation(page);
      await sampleWorkflow(page, !mobile && process.env.QA_EXPORT_PATH);
      await visitorWorkflow(page);
      if (viewport.width === 390) {
        await englishImport(page);
        console.log("PASS English enquiry evidence, opening conflict and general-instruction pack hold");
      }
      assert.deepEqual(failures, []);
      console.log("PASS "+viewport.width+"×"+viewport.height+" review, budget, hold, revision, import, handover and SQLite");
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  local?.close();
}
