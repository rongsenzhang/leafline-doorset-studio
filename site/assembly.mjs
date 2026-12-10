/** Local educational review of selected evidence. Only a human can assess the complete configuration. */
const blue = "https://decrobond.co.uk/wp-content/uploads/2023/04/Global-Assessment-Blue60.pdf";
const record = (title, issuer, date, locator, href) => ({ title, issuer, date, locator, href });
export const assemblySources = {
  "CASE-D03": record("West Wing · specification", "Leafline · authored example", "Sample revision B", "D03, line 3", "sample/specification.txt"),
  "CASE-D08": record("D08 · authored enquiry", "Leafline · illustrative case", "Case revision A", "D08 case brief", "assembly.html#D08"),
  "CASE-D11": record("D11 · authored enquiry", "Leafline · illustrative case", "Case revision A", "D11 case brief", "assembly.html#D11"),
  "DS-RANGE": record("DS Sound product range", "Decrobond", "Checked 10 Dec 2026", "Specification · door types and acoustics", "https://decrobond.co.uk/products/bespoke-doors/ds-sound/"),
  "AC-METRIC": record("HTM 08-01 · Acoustics", "Department of Health", "2013", "§§2.54–2.56, room and element quantities", "https://www.england.nhs.uk/wp-content/uploads/2021/05/HTM_08-01.pdf#page=16"),
  "IFCC-15": record("IFCC 1486 · Issue 15", "IFC Certification Ltd, Kiwa UK", "Revised 22 Jul 2026 · printed end 16 Apr 2029", "pp. 1–2, family listing and assessment table", "https://decrobond.co.uk/wp-content/uploads/2026/07/IFCC1486_issue_15_-_Decrobond_Limited.pdf#page=2"),
  "IFCC-REGISTER": record("IFCC 1486 · issuer directory", "IFC Certification Ltd", "Listing checked 10 Dec 2026", "Search Decrobond · certified products", "https://www.ifccertification.com/search/?query=Decrobond"),
  "ZOO-LOCK": record("ZDL7260SS / ZDL7260RSS sashlock", "ZOO Hardware · supplied by Decrobond", "Public copy checked 10 Dec 2026", "Ironmongery technical sheet, p. 3 · CF850", "https://decrobond.co.uk/wp-content/uploads/2023/04/Ironmongery.pdf#page=3"),
  "BLUE-SCOPE": record("Blue 60 · PAR/16927/01 Revision A", "International Fire Consultants Ltd for Exitex", "May 2022", "pp. 6–7, assembly evidence, frame and wall junction", blue + "#page=7"),
  "BLUE-GAP": record("Blue 60 · installation gap tables", "International Fire Consultants Ltd for Exitex", "May 2022", "pp. 8–9, FD30 and FD60 tables", blue + "#page=8"),
  "BLUE-SIGN": record("Blue 60 · applicant declaration", "International Fire Consultants Ltd for Exitex", "May 2022", "p. 12, section 5; public copy has blank signature boxes", blue + "#page=12"),
  "BLUE-VALIDITY": record("Blue 60 · validity", "International Fire Consultants Ltd for Exitex", "Printed expiry May 2027", "p. 15, signed declaration and re-evaluation", blue + "#page=15"),
  "ADB-2029": record("Approved Document B · fire resistance", "Ministry of Housing, Communities and Local Government", "Circular 05/2024", "Annex A, England, transition from 2 Sep 2029", "https://assets.publishing.service.gov.uk/media/66d5c09e6eb664e57141db15/Circular_052024_Fire_resistance.pdf#page=4"),
};

const textField = (key, label, value, type) => ({ key, label, value, type });
const choices = (key, label, value, options) => ({ key, label, value, options });
const projectReference = textField("projectReference", "Door assembly report reference", "", "reference");
const reviewDate = textField("reviewDate", "Evidence review date", "2026-12-10", "date");
const transitionFields = [
  choices("jurisdiction", "Project jurisdiction", "england", { england: "England", wales: "Wales", scotland: "Scotland", ni: "Northern Ireland", unknown: "Unspecified" }),
  textField("noticeDate", "Building notice or full-plans application date", "2026-12-01", "date"),
  choices("progress", "Sufficient progress before 2 March 2030", "unknown", { unknown: "Evidence outstanding", evidenced: "Project team reports evidence", late: "Outside the transition period" }),
];
const fields = {
  D03: [
    textField("targetDb", "Requested acoustic target (dB)", "", "number"),
    choices("descriptor", "Acoustic descriptor", "unknown", { unknown: "Unspecified", Rw: "Rw · laboratory element", "DnT,w": "DnT,w · between rooms", other: "Other descriptor" }),
    choices("scope", "What the requirement covers", "unknown", { unknown: "Unspecified", doorset: "Complete doorset", leaf: "Door leaf only", room: "Installed room-to-room separation" }),
    { ...projectReference, label: "Acoustic report reference for the proposed scope" },
  ],
  D08: [
    choices("rating", "Requested integrity rating", "FD90", { FD90: "FD90", FD60: "FD60", unknown: "Unspecified" }),
    choices("core", "Proposed core family", "strebord", { strebord: "Strebord", halspan: "Halspan", moralt: "Moralt", unknown: "Unspecified" }),
    choices("lock", "Proposed lock", "zdl", { zdl: "ZOO ZDL7260SS sashlock", "project-evidence": "Other lock with a project reference", unknown: "Unspecified" }),
    textField("lockRef", "Project-specific lock report reference", "", "reference"),
    projectReference, reviewDate, ...transitionFields,
  ],
  D11: [
    choices("rating", "Requested integrity rating", "FD30", { FD30: "FD30", FD60: "FD60", FD90: "FD90", unknown: "Unspecified" }),
    textField("depthMm", "Frame depth (mm)", "75", "number"),
    textField("gapMm", "Frame-to-wall installation gap (mm)", "10", "number"),
    choices("shadowGap", "Shadow gap or feature rebate at junction", "yes", { yes: "Present", no: "Absent", unknown: "Unspecified" }),
    choices("signedCopy", "Applicant declaration for Revision A", "public", { public: "Public copy · unsigned boxes", controlled: "Controlled signed copy referenced", unknown: "Unspecified" }),
    textField("copyRef", "Controlled signed copy reference", "", "reference"),
    { ...projectReference, label: "Door assembly evidence reference for foam use" },
    reviewDate, ...transitionFields,
  ],
};
const titles = { D03: "Acoustic requirement", D08: "FD90 core and hardware", D11: "Blue 60 installation detail" };
const storageKey = (opening) => "leafline.assembly.v1." + opening;
function getFields(opening) {
  if (!Object.hasOwn(fields, opening)) throw new RangeError("Unknown assembly opening");
  return fields[opening];
}
export function assemblyDefaults(opening) {
  return Object.fromEntries(getFields(opening).map(field => [field.key, field.value]));
}
function validated(opening, input) {
  const output = {};
  for (const field of getFields(opening)) {
    if (!input || !Object.hasOwn(input, field.key)) continue;
    const raw = input[field.key];
    const value = typeof raw === "string" || (typeof raw === "number" && Number.isFinite(raw)) ? String(raw).trim() : "";
    if (field.options) {
      if (Object.hasOwn(field.options, value)) output[field.key] = value;
      else output[field.key] = Object.hasOwn(field.options, "unknown") ? "unknown" : "";
    } else if (field.type === "reference") {
      output[field.key] = /^[a-z\d][a-z\d ._/-]{0,79}$/i.test(value) ? value : "";
    } else if (field.type === "date") {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(value + "T00:00:00Z") : null;
      output[field.key] = date && Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value ? value : "";
    } else {
      output[field.key] = /^\d{1,8}(\.\d{1,6})?$/.test(value) && Number(value) > 0 ? value : "";
    }
  }
  return output;
}
export function readAssemblyOverrides(opening, storage) {
  getFields(opening);
  try {
    const saved = JSON.parse((storage ?? globalThis.sessionStorage).getItem(storageKey(opening)) || "{}");
    return validated(opening, saved);
  } catch { return {}; }
}
export function readAssemblyInputs(opening, storage) {
  return { ...assemblyDefaults(opening), ...readAssemblyOverrides(opening, storage) };
}
function saveInputs(opening, values) {
  try {
    const defaults = assemblyDefaults(opening);
    const changed = Object.fromEntries(Object.entries(validated(opening, values)).filter(([k,v]) => v !== defaults[k]));
    if (Object.keys(changed).length) sessionStorage.setItem(storageKey(opening), JSON.stringify(changed));
    else sessionStorage.removeItem(storageKey(opening));
    return true;
  } catch { return false; }
}
function check(id, state, owner, summary, ...sourceIds) { return { id, state, owner, summary, sourceIds }; }

function acoustic(v) {
  const src = "DS-RANGE";
  const c = (id, state, owner, summary, ...sources) => check("D03-" + id, state, owner, summary, "CASE-D03", ...sources);
  const target = !v.targetDb ? c("target", "missing", "Estimating", "Ask the customer for the missing acoustic target.", src)
    : [38,40,41,43].includes(Number(v.targetDb)) ? c("target", "within", "Estimating", v.targetDb + " dB appears as a catalogue option. Match the descriptor and proposed assembly separately.", src)
    : c("target", "missing", "Estimating", "The range page does not list that exact number. Ask whether the target is a minimum and obtain supporting data.", src);
  const comparable = v.descriptor === "Rw" && v.scope === "doorset";
  let scope;
  if (v.descriptor === "unknown" || v.scope === "unknown") {
    scope = c("scope", "missing", "Acoustics", "Confirm the acoustic descriptor and whether it applies to the leaf, assembled doorset or installed room separation.", src, "AC-METRIC");
  } else if (comparable) {
    scope = c("scope", "within", "Acoustics", "The request identifies a laboratory Rw for a complete doorset. The range page lists dB values without a test descriptor.", src, "AC-METRIC");
  } else {
    scope = c("scope", "outside", "Acoustics", "This comparison needs a different scope or measurement basis. Obtain the project acoustic specialist’s requirement and relevant test evidence.", src, "AC-METRIC");
  }
  return [target, scope, c("report", v.projectReference ? "review" : "missing", "Technical", v.projectReference
    ? "Review the referenced report " + v.projectReference + " for leaf, frame, seals, threshold, size and test descriptor."
    : "Request the named configuration’s acoustic report, including frame, seals, threshold and tested size.", src)];
}

function application(v, opening) {
  const cite = (state, text) => check(opening + "-route", state, "Compliance", text, "ADB-2029");
  if (v.jurisdiction !== "england") return cite("missing", "Confirm the project's jurisdiction and its applicable approval route. The cited guidance concerns England.");
  if (!v.noticeDate || !v.reviewDate) return cite("missing", "Record the review date and building notice or full-plans application date to examine the England transition.");
  if (v.noticeDate >= "2029-09-02") return cite("review", "The entered notice or application falls on or after 2 September 2029. Confirm the applicable fire-resistance classification and obtain its independent evidence.");
  if (v.reviewDate < "2029-09-02") return cite("review", "This review precedes the England guidance change. Confirm the applicable project route and revisit the transition if the programme changes.");
  if (v.progress === "evidenced") return cite("review", "Prior notice and timely sufficient progress are reported. Compliance must verify the evidence and the transition conditions.");
  if (v.progress === "late") return cite("review", "The recorded progress falls outside the transitional period. Obtain the applicable classification evidence for this project.");
  return cite("missing", "The earlier notice alone leaves the route unresolved. Establish whether work was sufficiently progressed before 2 March 2030.");
}

function integrity(v) {
  const c = (id, state, owner, text, ...ids) => check("D08-" + id, state, owner, text, "CASE-D08", ...ids);
  const cert = "IFCC-15", register = "IFCC-REGISTER";
  let core;
  if (v.core === "unknown" || v.rating === "unknown") core = c("core", "missing", "Technical", "Confirm the proposed core family and requested integrity rating.", cert, register);
  else if (v.core === "strebord" && v.rating === "FD90") core = c("core", "outside", "Technical", "The Strebord entries in this certificate table stop at FD60. Request evidence specific to the proposed FD90 design.", cert, register);
  else if (v.core === "moralt" && v.rating === "FD90") core = c("core", "missing", "Technical", "The issuer lists Moralt FD90. The issue 15 table gives no named Moralt FD90 assessment. Request the applicable report and parameters.", cert, register);
  else core = c("core", "within", "Technical", v.core === "halspan" && v.rating === "FD90"
    ? "Issue 15 names Halspan FD90 reports PAR/10513/01 and PAR/17519/01. Identify the relevant variant and obtain the full assessment."
    : "A family and rating entry is present in issue 15. Match the exact product, sizes and configuration to its controlled assessment.", cert, register);
  let lock;
  if (v.lock === "unknown" || v.rating === "unknown") lock = c("lock", "missing", "Technical", "Request the actual lock code and required integrity rating.", "ZOO-LOCK");
  else if (v.lock === "project-evidence") lock = c("lock", v.lockRef ? "review" : "missing", "Technical", v.lockRef
    ? "Check the specified lock and report " + v.lockRef + " against the complete proposed assembly."
    : "Enter a project-specific evidence reference for the specified alternative lock.", "ZOO-LOCK");
  else lock = c("lock", v.rating === "FD90" ? "outside" : "within", "Technical", v.rating === "FD90"
    ? "The ZDL7260SS sheet records timber door tests at 30 and 60 minutes. The proposed FD90 combination needs its own evidence."
    : "The ZDL7260SS sheet lists a 60-minute timber door test. Technical must still match the fitting and doorset configuration.", "ZOO-LOCK");
  const dated = v.reviewDate >= "2026-07-22" && v.reviewDate <= "2029-04-16";
  return [core,lock,
    c("certificate", dated ? "review" : "missing", "Compliance", dated
      ? "The review date is within the printed issue 15 period. The issuer lookup recorded on 10 December 2026 listed Decrobond as certificated / approved. Recheck the live register at use."
      : "The review date is missing or falls outside issue 15’s printed period. Obtain the issue and live status applicable to that date.", cert, register),
    c("configuration", v.projectReference ? "review" : "missing", "Technical", v.projectReference
      ? "Review " + v.projectReference + " for the proposed leaf, frame, glazing, hardware and any separate smoke requirement."
      : "Request the controlled report for this exact assembly and separate smoke evidence if required.", cert),
    application(v,"D08")];
}

function installation(v) {
  const c = (id, state, owner, text, ...ids) => check("D11-" + id, state, owner, text, "CASE-D11", ...ids);
  const scope = "BLUE-SCOPE";
  const rated = ["FD30","FD60"].includes(v.rating);
  const minimum = v.rating === "FD30" ? 80 : 100;
  const frame = !rated || !v.depthMm
    ? c("depth", "missing", "Technical", "Supply the frame depth and an FD30 or FD60 assessment basis before comparing depths.",scope)
    : c("depth", Number(v.depthMm) < minimum ? "outside" : "within", "Technical", "Entered frame depth " + v.depthMm + " mm. Revision A specifies at least " + minimum + " mm for " + v.rating + "; the doorset evidence may require a deeper frame.",scope);
  const gapFits = v.gapMm && Number(v.gapMm) >= 5 && Number(v.gapMm) <= 30;
  const documentCurrent = v.reviewDate >= "2022-06-01" && v.reviewDate < "2027-05-01";
  return [
    c("system", rated ? "within" : v.rating === "unknown" ? "missing" : "outside", "Technical", rated ? "Revision A covers FD30 and FD60 timber door assemblies within its specified conditions." : "Identify evidence covering the requested rating. Revision A covers FD30 and FD60.",scope),
    frame,
    c("detail", v.shadowGap === "unknown" ? "missing" : v.shadowGap === "yes" ? "outside" : "within","Technical",
      v.shadowGap === "yes" ? "A shadow gap or feature rebate falls outside Revision A’s junction assumptions." : v.shadowGap === "no" ? "The entered detail satisfies the no-shadow-gap / no-feature-rebate assumption. Check the other junction details." : "Confirm whether the frame and wall junction includes a shadow gap or feature rebate.",scope),
    c("gap", !rated || !v.gapMm ? "missing" : gapFits ? "within" : "outside", "Technical", rated && v.gapMm
      ? "The entered " + v.gapMm + " mm frame-to-wall gap is " + (gapFits ? "inside" : "outside") + " the 5–30 mm interval in the applicable Revision A table. Check depth, fill and construction conditions."
      : "Provide the frame-to-wall gap and the applicable FD30 or FD60 scope. The gap tables apply to the installed frame perimeter.", "BLUE-GAP"),
    c("copy", v.signedCopy === "controlled" && v.copyRef ? "review" : "missing", "Compliance",
      v.signedCopy === "controlled" && v.copyRef ? "Verify the signed applicant declaration in controlled copy " + v.copyRef + "."
      : "Obtain a controlled copy with the applicant’s signed section 5 declaration. The public copy shows blank signature fields.", "BLUE-SIGN", "BLUE-VALIDITY"),
    c("date", documentCurrent ? "review" : "missing", "Compliance", documentCurrent
      ? "The review date falls between the printed issue and expiry months. Validate the controlled copy and revision at use."
      : "Revision A gives May 2022 and May 2027 without exact days. Confirm validity for the entered date, and obtain revalidation for use after May 2027.", "BLUE-VALIDITY"),
    c("assembly", v.projectReference ? "review" : "missing", "Technical", v.projectReference
      ? "Review " + v.projectReference + " for this assembly, surrounding wall and permitted fire stopping, packers and fixings."
      : "Request doorset-specific fire evidence. Where an engineering assessment supports the door design it must permit this foam technique.",scope),
    application(v,"D11")];
}

export function evaluateAssembly(opening, overrides = {}) {
  const inputs = { ...assemblyDefaults(opening), ...validated(opening, overrides) };
  const checks = opening === "D03" ? acoustic(inputs) : opening === "D08" ? integrity(inputs) : installation(inputs);
  const blockers = checks.filter(c => c.state === "outside" || c.state === "missing");
  return {
    opening, title: titles[opening], inputs, reviewDate: inputs.reviewDate || null, checks,
    status: blockers.some(c => c.state === "outside") ? "hold" : blockers.length ? "clarify" : "review",
    sourceIds: [...new Set(checks.flatMap(c => c.sourceIds))],
    owners: [...new Set((blockers.length ? blockers : checks).map(c => c.owner))],
    productionReleased: false,
  };
}

const stateLabels = { outside: "Outside cited scope", missing: "Evidence needed", within: "Within stated scope", review: "Human review" };
const statusLabels = { hold: "Hold for technical review", clarify: "Request clarification", review: "Ready for human review" };
function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function makeLink(source) {
  const a = el("a", source.title + " ↗");
  a.href = source.href;
  return a;
}
function evidenceDetails(checkItem) {
  const detail = el("details", undefined, "ar-finding-sources");
  detail.append(el("summary", "Evidence for this finding"));
  const list = el("ul");
  for (const id of checkItem.sourceIds) {
    const source = assemblySources[id];
    const item = el("li");
    item.append(makeLink(source), el("span", [source.locator, source.issuer, source.date].join(" · ")));
    list.append(item);
  }
  detail.append(list);
  return detail;
}
function editor(article, opening) {
  const target = article.querySelector(".ar-interactive");
  const layout = el("div", undefined, "ar-grid");
  const form = el("form", undefined, "ar-form");
  form.addEventListener("submit", e => e.preventDefault());
  form.append(el("h3", "Enquiry details"));
  form.append(el("p", "Change the authored inputs below. A reference records what a reviewer should inspect.", "ar-intent"));
  const controls = {};
  const context = el("details", undefined, "ar-context");
  context.append(el("summary", "Project dates and jurisdiction"));
  const contextKeys = ["reviewDate", ...transitionFields.map(f => f.key)];
  const initial = readAssemblyInputs(opening);
  for (const f of getFields(opening)) {
    const label = el("label", f.label, "ar-field");
    const input = el(f.options ? "select" : "input");
    input.name = f.key;
    input.id = opening + "-" + f.key;
    if (f.options) {
      for (const [val,name] of Object.entries(f.options)) {
        const option = el("option", name);
        option.value = val;
        input.append(option);
      }
    } else {
      input.type = f.type === "date" ? "date" : "text";
      input.autocomplete = "off";
      if (f.type === "number") input.inputMode = "decimal";
      if (f.type === "reference") input.maxLength = 80;
    }
    input.value = initial[f.key];
    label.htmlFor = input.id;
    label.append(input);
    const error = el("small", undefined, "ar-error");
    error.id = input.id + "-hint";
    error.hidden = true;
    input.setAttribute("aria-describedby", error.id);
    label.append(error);
    (contextKeys.includes(f.key) ? context : form).append(label);
    controls[f.key] = { input, error };
  }
  if (context.childElementCount > 1) form.append(context);
  const reset = el("button", "Reset this example", "button secondary");
  reset.type = "button";
  const persistence = el("p", "Edits and report identifiers stay in this browser tab.", "ar-small");
  form.append(reset, persistence);

  const ledger = el("section", undefined, "ar-ledger");
  const cap = el("p", "Evidence findings", "kicker");
  const heading = el("h3");
  const summary = el("p", undefined, "ar-summary");
  const items = el("ol", undefined, "ar-findings");
  const announcement = el("span", undefined, "ar-sr");
  announcement.setAttribute("role", "status");
  announcement.setAttribute("aria-atomic", "true");
  const handover = el("a", "Open " + opening + " handover →", "button secondary ar-handover");
  handover.href = "handover.html#assembly-" + opening;
  ledger.append(cap, heading, summary, items, handover, announcement);
  layout.append(form,ledger);
  target.replaceChildren(layout);
  article.querySelector(".ar-static").hidden = true;

  function update(save) {
    const raw = Object.fromEntries(Object.entries(controls).map(([key, {input}]) => [key, input.value]));
    const clean = validated(opening, raw);
    for (const f of getFields(opening)) {
      const { input, error } = controls[f.key];
      const invalid = Boolean(input.value.trim()) && clean[f.key] === "";
      input.setAttribute("aria-invalid", String(invalid));
      error.hidden = !invalid;
      error.textContent = invalid ? (f.type === "number" ? "Enter a positive number with up to six decimal places." : "Use a reference beginning with a letter or digit, followed by letters, digits, spaces, dots, dashes, underscores or slashes.") : "";
    }
    if (save && !saveInputs(opening,raw)) persistence.textContent = "Tab storage is unavailable. Edits last while this page stays open.";
    const report = evaluateAssembly(opening,raw);
    ledger.dataset.status = report.status;
    heading.textContent = statusLabels[report.status];
    const outside = report.checks.filter(c => c.state === "outside").length;
    const missing = report.checks.filter(c => c.state === "missing").length;
    const counts = [outside + " outside scope", missing + " needing evidence"].join(" · ");
    summary.textContent = counts + ". Production release requires an authorised configuration review.";
    const previouslyOpen = new Set([...items.querySelectorAll("details[open]")].map(d => d.closest("li[data-id]").dataset.id));
    items.replaceChildren();
    for (const c of report.checks) {
      const item = el("li");
      item.dataset.id = c.id;
      item.dataset.state = c.state;
      const meta = el("div", undefined, "ar-finding-meta");
      meta.append(el("strong", stateLabels[c.state]), el("span", c.owner));
      const sources = evidenceDetails(c);
      sources.open = previouslyOpen.has(c.id);
      item.append(meta,el("p", c.summary),sources);
      items.append(item);
    }
    announcement.textContent = heading.textContent + ". " + counts + ".";
  }
  form.addEventListener("input", () => update(true));
  // Some native select controls only dispatch change when a selection is committed.
  form.addEventListener("change", e => { if (e.target.tagName === "SELECT") update(true); });
  reset.addEventListener("click", () => {
    for (const [key,value] of Object.entries(assemblyDefaults(opening))) controls[key].input.value = value;
    update(true);
  });
  update(false);
}
if (typeof document !== "undefined") {
  const root = document.querySelector("[data-assembly-workbench]");
  if (root) {
    const mounted = new Set();
    function showCase() {
      const hash = location.hash.slice(1);
      const active = Object.hasOwn(fields, hash) ? hash : "D03";
      for (const opening of Object.keys(fields)) {
        const article = document.getElementById(opening);
        article.hidden = opening !== active;
        const link = root.querySelector('.ar-case-nav a[href="#' + opening + '"]');
        if (opening === active) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
        if (opening === active && !mounted.has(opening)) {
          editor(article, opening);
          mounted.add(opening);
        }
      }
    }
    showCase();
    addEventListener("hashchange", showCase);
  }
}
