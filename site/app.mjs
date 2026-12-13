import { parsePack, estimate } from "./engine.mjs";
import { analysePlan } from "./vision.mjs";
import { renderMethods } from "./methods.mjs";
import { mountAssistant } from "./assistant-ui.mjs";
import { mountExtractor } from "./extract-ui.mjs";
import { mountQuoteCase } from "./quote-case-ui.mjs";
import { mountHardwareCase } from "./hardware-case.mjs";

const el = (id) => document.getElementById(id);
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (n) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(
    n,
  );
const repo = "https://github.com/rongsenzhang/leafline-doorset-studio";
const reviewEndpoint = "https://leafline-review-assistant.rongsenzhang-common-hours-8c01a2fc7d8b.workers.dev";
const sampleURL = (name) => new URL(`sample/${name}`, import.meta.url).href;
const roles = ["Estimating", "Sales", "Compliance", "Production", "Technical"];
const rateFields = [
  ["leaf", "Leaf or core (£)"],
  ["frame", "Frame & seals (£)"],
  ["hardware", "Hardware pack (£)"],
  ["hours", "Labour hours"],
  ["hourly", "Hourly cost (£)"],
  ["markup", "Cost markup (%)"],
];
const initial = () => ({
  title: "West Wing",
  csv: "",
  spec: "",
  csvName: "schedule.csv",
  specName: "specification.txt",
  planName: "W-101 · Rev B",
  planURL: "",
  sample: true,
  planSample: true,
  natural: false,
  rows: [],
  errors: [],
  unmatched: [],
  vision: null,
  visionError: "",
  busy: false,
  selected: 0,
  tab: "review",
  events: [],
  rates: {},
  revisions: [],
  dismissed: [],
  packRevision: 1,
});
let s = initial();
let modalReturnFocus;
let methodsLoaded = false;
let sampleStarted = false;
const caseMounts = { "#case-D02": ["quote-case", mountQuoteCase], "#case-D05": ["hardware-case", mountHardwareCase] };
const options = (items, selected) =>
  items
    .map(
      (x) =>
        `<option${x === selected ? " selected" : ""}>${escape(x)}</option>`,
    )
    .join("");
function route() {
  const hash = location.hash || "#home";
  const sections = { "#methods": "methods", "#enquiry": "methods", "#fieldnotes": "fieldnotes" };
  const activeCase = caseMounts[hash];
  const section = activeCase ? "case-reviews" : sections[hash] ?? "studio";
  for (const id of ["studio", "methods", "fieldnotes", "case-reviews"])
    el(id).hidden = id !== section;
  for (const caseHash of Object.keys(caseMounts))
    el(caseHash.slice(1)).hidden = hash !== caseHash;
  if (activeCase) {
    const [id, mount] = activeCase;
    const root = el(id);
    if (!root.dataset.mounted) {
      root.dataset.mounted = "true";
      Promise.resolve().then(() => mount(root)).catch(() => {
        delete root.dataset.mounted;
        const message = document.createElement("p");
        message.setAttribute("role", "status");
        message.textContent = "Could not open the interactive case. Reload to try again.";
        root.append(message);
      });
    }
  }
  if (section === "studio" && !sampleStarted) {
    sampleStarted = true;
    loadSample().catch((e) => {
      sampleStarted = false;
      el("content").innerHTML =
        `<p class="notice">Unable to open the sample. ${escape(e.message)}. Reload or import a local pack.</p>`;
    });
  }
  for (const link of document.querySelectorAll(".case-switch a")) {
    if (link.hash === hash) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  for (const link of document.querySelectorAll(".mast nav a")) {
    const active = link.hash === hash || link.hash === "#" + section ||
      (link.hash === "#workflow" && activeCase) ||
      (link.hash === "#workspace" && hash === "#opening-D02");
    if (active)
      link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (section === "methods" && !methodsLoaded) {
    methodsLoaded = true;
    renderMethods(el("method-content")).then(() => {
      if (location.hash === "#enquiry") el("enquiry").scrollIntoView();
    }).catch((e) => {
      methodsLoaded = false;
      el("method-content").textContent =
        "Could not load evaluation. " + e.message;
    });
  }
  if (hash === "#opening-D02") {
    if (!s.rows.length || s.busy) return;
    if (!s.sample) {
      showModal("Open the West Wing example", '<p>Your current enquiry stays in this tab. Open the original D02 discrepancy in a separate tab.</p><div class="form-actions"><a class="button main" href="./index.html#opening-D02" target="_blank" rel="noopener">Open example ↗</a></div>');
      return;
    }
    s.tab = "review";
    s.selected = s.rows.findIndex(row => row.id === "D02");
    if (s.selected < 0) s.selected = 0;
    render();
    const detail = el("door-detail");
    detail.tabIndex = -1;
    detail.focus({preventScroll:true});
    detail.scrollIntoView({block:"start"});
  } else if (hash === "#enquiry") {
    requestAnimationFrame(() => el("enquiry").scrollIntoView());
  } else if (hash === "#workspace" || hash === "#workflow")
    requestAnimationFrame(() => el(hash.slice(1)).scrollIntoView());
  else window.scrollTo(0, 0);
}
function record(role, door, action, note) {
  s.events.push({ at: new Date().toISOString(), role, door, action, note });
}
function parse() {
  const p = parsePack(s.csv, s.spec, { naturalEnglish: s.natural });
  Object.assign(s, p);
  s.selected = Math.min(s.selected, Math.max(0, s.rows.length - 1));
}
function linksFor(row) {
  return (s.vision?.detections || []).filter((d) => d.id && d.id === row.id);
}
function rowIssues(row) {
  const list = [...row.issues];
  if (!linksFor(row).length)
    list.push({
      code: "DRAWING_LINK",
      field: "plan",
      owner: "Estimating",
      message:
        "An opening on the drawing still needs to be linked to this schedule row.",
    });
  if (
    linksFor(row).length &&
    Number.isInteger(row.quantity) &&
    linksFor(row).length !== row.quantity
  )
    list.push({
      code: "DRAWING_QUANTITY",
      field: "quantity",
      owner: "Estimating",
      message:
        "Linked drawing marks total " +
        linksFor(row).length +
        ", while the schedule requests " +
        row.quantity +
        ". Reconcile the opening count.",
    });
  return list;
}
function packProblems() {
  const issues = [
    ...s.errors,
    ...s.unmatched.map(
      (u) => `Specification line ${u.line} · ${u.reason} ${u.text}`,
    ),
  ];
  if (s.busy) issues.push("Drawing analysis is running.");
  else if (!s.vision)
    issues.push(s.visionError || "A drawing is needed to reconcile openings.");
  const unassigned =
    s.vision?.detections.filter((d) => !d.id && !d.dismissed).length || 0;
  if (unassigned)
    issues.push(
      `${unassigned} drawing candidate${unassigned === 1 ? " needs" : "s need"} an opening ID or a reviewed exclusion.`,
    );
  return issues;
}
function lineState(row) {
  const issues = rowIssues(row);
  return issues.length
    ? "Clarify"
    : packProblems().length
      ? "Pack hold"
      : "Aligned";
}
const pill = (status) =>
  `<span class="pill${status === "Aligned" ? "" : " hold"}">${escape(status)}</span>`;
async function fetchText(url) {
  const r = await fetch(url);
  if (!r.ok) throw Error(`HTTP ${r.status}`);
  return r.text();
}
async function analyse(state) {
  state.busy = true;
  state.vision = null;
  state.visionError = "";
  try {
    if (state.planURL)
      state.vision = await analysePlan(state.planURL, {
        sample: state.planSample,
      });
  } catch (e) {
    state.visionError = `Drawing could not be analysed. ${e.message}`;
  }
  state.busy = false;
}
async function loadSample() {
  const [csv, spec] = await Promise.all([
    fetchText(sampleURL("schedule.csv")),
    fetchText(sampleURL("specification.txt")),
  ]);
  const next = initial();
  Object.assign(next, { csv, spec, planURL: sampleURL("plan.png") });
  replace(next);
  parse();
  const pending = analyse(next);
  render();
  const digest = fetch(next.planURL)
    .then((r) => r.arrayBuffer())
    .then(sha)
    .catch(() => null);
  await pending;
  next.planHash = await digest;
  if (s === next) {
    render();
    if (location.hash === "#opening-D02") route();
  }
}
function replace(next) {
  if (s.planURL.startsWith("blob:")) URL.revokeObjectURL(s.planURL);
  s = next;
}
function button(label, act, cls = "button secondary") {
  return `<button type="button" class="${cls}" data-act="${act}">${label}</button>`;
}
function showModal(title, html) {
  const dialog = el("modal");
  if (!dialog.open) modalReturnFocus = document.activeElement;
  el("modal-body").innerHTML =
    `<h2 id="dialog-title">${escape(title)}</h2>${html}<p class="alert" id="dialog-error" role="alert"></p>`;
  dialog.setAttribute("aria-labelledby", "dialog-title");
  if (!dialog.open) dialog.showModal();
}
function closeModal() {
  el("modal").close();
  if (modalReturnFocus?.isConnected) modalReturnFocus.focus();
}
function sourceLink(name, label) {
  return `<a href="${sampleURL(name)}" download>${label} ↓</a>`;
}
function trimNote(id) {
  const v = el(id).value.trim();
  if (!v) throw Error("Add a short note to keep this decision traceable.");
  return v;
}
function titleAndTabs() {
  el("pack-title").innerHTML = `${escape(s.title)} <em>enquiry.</em>`;
  el("pack-meta").textContent =
    (s.sample
      ? "Ground floor · Authored demonstration pack"
      : s.planSample
        ? "Revised West Wing exercise · Browser tab only"
        : "Visitor workspace · Browser tab only") +
    ` · Review ${s.packRevision}`;
  el("pack-status").innerHTML = packProblems()
    .map((x) => `<p>${escape(x)}</p>`)
    .join("");
  for (const b of document.querySelectorAll("[data-tab]"))
    b.setAttribute("aria-pressed", String(b.dataset.tab === s.tab));
}
function render() {
  titleAndTabs();
  const target = el("content");
  target.innerHTML =
    s.tab === "review"
      ? reviewView()
      : s.tab === "budget"
        ? budgetView()
        : handoverView();
  const assistant = el("sample-assistant");
  if (assistant) mountAssistant(assistant, { door: s.rows[s.selected].id, endpoint: reviewEndpoint });
}
function reviewView() {
  const active = s.rows[s.selected];
  const draw = s.vision?.detections || [];
  const sheet = s.planURL
    ? `<div class="sheet"><div class="plan-img"><img id="drawing-img" src="${escape(s.planURL)}" alt="Floor plan. The opening register provides a keyboard-accessible equivalent.">${draw.map((d, i) => (d.dismissed ? "" : `<button class="marker ${active && active.id === d.id ? "selected" : ""} ${d.id && s.rows.some((row) => row.id === d.id && lineState(row) === "Aligned") ? "" : "hold"}" style="left:${(100 * d.x) / s.vision.width}%;top:${(100 * d.y) / s.vision.height}%" data-marker="${i}" aria-label="${escape(d.id || "Unlinked candidate")} drawing mark"></button>`)).join("")}</div><div class="sheet-caption"><span>${escape(s.planName)}</span><span>${draw.filter((d) => !d.dismissed).length} marks</span></div></div>`
    : '<p class="notice">No plan supplied. Import a PNG or JPEG with the source documents to enable drawing review.</p>';
  const register = s.rows
    .map(
      (row, i) =>
        `<li><button data-row="${i}" aria-pressed="${i === s.selected}"><span class="door-id">${escape(row.id || "—")}</span><span class="room">${escape(row.location || "Unspecified location")}</span>${pill(lineState(row))}</button></li>`,
    )
    .join("");
  return `<div class="work-grid"><article class="panel"><div class="panel-head"><h3>Drawing sheet</h3><span class="micro">${s.planSample ? "W-101 / Rev B" : "Visitor drawing"}</span></div>
 <p class="vision-mode"><strong>Browser preview</strong> · Pixel matching looks for single leaves with a 90° swing in PNG or JPEG plans. ${s.planSample ? "Sample IDs use known positions." : "Link the marks to your schedule manually."} <a href="door-recall.html?example=v27#review">Review offline Python detections from an SVG →</a></p>
 ${sheet}
 <div class="inline-links">${button("Inspect sources", "sources", "textbtn")}${s.vision ? button("Review drawing links", "draw-links", "textbtn") : ""}${s.planURL ? `<a href="${escape(s.planURL)}" download="${escape(s.planSample ? "west-wing-plan.png" : s.planName)}">Download plan ↓</a>` : ""}</div></article>
 <article class="panel"><div class="panel-head"><h3>Opening register</h3><span class="micro">${s.rows.length} records</span></div><ul class="register">${register}</ul>
 <p class="hint">Select an opening to compare its drawing, schedule and specification.</p></article></div>${active ? detailView(active) : ""}`;
}
function detailView(row) {
  const issues = rowIssues(row),
    marks = linksFor(row);
  const attrs = [
    ["Fire requirement", row.fire],
    ["Acoustic target", row.acoustic == null ? null : `${row.acoustic} dB`],
    [
      "Nominal size",
      row.width && row.height ? `${row.width} × ${row.height} mm` : null,
    ],
    ["Quantity", row.quantity],
    ["Finish", row.finish],
    ["Evidence reference", row.evidence],
  ];
  const nextRow = s.rows[s.rows.indexOf(row) + 1];
  const src = s.csv
    .split(/\r\n?|\n/)
    .slice(row.sourceLine - 1, nextRow ? nextRow.sourceLine - 1 : undefined)
    .join("\n")
    .trimEnd();
  const missing = issues
    .map(
      (i) =>
        `<li><strong>${escape(i.owner)}</strong> · ${escape(i.message)}</li>`,
    )
    .join("");
  return `<article class="panel detail" id="door-detail"><div class="bar"><div><span class="kicker">Selected opening</span><h3 class="detail-title">${escape(row.id || "No ID")} <em>/</em> ${escape(row.location || "Unspecified location")}</h3></div>${pill(lineState(row))}</div>
 <div class="detail-layout"><figure class="elevation">${row.height && row.width ? `<div class="leaf-drawing" style="aspect-ratio:${row.width}/${row.height}" aria-hidden="true"></div>` : ""}<figcaption class="micro">Elevation study<br>${escape(row.width || "?")} × ${escape(row.height || "?")} mm</figcaption><p class="hint">Nominal dimensions.<br>Illustrative leaf.</p></figure><div><dl class="facts">${attrs.map(([k, v]) => `<div><dt>${k}</dt><dd>${escape(v ?? "Missing") || "Missing"}</dd></div>`).join("")}</dl>
 ${s.sample && row.id === "D02" ? '<a class="opening-shortcut" href="#case-D02">Follow this clarification through to the revised budget →</a>' : ""}
 <div class="source-card"><span class="src-ref">${escape(s.csvName)} · line ${row.sourceLine}</span><blockquote>${escape(src)}</blockquote></div>
 ${row.specs
   .map(
     (p) =>
       `<div class="source-card"><span class="src-ref">${escape(s.specName)} · line ${p.line}</span><blockquote>${escape(p.text)}</blockquote>${
         p.provenance && Object.keys(p.provenance).length
           ? `<details><summary>Extracted fields</summary><ul class="list">${Object.entries(
               p.provenance,
             )
               .map(
                 ([field, ev]) =>
                   `<li><strong>${escape(field)}</strong> · ${escape(ev.text)} · line ${ev.line}</li>`,
               )
               .join("")}</ul></details>`
           : ""
       }</div>`,
   )
   .join("")}
 <div class="source-card"><span class="src-ref">Drawing evidence</span>${marks.length ? marks.map((d) => `<p class="hint">${escape(s.planName)} · (${Math.round(d.x)}, ${Math.round(d.y)}) px · ${d.manual ? "reviewer-placed mark" : `geometric match ${Math.round(d.score * 100)}%`} · ${s.planSample && !d.reviewed && !d.manual ? "known sample label anchor" : "reviewer-linked ID"}</p>`).join("") : "Opening has no linked drawing mark."}</div></div></div>
 ${missing ? `<div class="notice"><strong>Clarification required</strong><ul class="list">${missing}</ul></div>` : `<p class="hint">The checked fields agree. Actual fire and acoustic performance requires evidence for the complete assembly and competent technical review.</p>`}
 <div class="tools">${button("Record review note", "note")}${button("Revise source text", "revise", "button lite")}${button("Open budget line →", "to-budget", "button lite")}</div>
 ${s.sample && s.planSample && !s.busy && s.vision && !s.vision.detections.some(mark => mark.reviewed || mark.manual) ? '<div id="sample-assistant"></div>' : ""}</article>`;
}
function rowSelect() {
  return `<label class="field">Opening<select id="row-select">${s.rows.map((r, i) => `<option value="${i}" ${i === s.selected ? "selected" : ""}>${escape(r.id)} · ${escape(r.location)}</option>`).join("")}</select></label>`;
}
function rateKey(row) {
  return String(row.sourceLine);
}
function priced(row) {
  return estimate(row, s.rates[rateKey(row)]);
}
function summary() {
  const lines = s.rows.map((row, i) => {
    const price = priced(row);
    const reason = rowIssues(row).length
      ? "Clarification required"
      : packProblems().length
        ? "Pack hold"
        : !price
          ? "Rates required"
          : "";
    return { row, i, price, reason };
  });
  const included = lines.filter((l) => !l.reason);
  return {
    lines,
    included,
    total:
      included.reduce((t, l) => t + Math.round(l.price.total * 100), 0) / 100,
  };
}
function budgetView() {
  const row = s.rows[s.selected];
  if (!row)
    return '<p class="notice">A valid schedule is needed to prepare a budget.</p>';
  const key = rateKey(row),
    rates = s.rates[key] || {},
    a = summary(),
    price = priced(row);
  return `<div class="stack"><div class="subgrid"><article class="panel"><span class="kicker">Estimator inputs</span><h3 class="box-title">Build a budget line</h3>${rowSelect()}<p>${pill(lineState(row))}</p>
 <p class="hint">Enter your own GBP assumptions per doorset. Prices apply only to this opening. Enter 0 for items deliberately priced at zero.</p>
 <form id="rate-form"><div class="rate-grid">${rateFields.map(([k, label]) => `<label class="field">${label}<input name="${k}" required type="number" inputmode="decimal" min="0" max="10000000" step=".01" value="${escape(rates[k] ?? "")}"></label>`).join("")}</div><div class="form-actions"><button class="button main" type="submit">Calculate line →</button></div><p id="rate-error" class="alert" role="alert"></p></form></article>
 <article class="panel"><span class="kicker">Calculation trace</span><h3 class="box-title">${escape(row.id)} <em>/</em> ${escape(row.location)}</h3><p class="hint">Quantity ${escape(row.quantity ?? "missing")}. Markup is a percentage of cost. VAT, freight, installation and unentered components are excluded.</p>${
   price
     ? `<dl class="facts">${[
         ["Materials", price.materials],
         ["Labour", price.labour],
         ["Total cost", price.cost],
         ["Markup", price.markup],
         ["Line total", price.total],
       ]
         .map(([k, v]) => `<div><dt>${k}</dt><dd>${money(v)}</dd></div>`)
         .join(
           "",
         )}</dl><p class="hint">${a.lines[s.selected].reason ? "Arithmetic preview. This line is excluded from the draft." : "Included in the internal budget draft."}</p>`
     : '<p class="notice">Awaiting six estimator inputs. This line has no price yet.</p>'
 }
 <details><summary>Calculation method</summary><p class="hint">Materials = quantity × (leaf + frame + hardware). Labour = quantity × hours × hourly cost. Markup is applied to materials plus labour. Labour and markup round to the nearest penny.</p></details>
 ${button("Check source evidence", "to-review", "textbtn")}</article></div>
 <article class="panel"><div class="panel-head"><div><span class="kicker">Internal budget draft</span><h3>Included subtotal ${money(a.total)}</h3></div><span class="micro">${a.included.length} of ${s.rows.length} lines included</span></div>${budgetTable(a)}
 <p class="hint">Excluded lines contribute nothing to the subtotal. A production release or customer quotation requires technical and commercial sign-off.</p>
 <button class="button secondary" data-act="quote" ${a.included.length ? "" : "disabled"}>Export budget CSV ↓</button></article></div>`;
}
function budgetTable(a) {
  return `<div class="table-scroll"><table><thead><tr><th>Opening</th><th>Qty</th><th>Draft status</th><th>Included GBP</th></tr></thead><tbody>${a.lines.map((l) => `<tr><td>${escape(l.row.id)}</td><td>${escape(l.row.quantity ?? "—")}</td><td>${escape(l.reason || "Included")}</td><td>${l.reason ? "—" : money(l.price.total)}</td></tr>`).join("")}</tbody></table></div>`;
}
function handoverView() {
  const a = summary();
  const all = s.rows.flatMap((r) =>
    rowIssues(r).map((i) => ({ ...i, door: r.id })),
  );
  return `<div class="stack"><div class="subgrid"><article class="panel"><span class="kicker">Handover brief</span><h3 class="box-title">Review before release</h3><p class="hint">Estimating owns the assumptions, Sales follows up with the customer, Compliance checks performance evidence, and Production confirms the buildable configuration.</p>
 <dl class="facts"><div><dt>Opening issues</dt><dd>${all.length}</dd></div><div><dt>Pack holds</dt><dd>${packProblems().length}</dd></div><div><dt>Included budget lines</dt><dd>${a.included.length} / ${s.rows.length}</dd></div></dl>
 <div class="form-actions">${button("Export handover JSON ↓", "handover", "button main")}${button("Export clarification CSV ↓", "rfi")}</div><p class="hint">JSON contains the source texts, plan identity and coordinates, current rules, inputs, calculated budget and review history. Keep the original drawing with the export.</p></article>
 <article class="panel"><span class="kicker">Open questions</span><h3 class="box-title">Clarification register</h3>${all.length || packProblems().length ? `<ul class="list">${[...packProblems().map((p) => ({ door: "Pack", owner: "Estimating", message: p })), ...all].map((i) => `<li><strong>${escape(i.door)} / ${escape(i.owner)}</strong> · ${escape(i.message)}</li>`).join("")}</ul>` : '<p class="hint">No open input discrepancies in the configured checks.</p>'}</article></div>
 <article class="panel"><div class="panel-head"><div><span class="kicker">Activity</span><h3>Review history</h3></div>${button("Add handover note", "note")}</div>${
   s.events.length
     ? s.events
         .slice()
         .reverse()
         .map(
           (e) =>
             `<div class="event"><small>${escape(e.at)} · ${escape(e.role)} · ${escape(e.door)}</small><p><strong>${escape(e.action)}</strong> · ${escape(e.note)}</p></div>`,
         )
         .join("")
     : '<p class="hint">Record a decision, revise a source or price a line to start a review trail.</p>'
 }</article></div>`;
}

function inspectSources() {
  showModal(
    "Pack sources",
    `<p>${s.sample ? "Authored exercise material. The TRAIN references are illustrative identifiers." : "Visitor-supplied documents in this tab."}</p><div class="inline-links">${sourceLink("schedule.csv", "Sample CSV")}${sourceLink("specification.txt", "Sample TXT")}${sourceLink("enquiry.txt", "English enquiry TXT")}${sourceLink("plan.png", "Sample PNG")}</div><label class="field">${escape(s.csvName)}<textarea class="mono" readonly rows="6">${escape(s.csv)}</textarea></label><label class="field">${escape(s.specName)}<textarea class="mono" readonly rows="6">${escape(s.spec)}</textarea></label>${button("Revise source text", "revise")}`,
  );
}
function noteDialog() {
  const row = s.rows[s.selected];
  showModal(
    "Record a review note",
    `<p>Record an observation or handoff. Open rule findings clear when their source discrepancy is corrected.</p>
 <form id="note-form"><label class="field">Opening<select id="note-door"><option>Whole pack</option>${options([...new Set(s.rows.map((r) => r.id).filter(Boolean))], s.tab === "handover" ? "" : row?.id)}</select></label><label class="field">Reviewer role<select id="note-role">${options(roles, "Estimating")}</select></label><label class="field">Decision or question<textarea id="note" required maxlength="2000" rows="3"></textarea></label><button class="button main">Save note</button></form>`,
  );
}
function reviseDialog() {
  showModal(
    "Revise source text",
    `<p>Make a documented correction and rerun the checks. The handover preserves the previous texts and rates. Re-enter rates against the revised pack.</p><form id="revision-form"><label class="field">Schedule CSV<textarea class="mono" rows="5" required id="rev-csv" maxlength="200000">${escape(s.csv)}</textarea></label><label class="field">Controlled specification TXT<textarea class="mono" rows="6" required id="rev-spec" maxlength="200000">${escape(s.spec)}</textarea></label><label class="check"><input type="checkbox" id="rev-natural" ${s.natural ? "checked" : ""}> Recognise supported English enquiry sentences</label><label class="field">Recorded by<select id="rev-role">${options(roles, "Estimating")}</select></label><label class="field">Basis for revision<textarea id="rev-note" required maxlength="2000" rows="2"></textarea></label><button class="button main">Recheck sources →</button></form>`,
  );
}
function importDialog() {
  showModal(
    "Import an enquiry pack",
    `<p>Use the sample formats below. Files are processed in this tab. Importing replaces the current workspace. Export its handover first to keep your work.</p><div class="inline-links">${sourceLink("schedule.csv", "CSV template")}${sourceLink("specification.txt", "TXT template")}${sourceLink("enquiry.txt", "English example")}${sourceLink("plan.png", "Test drawing")}</div>
 <p class="vision-mode">This workspace pairs CSV and TXT with an optional image preview. For other formats, <a href="intake.html">read PDF and Excel</a> or <a href="door-recall.html?example=v27#review">open an SVG with its Python detector receipt</a>.</p>
 <form id="import-form"><label class="field">Project name<input id="import-name" required maxlength="80" placeholder="Project name"></label><label class="field">Door schedule · CSV<input id="import-csv" type="file" accept=".csv,text/csv" required></label><label class="field">Specification · TXT<input id="import-spec" type="file" accept=".txt,text/plain" required></label><label class="check"><input type="checkbox" id="import-natural"> Recognise supported English enquiry sentences</label><label class="field">Floor plan · PNG or JPEG (optional)<input id="import-plan" type="file" accept="image/png,image/jpeg"></label><p class="hint">One opening ID per schedule row. Use ID-prefixed field declarations, or select the English option and follow the example sentences. Text files up to 200 KB each. Plans up to 12 MiB, 24 megapixels and 16,384 pixels per edge. An omitted plan holds the budget.</p><div class="form-actions"><button class="button main">Open imported pack →</button>${button("Restore original sample", "reset-sample", "textbtn")}</div></form>`,
  );
}
function drawingDialog(selected = 0) {
  if (!s.vision) return;
  const marks = s.vision.detections;
  showModal(
    "Review drawing links",
    `<p>Assign a marked swing to an opening after checking the drawing. An excluded candidate and its reason remain in the handover.</p>
 <div class="drawing-picker"><img id="pick-plan" src="${escape(s.planURL)}" alt="Drawing for locating a missed mark. You can also type pixel coordinates below.">${marks.map((d, i) => `<span class="pickmark ${i === selected ? "active" : ""}" style="left:${(100 * d.x) / s.vision.width}%;top:${(100 * d.y) / s.vision.height}%">${i + 1}</span>`).join("")}</div>
 <form id="drawing-form"><label class="field">Drawing candidate<select id="draw-index">${marks.map((d, i) => `<option value="${i}" ${i === selected ? "selected" : ""}>Mark ${i + 1} · ${Math.round(d.x)}, ${Math.round(d.y)} px · ${escape(d.dismissed ? "Excluded" : d.id || "Unlinked")}</option>`).join("")}<option value="new" ${selected === -1 || !marks.length ? "selected" : ""}>Add a missed opening manually</option></select></label>
 <div class="rate-grid" id="coordinate-fields" ${selected === -1 || !marks.length ? "" : "hidden"}><label class="field">X from left (px)<input type="number" min="0" max="${s.vision.width - 1}" id="draw-x"></label><label class="field">Y from top (px)<input type="number" min="0" max="${s.vision.height - 1}" id="draw-y"></label></div>
 <label class="field">Link to opening<select id="draw-id"><option value="">Exclude this candidate</option>${options([...new Set(s.rows.map((r) => r.id).filter(Boolean))], marks[selected]?.id || s.rows[s.selected]?.id)}</select></label>
 <label class="field">Review reason<input id="draw-note" required maxlength="500" placeholder="What on the drawing supports this decision?"></label><button class="button main">Save drawing review</button></form>`,
  );
}
function download(filename, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
function csvCell(value) {
  let t = String(value ?? "");
  if (/^\s*[=+\-@\t\r]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}
const asCSV = (lines) =>
  "\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";
async function exportHandover() {
  const marks = s.vision?.detections || [];
  const pack = {
    schema: "leafline.handover.v1",
    createdAt: new Date().toISOString(),
    project: s.title,
    review: s.packRevision,
    origin: s.sample ? "authored training pack" : "visitor-provided or revised",
    purpose:
      "Internal review. Actual product approval and commercial sign-off are outstanding.",
    source: {
      schedule: { name: s.csvName, text: s.csv },
      specification: {
        name: s.specName,
        text: s.spec,
        grammar: s.natural
          ? "controlled and supported English"
          : "controlled fields",
      },
      plan: {
        name: s.planName,
        sha256: s.planHash || null,
        source: s.planSample ? "bundled sample" : "visitor file",
        width: s.vision?.width || null,
        height: s.vision?.height || null,
        marks,
      },
    },
    rows: s.rows.map((r) => ({
      ...r,
      issues: rowIssues(r),
      drawingMarks: linksFor(r),
    })),
    packHolds: packProblems(),
    events: s.events,
    revisions: s.revisions,
    rates: s.rates,
    rateKey: "schedule sourceLine in current revision",
    currency: "GBP",
    budget: {
      ...budgetExport(),
      exclusions:
        "VAT, freight, installation and components outside the entered rates.",
    },
  };
  download(
    "leafline-handover.json",
    JSON.stringify(pack, null, 2),
    "application/json",
  );
}
function budgetExport() {
  const a = summary();
  return {
    subtotal: a.total,
    includedLines: a.included.length,
    lines: a.lines.map((l) => ({
      door: l.row.id,
      sourceLine: l.row.sourceLine,
      reason: l.reason,
      included: !l.reason,
      amounts: l.price,
    })),
  };
}
function exportQuote() {
  const a = summary();
  if (!a.included.length) return;
  const headers = [
    "Purpose",
    "Review",
    "Door",
    "Location",
    "Qty",
    "Status",
    "Materials GBP",
    "Labour GBP",
    "Cost GBP",
    "Markup GBP",
    "Included GBP",
    "Scope",
  ];
  const lines = a.lines.map((l) => {
    const vals = l.reason
      ? ["", "", "", "", ""]
      : [
          l.price.materials,
          l.price.labour,
          l.price.cost,
          l.price.markup,
          l.price.total,
        ].map((n) => n.toFixed(2));
    return [
      "Internal budget only",
      s.packRevision,
      l.row.id,
      l.row.location,
      l.row.quantity,
      l.reason || "Included",
      ...vals,
      "Supply budget. Excludes VAT, delivery and installation.",
    ];
  });
  lines.push([
    "Subtotal",
    s.packRevision,
    "",
    "",
    "",
    `${a.included.length} of ${s.rows.length} lines included`,
    "",
    "",
    "",
    "",
    a.total.toFixed(2),
    "Requires technical and commercial sign-off",
  ]);
  download(
    "leafline-budget.csv",
    asCSV([headers, ...lines]),
    "text/csv;charset=utf-8",
  );
}
function exportRfi() {
  const all = s.rows.flatMap((row) =>
    rowIssues(row).map((i) => [
      s.packRevision,
      row.id,
      row.sourceLine,
      i.field,
      i.owner,
      i.message,
    ]),
  );
  all.push(
    ...packProblems().map((i) => [
      s.packRevision,
      "Whole pack",
      "",
      "source",
      "Estimating",
      i,
    ]),
  );
  download(
    "leafline-clarifications.csv",
    asCSV([
      [
        "Review",
        "Opening",
        "Schedule line",
        "Field",
        "Owner",
        "Question or discrepancy",
      ],
      ...all,
    ]),
    "text/csv;charset=utf-8",
  );
}
function setTab(tab) {
  s.tab = tab;
  render();
}
function runAction(action) {
  switch (action) {
    case "sources":
      return inspectSources();
    case "note":
      return noteDialog();
    case "revise":
      return reviseDialog();
    case "draw-links":
      return drawingDialog();
    case "to-budget":
      setTab("budget");
      return el("workspace").scrollIntoView();
    case "to-review":
      setTab("review");
      return el("door-detail")?.scrollIntoView();
    case "quote":
      return exportQuote();
    case "handover":
      return exportHandover();
    case "rfi":
      return exportRfi();
    case "reset-sample":
      return showModal(
        "Restore the sample?",
        `<p>This replaces the current working pack and clears its review history. Download the handover first to keep it.</p><div class="form-actions">${button("Download current handover", "handover")}${button("Restore West Wing sample", "confirm-reset", "button main")}</div>`,
      );
    case "confirm-reset":
      closeModal();
      return loadSample();
  }
}
function bind() {
  document.addEventListener("click", async (e) => {
    if (e.target.closest('a[href="#opening-D02"]') && location.hash === "#opening-D02") {
      e.preventDefault();
      route();
      return;
    }
    const target = e.target.closest("button");
    if (!target) return;
    if (target.matches("[data-tab]")) {
      setTab(target.dataset.tab);
      return;
    }
    if (target.matches("[data-row]")) {
      s.selected = Number(target.dataset.row);
      render();
      el("door-detail").scrollIntoView({ block: "start" });
      el("door-detail").setAttribute("tabindex", "-1");
      el("door-detail").focus({ preventScroll: true });
      return;
    }
    if (target.matches("[data-marker]")) {
      const i = Number(target.dataset.marker),
        d = s.vision.detections[i];
      const row = s.rows.findIndex((r) => r.id === d.id);
      if (row < 0) {
        drawingDialog(i);
        return;
      }
      s.selected = row;
      render();
      el("door-detail").scrollIntoView();
      return;
    }
    if (target.dataset.act) {
      try {
        await runAction(target.dataset.act);
      } catch (err) {
        reportError(err);
      }
    }
  });
  el("import-btn").addEventListener("click", importDialog);
  el("close-modal").addEventListener("click", closeModal);
  document.addEventListener("change", (e) => {
    if (e.target.id === "row-select") {
      s.selected = Number(e.target.value);
      render();
      el("row-select").focus();
    }
    if (e.target.id === "draw-index") {
      drawingDialog(e.target.value === "new" ? -1 : Number(e.target.value));
      el("draw-index").focus();
    }
  });
  document.addEventListener("click", (e) => {
    if (e.target.id !== "pick-plan") return;
    const rect = e.target.getBoundingClientRect(),
      x = (e.clientX - rect.left) / rect.width,
      y = (e.clientY - rect.top) / rect.height;
    drawingDialog(-1);
    el("draw-x").value = Math.min(
      s.vision.width - 1,
      Math.floor(x * s.vision.width),
    );
    el("draw-y").value = Math.min(
      s.vision.height - 1,
      Math.floor(y * s.vision.height),
    );
  });
  document.addEventListener("submit", async (e) => {
    const form = e.target;
    if (
      ![
        "rate-form",
        "note-form",
        "revision-form",
        "import-form",
        "drawing-form",
      ].includes(form.id)
    )
      return;
    e.preventDefault();
    const submitter = e.submitter;
    if (submitter) submitter.disabled = true;
    try {
      await submit(form);
    } catch (err) {
      reportError(err);
    } finally {
      if (submitter) submitter.disabled = false;
    }
  });
  window.addEventListener("hashchange", route);
}
function reportError(e) {
  if (el("modal").open && el("dialog-error"))
    el("dialog-error").textContent = e.message;
  else if (el("rate-error")) el("rate-error").textContent = e.message;
  else el("pack-status").textContent = e.message;
}
async function sha(bytes) {
  try {
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))]
      .map((n) => n.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}
async function submit(form) {
  if (form.id === "rate-form") {
    const row = s.rows[s.selected];
    const rates = Object.fromEntries(new FormData(form));
    const result = estimate(row, rates);
    if (!result)
      throw Error(
        "Use non-negative numbers with up to two decimal places and a valid quantity.",
      );
    s.rates[rateKey(row)] = rates;
    record(
      "Estimating",
      row.id,
      "Calculated budget line",
      `${money(result.total)} for ${row.quantity} unit(s). Inputs ${rateFields.map(([k]) => `${k}=${rates[k]}`).join(", ")}.`,
    );
    render();
    return;
  }
  if (form.id === "note-form") {
    record(
      el("note-role").value,
      el("note-door").value,
      "Review note",
      trimNote("note"),
    );
    closeModal();
    render();
    return;
  }
  if (form.id === "revision-form") {
    const csv = el("rev-csv").value,
      spec = el("rev-spec").value,
      note = trimNote("rev-note");
    const natural = el("rev-natural").checked;
    if (csv === s.csv && spec === s.spec && natural === s.natural)
      throw Error("Change a source field before recording a revision.");
    checkText(csv, spec);
    const parsed = parsePack(csv, spec, { naturalEnglish: natural });
    if (parsed.errors.length) throw Error(parsed.errors.join(" "));
    s.revisions.push({
      review: s.packRevision,
      schedule: s.csv,
      specification: s.spec,
      naturalEnglish: s.natural,
      rates: s.rates,
      drawingLinks: structuredClone(s.vision?.detections || []),
    });
    s.packRevision++;
    s.csv = csv;
    s.spec = spec;
    s.natural = natural;
    s.sample = false;
    s.rates = {};
    parse();
    if (s.vision)
      for (const d of s.vision.detections) {
        if (!s.rows.some((r) => r.id === d.id)) d.id = null;
      }
    record(el("rev-role").value, "Whole pack", "Revised sources", note);
    closeModal();
    render();
    return;
  }
  if (form.id === "drawing-form") {
    const index = el("draw-index").value,
      id = el("draw-id").value || null,
      note = trimNote("draw-note");
    let d;
    if (index === "new") {
      const x = el("draw-x"),
        y = el("draw-y");
      if (
        !id ||
        !x.value ||
        !y.value ||
        !x.checkValidity() ||
        !y.checkValidity()
      )
        throw Error(
          "Choose an opening and enter two in-range pixel coordinates.",
        );
      d = { x: Number(x.value), y: Number(y.value), manual: true, id };
      s.vision.detections.push(d);
    } else {
      d = s.vision.detections[Number(index)];
      if (!d) throw Error("Select an existing mark.");
    }
    const before = d.id || "unlinked";
    Object.assign(d, { id, dismissed: !id, reviewed: true });
    record(
      "Estimating",
      id || before,
      "Reviewed drawing mark",
      `(${Math.round(d.x)}, ${Math.round(d.y)}) px · ${before} → ${id || "excluded"}. ${note}`,
    );
    closeModal();
    render();
    return;
  }
  if (form.id === "import-form") {
    const name = trimNote("import-name"),
      schedule = el("import-csv").files[0],
      specFile = el("import-spec").files[0],
      plan = el("import-plan").files[0];
    if (!schedule || !specFile)
      throw Error("Choose both the CSV schedule and the TXT specification.");
    if (schedule.size > 200000 || specFile.size > 200000)
      throw Error("Keep each text source below 200 KB.");
    if (plan && plan.size > 12 * 1024 * 1024)
      throw Error("Keep the drawing below 12 MiB.");
    const [csv, spec] = await Promise.all([schedule.text(), specFile.text()]);
    checkText(csv, spec);
    const natural = el("import-natural").checked;
    const parsed = parsePack(csv, spec, { naturalEnglish: natural });
    if (parsed.errors.length) throw Error(parsed.errors.join(" "));
    const next = initial();
    Object.assign(next, {
      title: name,
      csv,
      spec,
      natural,
      csvName: schedule.name,
      specName: specFile.name,
      planName: plan?.name || "No plan",
      planURL: plan ? URL.createObjectURL(plan) : "",
      sample: false,
      planSample: false,
      ...parsed,
    });
    if (plan) {
      next.planHash = await sha(await plan.arrayBuffer());
      await analyse(next);
      if (next.visionError) {
        URL.revokeObjectURL(next.planURL);
        throw Error(next.visionError);
      }
    }
    replace(next);
    record(
      "Estimating",
      "Whole pack",
      "Imported sources",
      `${schedule.name}, ${specFile.name}, ${s.planName}`,
    );
    closeModal();
    render();
    return;
  }
}
function checkText(csv, spec) {
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(csv + spec))
    throw Error("Use plain UTF-8 text for the schedule and specification.");
  if (
    csv.split(/\r\n?|\n/).length > 501 ||
    spec.split(/\r\n?|\n/).length > 1001
  )
    throw Error(
      "The v1 workspace accepts up to 500 schedule rows and 1,000 specification lines.",
    );
}
const resources = [
  ["Architecture, releases and field validation", "docs/blueprint.md"],
  ["Role, duties and selection criteria", "docs/role-and-evidence.md"],
  ["Company, projects and competing offers", "docs/company-and-market.md"],
  ["Academic and commercial sources", "docs/supervisor-research.md"],
  ["Technical route and field-pilot design", "docs/technical-route.md"],
  ["Rules and source formats", "docs/rules.md"],
  ["Python, SQLite and enquiry triage", "research/README.md"],
];
el("resource-links").innerHTML = resources
  .map(
    ([name, path]) =>
      `<a href="${repo}/blob/main/${path}">${name}<span aria-hidden="true">↗</span></a>`,
  )
  .join("");
bind();
mountExtractor(el("enquiry"), { endpoint: reviewEndpoint });
route();
