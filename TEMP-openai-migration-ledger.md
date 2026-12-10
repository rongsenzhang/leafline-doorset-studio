# Leafline model migration · 10 December 2026

The project owner selected GPT-6.2 Sol for both public AI workflows and approved implementation. The service uses its existing OpenAI project key in Cloudflare. Live model selection is in the Worker. The public D07 recording was regenerated with this model using the original illustrative enquiry. Earlier recordings remain in their own Git releases.

| Workload | Integration and compatibility decision | Verification |
| --- | --- | --- |
| Review a sample opening | Direct OpenAI Responses API, GPT-6.2 Sol, low reasoning, 1,024 output tokens. Scope the SQLite cache by model, policy and source digest. Constrain the generated question vocabulary in the output schema and check the model identity in the provider response. | Worker tests check submitted model, quota, evidence lines, structured output and concurrent cache reservations. |
| Extract fields from an enquiry | Same model and transport, low reasoning and 2,048 output tokens. Verify verbatim text and scan literal FD mentions before showing a result. | Extraction tests exercise the submitted parameters, source spans and rejection of incomplete messages. |

Both endpoints returned verified, live GPT-6.2 Sol results from the deployed service. D02 asked which document takes precedence for the fire rating. A separate enquiry extracted two doorsets, oak veneer and both the superseded FD30S and current FD60S. An earlier live question failed the wording guard, which led to moving that constraint into the provider schema as well.

## Runtime decisions

- Both workloads already use a single complete HTTPS response with strict JSON schemas. The frontend presents a result only after source verification. Streaming, WebSocket transport, partial message phases and verbosity tuning provide no required change to these short transactions.
- Each request carries its full instructions and evidence, uses standard processing, and sets store to false. The application holds no conversation state. Organisation-level residency and retention settings are outside the application and were not inspected.
- Built-in tools, function dispatch, multi-turn reasoning preservation, encrypted reasoning, summaries, long-context compaction and persistent prompt caches have no role in these short single-turn extractions. Source-backed sample answers have a dedicated application cache. Enquiry text has none.
- Cloudflare fetches the OpenAI endpoint directly. This version requires no intermediary provider, SDK change, agent framework or change to repository instruction files.

[Model capabilities](https://developers.openai.com/api/docs/models/gpt-6.2-sol) · [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)
