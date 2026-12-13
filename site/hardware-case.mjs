const source = "https://decrobond.co.uk/wp-content/uploads/2023/04/Ironmongery.pdf#page=1";
const maxima = { width: 1100, weight: 80 };
const example = { widthBasis: "leaf", widthMm: 1150, weightKg: 86 };
const hardwareKey = "leafline.d05.measurements.v1";
export function readHardwareInputs() {
  try {
    const input = JSON.parse(sessionStorage.getItem(hardwareKey));
    if (input && ["leaf","opening","frame","unknown"].includes(input.widthBasis) &&
        [input.widthMm,input.weightKg].every(v => typeof v === "string" && v.length <= 48))
      return {widthBasis:input.widthBasis,widthMm:input.widthMm,weightKg:input.weightKg};
  } catch { /* Session storage can be unavailable in a private browser. */ }
  return {...example};
}
const numberFormat = new Intl.NumberFormat("en-GB", { maximumSignificantDigits: 16 });

function measurement(raw, limit) {
  if (raw === null || raw === undefined || (typeof raw === "string" && raw.trim() === "")) {
    return { state: "missing", value: null, limit };
  }
  let value = raw;
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(text)) {
      return { state: "invalid", value: null, limit };
    }
    value = Number(text.replaceAll(",", ""));
  }
  if (!Number.isFinite(value) || value <= 0) {
    return { state: "invalid", value: null, limit };
  }
  if (value > limit) return { state: "over", value, limit };
  return { state: value === limit ? "at" : "below", value, limit };
}

/** Compare only the two numerical limits published for the ZDC0024 on page 1. */
export function evaluateHardwareCase({ widthBasis, widthMm, weightKg } = {}) {
  const width = measurement(widthMm, maxima.width);
  const weight = measurement(weightKg, maxima.weight);
  if (width.value !== null && widthBasis !== "leaf") width.state = "needs-leaf";
  let status = "within";
  if ([width, weight].some((field) => field.state === "over")) {
    status = "hold";
  } else if ([width, weight].some((field) => !["at", "below"].includes(field.state))) {
    status = "clarify";
  }
  return { status, width, weight, approval: { customerQuote: false, production: false } };
}

const outcomes = {
  hold: {
    title: "Hold the proposed closer",
    action: "Estimating should hold the closer line. Ask Technical to review the recorded measurements and specify an evidenced hardware option before pricing it.",
  },
  clarify: {
    title: "Request the missing evidence",
    action: "Estimating should obtain the missing or corrected leaf measurements and repeat this check before pricing the closer.",
  },
  within: {
    title: "Within headline limits · review required",
    action: "Keep this line unpriced. Technical must verify the fitting position and the fire and smoke evidence for the complete doorset.",
  },
};

function describe(field, kind, basis) {
  const [label, unit] = kind === "width" ? ["Leaf width", "mm"] : ["Leaf weight", "kg"];
  const maximum = numberFormat.format(field.limit) + " " + unit;
  const value = field.value === null ? "" : numberFormat.format(field.value) + " " + unit;
  switch (field.state) {
    case "missing": return [label, "Missing", "Request the " + label.toLowerCase() + " in " + unit + "."];
    case "invalid": return [label, "Invalid entry", "Enter a positive number in " + unit + "."];
    case "needs-leaf": {
      const origin = basis === "opening" ? "the structural opening" : basis === "frame" ? "the door frame" : "an unspecified part of the opening";
      return [label, "Leaf dimension needed", value + " describes " + origin + ". Request the actual leaf width."];
    }
    case "over": {
      const difference = Number((field.value - field.limit).toPrecision(10));
      return [label, numberFormat.format(difference) + " " + unit + " over", value + " exceeds the " + maximum + " maximum."];
    }
    case "at": return [label, "At maximum", value + " equals the published maximum."];
    default: return [label, "Below maximum", value + " is below the " + maximum + " maximum."];
  }
}

export function mountHardwareCase(root) {
  if (!root || root.querySelector("[data-hardware-case]")) return;
  root.innerHTML = `
    <article class="hardware-case" data-hardware-case aria-labelledby="hardware-title">
      <header class="hardware-heading">
        <span class="kicker">D05 · Component review</span>
        <h1 id="hardware-title">Check the proposed closer</h1>
        <p>D05 checks the original Zoo ZDC0024. Use the moving leaf’s dimensions and weight. The published maxima give an initial screen only.</p>
      </header>
      <div class="hardware-case-grid">
        <section class="hardware-entry" aria-labelledby="hardware-input-title">
          <h2 id="hardware-input-title">Enquiry measurements</h2>
          <p class="hardware-example-note">Authored D05 example · A 1,150 mm door leaf weighing 86 kg is proposed with a ZDC0024 closer. Edit the measurements to review another case.</p>
          <label class="hardware-field">Width refers to
            <select data-width-basis>
              <option value="leaf">Door leaf</option><option value="opening">Structural opening</option>
              <option value="frame">Door frame</option><option value="unknown">Unspecified</option>
            </select>
          </label>
          <div class="hardware-measurements">
            <label class="hardware-field">Recorded width (mm)
          <input type="text" inputmode="decimal" autocomplete="off" maxlength="48" data-width-mm aria-describedby="hardware-width-note">
            </label>
            <label class="hardware-field">Leaf weight (kg)
          <input type="text" inputmode="decimal" autocomplete="off" maxlength="48" data-weight-kg aria-describedby="hardware-weight-note">
            </label>
          </div>
          <button type="button" class="button secondary" data-hardware-reset>Reset D05 example</button>
        </section>
        <section class="hardware-result" aria-labelledby="hardware-result-title">
          <span class="kicker">Component check · ZDC0024</span>
          <h2 id="hardware-result-title"></h2>
          <dl class="hardware-readings"></dl>
          <p class="hardware-action"></p>
          <a class="opening-shortcut" data-team-link href="handover.html#hardware-D05">Open these measurements in team handover →</a>
          <small data-storage-note hidden>Allow tab storage to transfer these measurements.</small>
          <span class="hardware-announcement" role="status" aria-atomic="true"></span>
        </section>
      </div>
      <section class="hardware-reference" aria-labelledby="hardware-source-title">
        <h2 id="hardware-source-title">Which model is specified?</h2>
        <div>
          <p><strong>ZDC0024 · D05.</strong> The original sheet lists maxima of 1,100 mm and 80 kg. Obtain the mounting limits for the exact closer before selection.</p>
          <a href="${source}">Original component sheet · Decrobond, page 1 ↗</a>
          <p class="hardware-variant"><strong>ZDC0024A · Separate example.</strong> Zoo gives fitting-specific limits for the A series. Door-mounted on the push side (Fig 6), the maxima are 950 mm and 60 kg. The next example uses its own leaf measurements.</p>
          <a href="https://store.zoohardware.co.uk/document/17839/zdc0024a_datasheet_v2-1.pdf#page=1">A-series technical sheet · Zoo, page 1 ↗</a><br>
          <a href="assembly.html#combined" data-mounting-example>Compare A-series fitting positions →</a>
        </div>
      </section>
    </article>`;
  const basis = root.querySelector("[data-width-basis]");
  const width = root.querySelector("[data-width-mm]");
  const weight = root.querySelector("[data-weight-kg]");
  const panel = root.querySelector(".hardware-result");
  const heading = root.querySelector("#hardware-result-title");
  const readings = root.querySelector(".hardware-readings");
  const action = root.querySelector(".hardware-action");
  const announcement = root.querySelector(".hardware-announcement");

  function render() {
    const inputs = { widthBasis: basis.value, widthMm: width.value, weightKg: weight.value };
    const result = evaluateHardwareCase(inputs);
    let saved = true;
    try { sessionStorage.setItem(hardwareKey, JSON.stringify(inputs)); }
    catch { saved = false; }
    root.querySelector("[data-team-link]").hidden = !saved;
    root.querySelector("[data-storage-note]").hidden = saved;
    const outcome = outcomes[result.status];
    panel.dataset.outcome = result.status;
    heading.textContent = outcome.title;
    action.textContent = outcome.action;
    readings.replaceChildren();
    const summary = [outcome.title];
    for (const [kind, input] of [["width", width], ["weight", weight]]) {
      const field = result[kind];
      input.setAttribute("aria-invalid", String(field.state === "invalid"));
      const [label, finding, explanation] = describe(field, kind, basis.value);
      summary.push(label + ", " + finding.toLowerCase());
      const line = document.createElement("div");
      const name = document.createElement("dt");
      const value = document.createElement("dd");
      const note = document.createElement("dd");
      name.textContent = label;
      value.textContent = finding;
      value.className = "hardware-finding";
      note.textContent = explanation;
      note.id = "hardware-" + kind + "-note";
      line.dataset.state = field.state;
      line.append(name, value, note);
      readings.append(line);
    }
    announcement.textContent = summary.join(". ") + ".";
  }
  function setMeasurements(input) {
    basis.value = input.widthBasis;
    width.value = String(input.widthMm);
    weight.value = String(input.weightKg);
    render();
  }
  basis.addEventListener("change", render);
  width.addEventListener("input", render);
  weight.addEventListener("input", render);
  root.querySelector("[data-hardware-reset]").addEventListener("click", () => setMeasurements(example));
  setMeasurements(readHardwareInputs());
}
