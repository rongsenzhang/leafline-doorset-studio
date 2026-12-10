import { loadQuoteCase } from "./quote-case.mjs";

const storageKey = "leafline.case.D02.v2.1";
const mounts = new WeakMap();
const stages = ["conflict", "rfi-open", "revision-applied", "repriced"];
const stageLabels = ["Source conflict", "RFI open", "Revision applied", "Budget updated"];
const money = pence => new Intl.NumberFormat("en-GB", {style:"currency", currency:"GBP"}).format(pence / 100);
const escape = value => String(value ?? "").replace(/[&<>"']/g, char =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[char]);
const withFireCodes = value => escape(value).replace(/\b(FD(?:30|60|90|120)S?)\b/g, "<mark>$1</mark>");

const actions = {
  conflict: {role:"Estimating → Sales", title:"Clarify the requested rating",
    description:"The schedule and specification give different fire ratings for D02. Raise a request for information so the customer can confirm what to price.",
    button:"Raise clarification RFI"},
  "rfi-open": {role:"Customer reply", title:"Record the customer’s answer",
    description:"The worked reply confirms FD60S as the pricing basis and supplies Rev C. Apply both to the case to record the change.",
    button:"Record reply and apply Rev C"},
  "revision-applied": {role:"Estimator", title:"Recalculate the budget",
    description:"Rev C resolves the pricing instruction. Use the illustrative rates to add D02 to the provisional budget and retain its technical hold.",
    button:"Recalculate provisional budget"},
  repriced: {role:"Estimator", title:"Review the revised handover",
    description:"D02 now contributes to the provisional subtotal. The technical team still needs evidence for the proposed assembly before production."},
};

function safeSourceHref(href, allowRepository = false) {
  if (typeof href !== "string" || !href) return null;
  try {
    const url = new URL(href, document.baseURI);
    const isLocal = url.origin === location.origin && /^(http|https):$/.test(url.protocol);
    const isSourceRepository = allowRepository && url.origin === "https://github.com" &&
      url.pathname.startsWith("/rongsenzhang/leafline-doorset-studio/blob/");
    return isLocal || isSourceRepository ? url.href : null;
  } catch { return null; }
}

function sourceCard(source, label) {
  if (!source) return "";
  const href = safeSourceHref(source.localHref) ?? safeSourceHref(source.href);
  const lineLink = Number.isInteger(source.line) ? safeSourceHref(source.href, true) : null;
  const line = Number.isInteger(source.line) && source.line > 0 ? " · Line " + source.line : "";
  return `<article class="qc-source">
    <h4>${escape(label)}</h4>
    <p class="qc-ref">${escape(source.title)}${escape(line)}</p>
    <blockquote>${withFireCodes(source.quote)}</blockquote>
    <div class="qc-source-links">
      ${href ? `<a href="${escape(href)}" target="_blank" rel="noopener">Open source file<span aria-hidden="true"> ↗</span></a>` : ""}
      ${lineLink && lineLink !== href ? `<a href="${escape(lineLink)}" target="_blank" rel="noopener">Line ${source.line} on GitHub<span aria-hidden="true"> ↗</span></a>` : ""}
    </div>
  </article>`;
}

function evidencePanel(state, revision) {
  const lookup = new Map(state.sources.map(source => [source.id, source]));
  const isC = revision === "C";
  const canSeeC = state.revision === "C";
  const activeIds = new Set(["schedule-" + revision.toLowerCase() + "-D02", "specification-D02"]);
  if (isC) activeIds.add("reply-001");
  const relevant = [...activeIds].map(id => lookup.get(id)).filter(Boolean);
  const scheduleFire = rev => lookup.get("schedule-" + rev + "-D02")?.quote.match(/\bFD(?:30|60|90|120)S?\b/i)?.[0];
  const original = scheduleFire("b"), amended = scheduleFire("c");
  const drawing = lookup.get("drawing-D02");
  return `<section class="qc-panel qc-evidence" aria-labelledby="qc-evidence-title">
    <div class="qc-panel-head"><h2 id="qc-evidence-title">Compare the evidence</h2>
      <div class="qc-toggle" role="group" aria-label="Evidence revision">
        <button type="button" data-case-revision="B" aria-pressed="${!isC}">Rev B</button>
        <button type="button" data-case-revision="C" aria-pressed="${isC}" ${canSeeC ? "" : "disabled"}>Rev C</button>
      </div>
    </div>
    <p class="qc-intro">${isC ? "Rev C changes the schedule entry for D02. The original specification remains in the evidence record." :
      "Read the D02 entry on the original schedule alongside the specification."}</p>
    ${isC && original && amended ? `<p class="qc-change"><strong>D02 schedule change</strong> <del>${escape(original)}</del> <span aria-hidden="true">→</span> <ins>${escape(amended)}</ins></p>` : ""}
    <div class="qc-sources">${relevant.map(source => sourceCard(source,
      source.kind === "schedule" ? "Door schedule · Rev " + revision :
      source.kind === "specification" ? "Specification" : "Customer reply")).join("")}</div>
    <details class="qc-details"><summary>Drawing and source files</summary>
      <div class="qc-detail-content">
        ${drawing ? `<figure class="qc-plan">
          <svg viewBox="0 0 920 480" role="img" aria-label="W-101 floor plan with the D02 label outlined at its source position">
            <image href="sample/plan.png" width="920" height="480"></image>
            <circle cx="${Number(drawing.positionPx[0])}" cy="${Number(drawing.positionPx[1])}" r="28" fill="none" stroke="#fff" stroke-width="8"></circle>
            <circle cx="${Number(drawing.positionPx[0])}" cy="${Number(drawing.positionPx[1])}" r="28" fill="none" stroke="#a3332c" stroke-width="4"></circle>
          </svg>
          <figcaption>${escape(drawing.title)} · D02 at ${escape(drawing.positionPx.join(", "))} px</figcaption>
        </figure>` : ""}
        <p class="qc-source-links"><a href="sample/v2/west-wing-w101.pdf" target="_blank" rel="noopener">W-101 drawing · PDF, page 1 ↗</a>
          <a href="sample/v2/west-wing-schedules.xlsx" download>Door schedule · Excel, cell F7 ↓</a></p>
        <p class="qc-note">The authored workbook contains both revision sheets.</p>
      </div>
    </details>
  </section>`;
}

function decisionPanel(state) {
  const action = actions[state.stage];
  const line = state.lines.find(item => item.id === "D02");
  const rfi = state.rfi;
  const held = !line.included;
  return `<section class="qc-panel qc-decision" aria-labelledby="qc-decision-title">
    <p class="qc-overline">${escape(action.role)}</p>
    <h2 id="qc-decision-title">${escape(action.title)}</h2>
    <p class="qc-intro">${escape(action.description)}</p>
    <div class="qc-states">
      <div><span>Budget status</span><strong class="${held ? "qc-warn" : "qc-ok"}">${escape(line.budgetStatus)}</strong></div>
      <div><span>Technical status</span><strong class="qc-warn">${escape(line.technicalStatus)}</strong></div>
    </div>
    <div class="qc-rfi"><p class="qc-overline">${escape(rfi.id)} · ${escape(rfi.status)}</p>
      <p>${escape(rfi.question)}</p>
      ${rfi.reply ? `<div class="qc-answer"><strong>Customer reply</strong><p>${escape(rfi.reply)}</p></div>` : ""}
      <p class="qc-note">Owner · ${escape(rfi.owner)}</p>
    </div>
    ${state.nextAction ? `<button type="button" class="button main qc-advance" data-case-action="advance">${escape(action.button)} <span aria-hidden="true">→</span></button>` :
      `<button type="button" class="button main qc-advance" data-case-action="go-exports">Review downloads <span aria-hidden="true">↓</span></button>`}
  </section>`;
}

function budgetPanel(state) {
  const delta = state.deltaPence > 0 ? "+" + money(state.deltaPence) : money(state.deltaPence);
  const d02 = state.lines.find(line => line.id === "D02");
  const trace = d02.breakdownPence;
  return `<section class="qc-panel qc-budget" aria-labelledby="qc-budget-title">
    <div class="qc-panel-head"><h2 id="qc-budget-title">Budget impact</h2><span class="qc-overline">GBP · Illustrative rates</span></div>
    <p class="qc-intro">The worked subtotal covers D01 and D02 in the West Wing pack.</p>
    <div class="qc-money"><div><span>Current provisional subtotal</span><strong>${money(state.subtotalPence)}</strong></div>
      <div><span>Change at this step</span><strong>${delta}</strong></div></div>
    <div class="qc-lines">${state.lines.map(line => `<article data-case-budget-line="${escape(line.id)}">
      <div><h3>${escape(line.id)} <span>· ${escape(line.location)}</span></h3><p>${escape(line.basis)}</p></div>
      <div class="qc-amount"><strong>${line.included && Number.isInteger(line.amountPence) ? money(line.amountPence) : "Excluded"}</strong>
      <span>${line.included ? "In subtotal" : "Outside subtotal"}</span></div>
    </article>`).join("")}</div>
    ${trace ? `<details class="qc-details"><summary>How the D02 allowance was calculated</summary><dl class="qc-trace">
      ${Object.entries({materials:"Materials", labour:"Labour", cost:"Cost before markup", markup:"Markup", total:"D02 allowance"})
        .map(([key, label]) => `<dt>${label}</dt><dd>${money(trace[key])}</dd>`).join("")}</dl>
      ${sourceCard(state.sources.find(source => source.id === d02.rateId || source.id === "rate-D02"), "Sample rate basis")}</details>` : ""}
    <details class="qc-details"><summary>Scope, assumptions and exclusions</summary><ul>${[...state.assumptions, ...state.exclusions].map(text => `<li>${escape(text)}</li>`).join("")}</ul></details>
  </section>`;
}

function handoverPanel(state, resetPrompt) {
  return `<section class="qc-panel qc-handover" aria-labelledby="qc-handover-title">
    <h2 id="qc-handover-title" tabindex="-1">Handover and downloads</h2>
    <p class="qc-intro">Take the current case state with you. The budget is an internal estimate and technical approval is outstanding.</p>
    <p><a class="opening-shortcut" href="handover.html#worked-D02-${state.step}">Open this revision in team handover →</a></p>
    <div class="qc-exports">${[
      ["rfi","Download RFI","CSV · Clarification and customer response"],
      ["budget","Download budget","CSV · Included and held lines"],
      ["handover","Download handover","JSON · Sources, decisions and review history"],
    ].map(([kind, label, description]) => `<button type="button" data-case-export="${kind}">
        <span><strong>${label}</strong><small>${description}</small></span><span aria-hidden="true">↓</span></button>`).join("")}</div>
    <details class="qc-details"><summary>Decision history (${state.history.length})</summary>
      <ol class="qc-history">${state.history.map(event => `<li><strong>${escape(event.title)}</strong>
      <span>${escape(event.role)} · Rev ${escape(event.revision)} · Subtotal ${money(event.subtotalPence)}</span></li>`).join("")}</ol></details>
    <div class="qc-replay">${resetPrompt ?
      `<p>Start again from the original Rev B conflict on this device?</p><button type="button" class="button secondary" data-case-action="confirm-reset">Restart case</button><button type="button" class="button lite" data-case-action="cancel-reset">Keep progress</button>` :
      `<button type="button" class="qc-text-button" data-case-action="reset">Restart this case</button>`}</div>
  </section>`;
}

function screen(state, selectedRevision, resetPrompt) {
  return `<article class="qc" data-case-stage="${escape(state.stage)}">
    <header class="qc-header"><p class="eyebrow"><i></i> West Wing · Authored enquiry</p>
      <h1>D02 <span>/ Consultation room</span></h1>
      <p>Follow a disputed fire rating from the original documents through customer clarification, revised pricing and technical handover.</p>
    </header>
    <ol class="qc-progress" aria-label="Case progress">${stageLabels.map((label, i) =>
      `<li ${i === state.step ? 'aria-current="step"' : ""} class="${i < state.step ? "qc-done" : ""}">${label}</li>`).join("")}</ol>
    <div class="qc-grid">${evidencePanel(state, selectedRevision)}${decisionPanel(state)}
      ${budgetPanel(state)}${handoverPanel(state, resetPrompt)}</div>
    <p class="qc-next"><a href="#case-D05">View the D05 hardware review <span aria-hidden="true">→</span></a></p>
  </article>`;
}

function restore(model) {
  let state = model.initial;
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === null || !stages.includes(saved)) return state;
    for (let step = 0; state.stage !== saved && state.nextAction && step < stages.length; step++) {
      state = model.advance(state, state.nextAction);
    }
  } catch { return model.initial; }
  return state;
}

function persist(state) {
  try { localStorage.setItem(storageKey, state.stage); return true; }
  catch { return false; }
}

function download(file) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([file.text], {type:file.type}));
  link.href = url;
  link.download = file.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export async function mountQuoteCase(root) {
  if (!root) return;
  mounts.get(root)?.abort();
  const controller = new AbortController();
  mounts.set(root, controller);
  const status = document.createElement("p");
  status.className = "qc-status";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const view = document.createElement("div");
  root.replaceChildren(status, view);
  status.textContent = "Loading the West Wing evidence…";
  let model;
  try { model = await loadQuoteCase(); }
  catch {
    if (controller.signal.aborted) return;
    status.textContent = "The case evidence could not be loaded.";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "button secondary";
    retry.textContent = "Retry loading the case";
    retry.addEventListener("click", () => mountQuoteCase(root), {once:true});
    view.append(retry);
    return;
  }
  if (controller.signal.aborted) return;
  let state = restore(model), revision = state.revision, resetPrompt = false;
  function paint(focusSelector) {
    view.innerHTML = screen(state, revision, resetPrompt);
    if (focusSelector) view.querySelector(focusSelector)?.focus({preventScroll:true});
  }
  status.textContent = "";
  paint();
  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !root.contains(button)) return;
    if (button.dataset.caseRevision) {
      revision = button.dataset.caseRevision;
      paint('[data-case-revision="' + revision + '"]');
      return;
    }
    if (button.dataset.caseExport) {
      try {
        const file = model.exportFile(state, button.dataset.caseExport);
        download(file);
        status.textContent = "Prepared " + file.filename + " for download.";
      } catch { status.textContent = "This download could not be prepared. Try again."; }
      return;
    }
    const action = button.dataset.caseAction;
    if (action === "advance" && state.nextAction) {
      state = model.advance(state, state.nextAction);
      revision = state.revision;
      resetPrompt = false;
      const saved = persist(state);
      paint(state.nextAction ? '[data-case-action="advance"]' : '[data-case-action="go-exports"]');
      status.textContent = stageLabels[state.step] + ". Current subtotal " + money(state.subtotalPence) + "." +
        (saved ? "" : " Progress is available for this visit only.");
    } else if (action === "go-exports") {
      view.querySelector("#qc-handover-title").focus();
    } else if (action === "reset" || action === "cancel-reset") {
      resetPrompt = action === "reset";
      paint(resetPrompt ? '[data-case-action="confirm-reset"]' : '[data-case-action="reset"]');
    } else if (action === "confirm-reset") {
      state = model.initial;
      revision = state.revision;
      resetPrompt = false;
      persist(state);
      paint('[data-case-action="advance"]');
      view.querySelector(".qc-header").scrollIntoView();
      status.textContent = "Case restarted at the original Rev B conflict.";
    }
  }, {signal:controller.signal});
}
