# Optional source-grounded review assistant

The public studio remains usable without this service. The sample-review endpoint accepts two choices from the visitor, the opening and the task. It sends the two original lines for that opening and an application-owned review prompt to OpenAI's Responses endpoint. Visitors can ask it to draft a clarification question for a customer or a handover question for a colleague.

The model selects an optional supporting observation and writes the question. Leafline renders the factual explanation from checked source values. Each observation has an explicit source reference. The question must request information about this opening's outstanding review topic, use the restricted review vocabulary and contain no numbers or technical codes. Unsupported wording and incomplete responses are withheld. The server validates the model's reference IDs and attaches the exact source texts and their line numbers. A reviewer retains technical and commercial decision authority.

The separate **typed enquiry extraction** workflow sends a short, explicitly submitted nonconfidential snippet to the provider. It returns candidate wording alongside literal spans in the visitor's text. The extractor supports opening IDs, fire and acoustic requirements, dimensions, quantities and finishes. It labels spans as requested, superseded or uncertain. A literal match establishes that the words appeared. Interpreting which revision governs and deciding what to price remain reviewer tasks.

After a successful structured model response, the Worker also scans the original text for literal FD codes. For example, if the model quotes only the earlier FD30S or proposes an overly broad phrase around the current FD60S, the scanner returns both exact tokens. Repeated values, competing active values, negation and conditions require review. Unfamiliar numeric FD forms are shown as uncertain. This targeted scan supports commonly written FD30, FD60, FD90 and FD120, with an optional S suffix. It does not assess fire performance.

Each field carries its extraction method. `model-verified` identifies a model-proposed excerpt verified against the source. `model-and-literal` identifies an excerpt also located by the FD scan. `literal-scan` identifies an FD token found independently of the model. `literal-review` identifies a scanner-only token with an unfamiliar form, a potentially compound boundary or repeated wording. The context is reported separately. The discarded count covers rejected or duplicate model suggestions.

## Deploy

Use a Cloudflare account with Workers and SQLite-backed Durable Objects. The Wrangler configuration creates one named Worker, binds the `REVIEWS` namespace and declares the initial SQLite-backed class migration. Store the key only as the `OPENAI_API_KEY` Worker secret through your approved credential-management route. For manual setup, Wrangler's secret command prompts for the value.

```sh
npx wrangler deploy --config worker/wrangler.jsonc
npx wrangler secret put OPENAI_API_KEY --config worker/wrangler.jsonc
```

The secret is available to the Durable Object after deployment. The browser, Git repository and Pages build never need its value. Both live routes check the model identifier on the upstream response against GPT-6.2 Sol or its dated snapshot. The Pages integration should address the Worker URL from the deployment. An explicit origin allowlist permits the published GitHub Pages origin and local loopback origins for development. Browser origin checks apply across the entire Pages origin. The server-side budget also covers direct API clients.

The bundled texts originate in [the CSV schedule](../site/sample/schedule.csv) and [the TXT specification](../site/sample/specification.txt). Regenerate the source module with `node worker/build-sources.mjs` after an intentional source change. Review the supported observations and examples against the new wording before deploying. The test suite compares the generated file byte-for-byte with the committed module. The review cache and its eight task budgets are keyed by source hash, model and policy. Increment the policy prefix in the Worker revision for an intentional incompatible prompt or validation change.

## API

| Request | Result |
| --- | --- |
| GET /health | A JSON object with configured, model, revision and the custom enquiry allowance (daily maximum, UTC reset and cumulative cap). Configured means the secret is present and the durable ledger is accessible. Checking health makes zero inference calls. During a known provider cooldown it also returns a coarse providerStatus code. |
| POST /review | Send an application/json object containing exactly door (D01, D02, D03 or D04) and intent (clarify or handover), with an allowed Origin header. |
| Successful review | mode is live for a fresh inference or cached for a stored result. The object includes door, intent, model, revision, summary, nextStep, statements and citations. Each statement lists the references supporting its text. Citation S1 identifies the CSV row, S2 the TXT line. |
| POST /extract | Send exactly `{"text":"…"}`, between 20 and 600 UTF-16 code units of plain text. The visitor explicitly enters and submits nonconfidential text. |
| Successful extraction | Returns `mode: "live"`, model, extraction revision, fields and a discarded count. Each field includes its category, verbatim quote, context, start and end offsets. JavaScript `text.slice(start, end)` must equal the returned quote. Zero verified fields is possible. |
| Failed review or extraction | The error field gives a coarse status. In-progress requests return 409 busy with Retry-After. A consumed case allowance returns 429 budget_exhausted. Missing binding or key, provider unavailability, invalid generated text and input errors remain visible. |

Upstream rejections are reported as `invalid_credential`, `provider_quota`, `provider_rate_limited`, `provider_access_denied`, `model_unavailable` or `upstream_request_rejected`. They return 503 and Retry-After. An administrator can check the relevant credential, paid quota, model access or request settings and retry once the cooldown ends. Provider message strings and authorization headers never appear in responses.

## Runtime, persistence and limits

The model is `gpt-6.2-sol`, with a maximum of 1,024 output tokens per attempted sample review, low reasoning effort, strict structured output and `store: false`. The server reads a single completed assistant message. An absent key consumes zero calls. See the [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create), [structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs) and [model capabilities](https://developers.openai.com/api/docs/models/gpt-6.2-sol).

All visitors share the same Durable Object instance by name. SQL rows key reservations and cached results by source/policy revision, door and task. A synchronous reservation precedes inference. A 90-second lease blocks overlapping work, a 40-second request timeout bounds the upstream wait, and a unique lease token prevents a late response overwriting a newer result. A restart preserves attempts and cached results. The database stores task selectors, technical state and validated model output. The sample-review endpoint accepts only the opening and task selectors. Hosting providers still handle the network requests; OpenAI's own retention policies apply to provider-side processing. [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data)

There are four openings, two tasks and two counted attempts per pair, for at most **16 potentially billable generation attempts per source/policy revision**. All later successes for that pair are served from the shared cache. Invalid generated output, timeout, transport failure and ambiguous upstream server errors consume an attempt. Definitive input, authentication, permission or quota rejection restores only its own reservation and starts a shared cooldown of 60–180 seconds. The cooldown is enforced inside the Durable Object across all cases. These request and output-token limits cap exposure within this service for the revision. Deleting the namespace, changing the revision, input-token charges, hosting charges and other uses of the same API account must be considered separately.

All visitors share **30 potentially billable extraction attempts per UTC day**, separate from the sample review allowance. A fresh allowance opens at 00:00 UTC every day. Reservations for the current day survive deployments and Worker restarts. The next extraction request removes previous days’ reservations once their leases have ended. A lease still active at midnight keeps its original day and prevents a second concurrent request. Each submission makes at most one provider call and allows up to 2,048 model output tokens. When the daily allowance is spent, the endpoint returns `extract_daily_limit` with a `Retry-After` header giving the seconds to the next UTC day. Definitive pre-generation provider rejections and the global cooldown follow the same handling as sample reviews.

Leafline does not log or persist the text or its extracted spans. The extraction SQL table stores an opaque request ticket, UTC day, version and lease expiry; the snippet exists in memory during processing. This feature makes one server-to-provider inference request when the visitor presses Send. The static page's uploaded files, prices and notes are outside that request.

## Verification

```sh
node --test tests/assistant.test.mjs tests/extract.test.mjs
```

Node 22.13+ provides the built-in SQLite module used by the regression tests. The tests exercise the real SQL and compare the actual source lines, with an injected local transport in place of paid requests. They cover citations and restricted output, rejected extra fields, absent credentials, provider cooldowns, concurrent requests, late responses after lease expiry, persistent cache, durable attempt ceilings and unknown provider messages.
