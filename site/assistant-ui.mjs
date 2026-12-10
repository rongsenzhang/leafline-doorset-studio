const intents = {
  clarify: {
    button: "Draft clarification question",
    title: "Clarification question",
  },
  handover: { button: "Draft team handover", title: "Team handover" },
};

const errors = {
  unconfigured: "The hosted review service has no AI credentials configured.",
  busy: "Another request is preparing this review.",
  budget_exhausted:
    "The generation allowance for this opening and task has been used. Review the source lines manually.",
  upstream_unavailable: "The AI provider is temporarily unavailable.",
  unverified_output:
    "The service could not verify the draft against the original source lines.",
  storage_unavailable: "The service cannot access its review storage.",
  invalid_request: "The service rejected this opening or review task.",
  invalid_credential: "The provider could not authenticate the hosted service.",
  provider_quota: "The hosted service has reached its provider quota.",
  provider_rate_limited: "The AI provider is temporarily limiting review requests.",
  model_unavailable: "The configured AI model is unavailable.",
  provider_access_denied: "The provider denied access to the hosted service.",
  upstream_request_rejected: "The AI provider rejected this review request.",
};
const sampleDoors = ["D01", "D02", "D03", "D04"];

function node(tag, text, className) {
  const result = document.createElement(tag);
  if (typeof text === "string") result.textContent = text;
  if (className) result.className = className;
  return result;
}

function validReply(reply, door, intent) {
  const index = sampleDoors.indexOf(door);
  if (
    !reply ||
    reply.door !== door ||
    reply.intent !== intent ||
    !["live", "cached"].includes(reply.mode) ||
    ![reply.summary, reply.nextStep, reply.model, reply.revision].every(
      (value) => typeof value === "string" && value.trim(),
    ) ||
    !Array.isArray(reply.citations) ||
    reply.citations.length !== 2 ||
    !Array.isArray(reply.statements) ||
    !reply.statements.length
  )
    return false;
  const first = reply.citations.find((citation) => citation?.id === "S1");
  const second = reply.citations.find((citation) => citation?.id === "S2");
  const referenced = (statement) =>
    statement &&
    typeof statement.text === "string" &&
    statement.text.trim() &&
    Array.isArray(statement.refs) &&
    statement.refs.length &&
    statement.refs.every((ref) => ref === "S1" || ref === "S2");
  return (
    first?.file === "schedule.csv" &&
    first.line === index + 2 &&
    typeof first.text === "string" &&
    first.text.startsWith(door + ",") &&
    second?.file === "specification.txt" &&
    second.line === index + 1 &&
    typeof second.text === "string" &&
    second.text.startsWith(door + ":") &&
    reply.statements.every(referenced)
  );
}

function renderReply(container, result) {
  const title = node("h4", intents[result.intent].title);
  const summary = node("p", result.summary, "assistant-summary");
  const points = node("ul", undefined, "assistant-points");
  for (const statement of result.statements) {
    const item = node("li", statement.text + " ");
    item.append(
      node("span", [...new Set(statement.refs)].join(" · "), "assistant-ref"),
    );
    points.append(item);
  }
  const step = node("p", undefined, "assistant-step");
  step.append(
    node("strong", "Next step"),
    document.createTextNode(" " + result.nextStep),
  );
  const references = node("div", undefined, "assistant-sources");
  for (const id of ["S1", "S2"]) {
    const ref = result.citations.find((citation) => citation.id === id);
    const block = node("section", undefined, "assistant-citation");
    block.append(
      node("h5", id + " · " + ref.file + " · line " + ref.line),
      node("blockquote", ref.text),
    );
    references.append(block);
  }
  const version = node(
    "p",
    result.model + " · Source revision " + result.revision,
    "assistant-version",
  );
  const duplicateSummary = result.statements.map((statement) => statement.text).join(" ") === result.summary;
  container.replaceChildren(title);
  if (!duplicateSummary && result.summary !== result.nextStep) container.append(summary);
  if (result.intent === "clarify") {
    step.textContent = result.nextStep;
    container.append(step, points);
  } else {
    container.append(points, step);
  }
  container.append(references, version);
}

export function mountAssistant(
  container,
  { door, endpoint, intent = "clarify" } = {},
) {
  if (!container) return;
  container.replaceChildren();
  if (!sampleDoors.includes(door)) return;

  const panel = node("section", undefined, "assistant-panel");
  panel.setAttribute("aria-label", "AI review for " + door);
  const heading = node("h3", "AI review · " + door);
  const detail = node(
    "p",
    "Draft a review from the two published West Wing source lines. The service receives the sample opening ID and chosen task. A reviewer decides what to record.",
    "assistant-intro",
  );
  const actions = node("div", undefined, "assistant-actions");
  const status = node("p", undefined, "assistant-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const content = node("div", undefined, "assistant-result");
  const buttons = new Map();
  const blockedIntents = new Set();
  const base =
    typeof endpoint === "string" ? endpoint.trim().replace(/\/+$/, "") : "";
  const preferred = Object.hasOwn(intents, intent) ? intent : "clarify";
  let busy = false;

  function restoreButtons() {
    for (const [task, button] of buttons)
      button.disabled = busy || !base || blockedIntents.has(task);
  }

  async function run(task) {
    if (busy || !base || blockedIntents.has(task)) return;
    busy = true;
    restoreButtons();
    content.replaceChildren();
    content.setAttribute("aria-busy", "true");
    status.textContent = "Requesting a source-grounded draft for " + door + "…";
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 85000);
    try {
      const response = await fetch(base + "/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        referrerPolicy: "no-referrer",
        signal: controller.signal,
        body: JSON.stringify({ door, intent: task }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        const code = result?.error;
        const explanation = Object.hasOwn(errors, code)
          ? errors[code]
          : "The hosted review service is unavailable.";
        if (code === "budget_exhausted") blockedIntents.add(task);
        let next = "";
        if (code === "busy" || code === "provider_rate_limited") {
          const seconds = Number(response.headers.get("Retry-After"));
          next =
            Number.isInteger(seconds) && seconds > 0
              ? " Try again in " + seconds + " seconds."
              : " Try again shortly.";
        } else if (["upstream_unavailable", "storage_unavailable"].includes(code)) {
          next = " Select the task again to retry.";
        }
        status.textContent = explanation + next;
        return;
      }
      if (!validReply(result, door, task)) {
        status.textContent =
          "The response could not be matched to both source lines for " +
          door +
          ". Use the source documents for review.";
        return;
      }
      renderReply(content, result);
      status.textContent =
        result.mode === "cached"
          ? "Saved AI draft · previously generated for this sample revision."
          : "Live AI draft · generated for this request.";
    } catch (error) {
      status.textContent =
        error.name === "AbortError"
          ? "The request timed out. Select the task again to check for a saved result."
          : "The hosted service could not be reached. Select the task again to retry.";
    } finally {
      clearTimeout(timeout);
      busy = false;
      content.removeAttribute("aria-busy");
      restoreButtons();
    }
  }

  for (const [task, config] of Object.entries(intents)) {
    const button = node(
      "button",
      config.button,
      "button " + (task === preferred ? "main" : "secondary"),
    );
    button.type = "button";
    button.dataset.intent = task;
    button.addEventListener("click", () => run(task));
    buttons.set(task, button);
    actions.append(button);
  }
  status.textContent = base
    ? "Choose a task to request a draft."
    : "The hosted review endpoint is unconfigured.";
  restoreButtons();
  panel.append(heading, detail, actions, status, content);
  container.append(panel);
}
