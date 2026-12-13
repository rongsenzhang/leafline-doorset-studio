import { guardFireSpan } from "./extraction-guard.mjs";

const example =
  "The earlier schedule listed FD30S for door D07. Please price D07 to FD60S; the acoustic target is still awaiting confirmation.";

const errorMessages = {
  unconfigured: "The hosted extraction service is unconfigured.",
  busy: "An extraction request is already in progress. Try again later.",
  invalid_request:
    "The service could not accept this excerpt. Use 20–600 characters of plain text.",
  extract_daily_limit:
    "All 30 shared attempts for this UTC day have been used. The allowance resets at 00:00 UTC. You can still view the recorded D07 extraction above.",
  upstream_unavailable: "The AI provider is temporarily unavailable.",
  storage_unavailable: "The service cannot access its usage ledger.",
  unverified_output:
    "The service could not verify the extracted fields against the excerpt.",
  invalid_credential:
    "The AI provider could not authenticate the hosted service.",
  provider_quota: "The hosted service has reached its provider quota.",
  provider_rate_limited:
    "The AI provider is temporarily limiting extraction requests.",
  model_unavailable: "The configured AI model is unavailable.",
  provider_access_denied:
    "The AI provider denied access to the hosted service.",
  upstream_request_rejected:
    "The AI provider rejected this extraction request.",
};

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (typeof text === "string") node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function mountExtractor(container, { endpoint } = {}) {
  if (!container) return;
  const base =
    typeof endpoint === "string" ? endpoint.trim().replace(/\/+$/, "") : "";
  const panel = element("section", undefined, "assistant-panel extract-panel");
  panel.setAttribute("aria-label", "Extract fields from an enquiry");
  const title = element("h3", "Extract fields from an enquiry");
  const intro = element(
    "p",
    "Inspect a recorded extraction of the D07 enquiry, or submit your own public example to identify door requirements and revisions.",
    "assistant-intro",
  );
  const saved = recordedExample();
  const assessment = element("a", "Inspect 18 recorded extraction checks");
  assessment.href = "extraction.html";
  intro.append(document.createTextNode(" "), assessment);
  const form = element("form");
  const label = element("label", "Enquiry excerpt", "field");
  const input = element("textarea");
  input.value = example;
  input.rows = 4;
  input.minLength = 20;
  input.maxLength = 600;
  input.required = true;
  input.autocomplete = "off";
  label.append(input);
  const count = element("p", undefined, "excerpt-count");
  const consentLabel = element("label", undefined, "excerpt-consent");
  const consent = element("input");
  consent.type = "checkbox";
  consent.required = true;
  consentLabel.append(
    consent,
    element("span", "I agree to send this excerpt to OpenAI."),
  );
  const send = element("button", "Send excerpt to OpenAI", "button main");
  send.type = "submit";
  const status = element("p", "", "assistant-status");
  status.setAttribute("role", "status");
  const allowance = element(
    "p",
    "All visitors share 30 live extraction attempts per day. The allowance resets at 00:00 UTC.",
    "assistant-version",
  );
  const result = element("div", "", "assistant-result excerpt-result");
  let pending = false;
  let cappedUntil = 0;

  function update() {
    const length = input.value.trim().length;
    count.textContent = length + " / 600 characters · 20 minimum";
    send.disabled =
      pending ||
      Date.now() < cappedUntil ||
      !base ||
      !consent.checked ||
      length < 20 ||
      length > 600;
    consent.disabled = pending || !base || Date.now() < cappedUntil;
    input.readOnly = pending;
  }

  input.addEventListener("input", () => {
    consent.checked = false;
    result.replaceChildren();
    if (Date.now() >= cappedUntil) status.textContent = "";
    update();
  });
  consent.addEventListener("change", update);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (
      pending ||
      Date.now() < cappedUntil ||
      !base ||
      !consent.checked ||
      text.length < 20 ||
      text.length > 600
    )
      return;
    input.value = text;
    pending = true;
    update();
    result.replaceChildren();
    result.setAttribute("aria-busy", "true");
    status.textContent = "Sending your excerpt for extraction…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 85000);
    try {
      const response = await fetch(base + "/extract", {
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        const reason = body?.error;
        if (reason === "extract_daily_limit") {
          const now = new Date();
          const resetAt = Date.UTC(
            now.getUTCFullYear(),
            now.getUTCMonth(),
            now.getUTCDate() + 1,
          );
          const retrySeconds = Number(response.headers.get("Retry-After"));
          const wait = retrySeconds > 0 && retrySeconds <= 86400
            ? retrySeconds * 1000 : resetAt - now.getTime();
          const unlockAt = now.getTime() + wait;
          cappedUntil = unlockAt;
          setTimeout(() => {
            if (cappedUntil !== unlockAt) return;
            cappedUntil = 0;
            if (status.textContent === errorMessages.extract_daily_limit)
              status.textContent = "The daily allowance has reset.";
            update();
          }, wait);
        }
        status.textContent = Object.hasOwn(errorMessages, reason)
          ? errorMessages[reason]
          : "The hosted extraction service is unavailable.";
        return;
      }
      if (input.value !== text) {
        status.textContent =
          "The excerpt changed. Submit the current version to extract its fields.";
        return;
      }
      const review = checkExtraction(text, body);
      if (!review) {
        status.textContent =
          "The returned fields could not be traced to the submitted excerpt. Review the original wording.";
        return;
      }
      displayExtraction(result, text, review);
      status.textContent =
        "Live extraction complete. Review the linked wording before using a field.";
    } catch (error) {
      status.textContent =
        error.name === "AbortError"
          ? "The extraction request timed out."
          : "The hosted service could not be reached.";
    } finally {
      clearTimeout(timeout);
      pending = false;
      consent.checked = false;
      result.removeAttribute("aria-busy");
      update();
    }
  });
  update();
  if (!base)
    status.textContent = "The hosted extraction endpoint is unconfigured.";
  form.append(label, count, allowance, consentLabel, send);
  panel.append(title, intro, saved, form, status, result);
  container.replaceChildren(panel);
}

function recordedExample() {
  const panel = element("details", undefined, "recorded-excerpt");
  const summary = element("summary", "View recorded D07 extraction");
  const body = element("div");
  panel.append(summary, body);
  const url = new URL("sample/worked-extraction.json", import.meta.url);
  async function load() {
    body.replaceChildren(element("p", "Loading the published example…", "hint"));
    try {
      const response = await fetch(url, { credentials: "omit" });
      if (!response.ok) throw Error();
      const record = await response.json();
      const review = record?.text === example && checkExtraction(example, record.response);
      if (!review || !/^\d{4}-\d{2}-\d{2}$/.test(record.capturedOn)) throw Error();
      const captured = new Date(record.capturedOn + "T00:00:00Z");
      if (Number.isNaN(captured.getTime()) || captured.toISOString().slice(0, 10) !== record.capturedOn) throw Error();
      const date = new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
      }).format(captured);
      const note = element("p", "Recorded on " + date +
        " from the published D07 sample. Viewing this result uses no AI allowance.", "hint");
      const original = element("blockquote", example, "recorded-source");
      const openingRows = review.fields.filter(row => row.field === "opening");
      const currentOpening = example.lastIndexOf("D07");
      const onlyEarlierCitation = openingRows.some(row => row.quote === "door D07" && row.context === "superseded") &&
        !openingRows.some(row => row.start <= currentOpening && row.end >= currentOpening + 3);
      const results = element("div", undefined, "recorded-results");
      displayExtraction(results, example, review, "recorded example");
      body.replaceChildren(note, original);
      if (onlyEarlierCitation) body.append(element("p",
        "The model cited “door D07” in the earlier sentence. The new request still names D07. Its second occurrence has no model citation in this recording.", "hint"));
      body.append(results);
    } catch {
      const retry = element("button", "Reload recorded example", "button secondary");
      retry.type = "button";
      retry.addEventListener("click", load, { once: true });
      body.replaceChildren(
        element("p", "The published example could not be loaded and verified.", "hint"), retry,
      );
    }
  }
  // Read only a bundled static asset. No visitor text or consent state reaches this path.
  void load();
  return panel;
}

const fieldNames = {
  opening: "Opening ID",
  fire: "Fire rating",
  acoustic: "Acoustic rating",
  dimensions: "Dimensions",
  quantity: "Quantity",
  finish: "Finish",
};
const contextNames = {
  requested: "Requested",
  superseded: "Superseded",
  uncertain: "Uncertain",
};
const methodNames = {
  "model-verified": "Model suggestion matched to the original wording",
  "model-and-literal": "Model suggestion and independent literal match",
  "literal-scan": "Literal scan of the source",
  "literal-review": "Literal match requiring review",
};

function checkExtraction(text, body) {
  if (
    body?.mode !== "live" ||
    typeof body.model !== "string" ||
    !body.model.trim() ||
    typeof body.revision !== "string" ||
    !body.revision.trim() ||
    !Number.isSafeInteger(body.discarded) ||
    body.discarded < 0 ||
    !Array.isArray(body.fields)
  )
    return null;
  const rows = [];
  for (const part of body.fields) {
    if (
      !part ||
      !Object.hasOwn(fieldNames, part.field) ||
      !Object.hasOwn(contextNames, part.context) ||
      typeof part.quote !== "string" ||
      !part.quote.trim() ||
      !Number.isSafeInteger(part.start) ||
      !Number.isSafeInteger(part.end) ||
      part.start < 0 ||
      part.start >= part.end ||
      part.end > text.length ||
      text.slice(part.start, part.end) !== part.quote
    )
      return null;
    rows.push(guardFireSpan(text, part));
  }
  rows.sort((left, right) => left.start - right.start || left.end - right.end);
  return { ...body, fields: rows };
}

function locationLabel(text, start, end) {
  const firstLine = text.slice(0, start).split("\n").length;
  const lastLine = text.slice(0, end - 1).split("\n").length;
  const lines =
    firstLine === lastLine
      ? "Line " + firstLine
      : "Lines " + firstLine + "–" + lastLine;
  return lines + " · offsets [" + start + ", " + end + ")";
}

function displayExtraction(container, text, review, sourceLabel = "submitted excerpt") {
  const title = element("h4", "Source-linked fields");
  const guide = element(
    "p",
    "Each label describes the wording around that occurrence in the " + sourceLabel +
      ". An opening ID may appear in both an earlier and a current instruction. Offsets use zero-based UTF-16 positions, ending just after the final character.",
    "hint",
  );
  const list = element("ul", undefined, "excerpt-grid");
  for (const part of review.fields) {
    const item = element("li");
    item.dataset.context = part.context;
    item.append(
      element(
        "strong",
        fieldNames[part.field] + " · " + contextNames[part.context],
      ),
      element("blockquote", part.quote),
      element(
        "p",
        locationLabel(text, part.start, part.end),
        "excerpt-location",
      ),
    );
    if (typeof part.method === "string" && part.method.length && part.method.length <= 80) {
      item.append(element("p", "Method · " + (Object.hasOwn(methodNames,part.method) ?
        methodNames[part.method] : part.method), "excerpt-location"));
    }
    if (part.reviewNote) item.append(element("p", part.reviewNote, "hint"));
    list.append(item);
  }
  const unknowns = element("div", undefined, "excerpt-unknowns");
  const groups = [
    [
      "Uncertain wording",
      (rows) => rows.some((part) => part.context === "uncertain"),
    ],
    [
      "Only superseded citations",
      (rows) =>
        rows.length && rows.every((part) => part.context === "superseded"),
    ],
    ["No cited value", (rows) => !rows.length],
  ];
  for (const [label, applies] of groups) {
    const matching = Object.entries(fieldNames)
      .filter(([key]) =>
        applies(review.fields.filter((part) => part.field === key)),
      )
      .map(([, label]) => label.toLowerCase());
    if (matching.length) {
      const line = element("p");
      line.append(
        element("strong", label),
        document.createTextNode(" · " + matching.join(", ")),
      );
      unknowns.append(line);
    }
  }
  const note = element(
    "p",
    review.model +
      " · " +
      review.revision +
      " · " +
      review.discarded +
      " discarded " +
      (review.discarded === 1 ? "candidate" : "candidates"),
    "assistant-version",
  );
  container.replaceChildren(title, guide);
  if (review.fields.length) container.append(list);
  else
    container.append(
      element(
        "p",
        "The service returned no source-linked fields for this excerpt.",
      ),
    );
  if (unknowns.childNodes.length) container.append(unknowns);
  container.append(note);
}
