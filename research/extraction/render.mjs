import {contexts} from './corpus.mjs';

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const percent = value => value === null ? '—' : (100 * value).toFixed(1) + '%';
const title = value => value[0].toUpperCase() + value.slice(1);
const columns = ['tp', 'fp', 'fn', 'precision', 'recall', 'f1'];
const methods = {
  'model-verified': 'Verified model excerpt', 'model-and-literal': 'Model + literal scan',
  'literal-scan': 'Literal scan', 'literal-review': 'Literal scan for review'
};
function scoreRow(label, counts) {
  const cells = columns.map(key => '<td>' +
    (['tp', 'fp', 'fn'].includes(key) ? counts[key] : percent(counts[key])) + '</td>');
  const heading = label === 'dimensions' ? 'Size' : title(label);
  return '<tr><th scope="row">' + heading + '</th>' + cells.join('') + '</tr>';
}

function spanLine(span, field, context, result, method) {
  const methodLabel = method ? ' · ' + methods[method] : '';
  return `<li><strong>${title(field)} · ${context}</strong>
    <span>“${escape(span.quote)}” · [${span.start}, ${span.end})${methodLabel}</span>
    <span class="outcome">${result}</span></li>`;
}

function casePanel(row) {
  const {receipt, review, gold} = row;
  const counts = review.matches.filter(x => x.outcome === 'correct').length;
  const problem = counts !== gold.length || counts !== review.matches.length;
  const outcome = problem ? 'Check differences' : gold.length === 0 ? 'Empty as expected' : 'Matched';
  const predictions = receipt.result.fields.map((span, i) => {
    const match = review.matches[i];
    const label = gold[match.label];
    const result = {
      correct: 'Match', 'wrong-context': 'Expected ' + label?.context, unanchored: 'Invalid offset',
      unexpected: 'Unexpected field or span'
    }[match.outcome];
    return spanLine(span, span.field, span.context, result, span.method);
  });
  const misses = review.missed.map(i => {
    const label = gold[i];
    return spanLine(label.allowed[0], label.field, label.context, 'Missed');
  });
  return `<details id="${row.id}" data-problem="${problem}">
    <summary>${row.id} · ${escape(row.title)} <span>${outcome}</span></summary>
    <blockquote>${escape(row.text)}</blockquote>
    <p class="source-note">${gold.length} labelled · ${predictions.length} returned · ${counts} strict matches · ${receipt.result.discarded} discarded by the service</p>
    ${gold.length + predictions.length ? '<ul class="citations">' + predictions.join('') + misses.join('') + '</ul>' : '<p>The label set and the response are both empty.</p>'}
  </details>`;
}

export function render(report) {
  const {coverage, metrics, browserReplay} = report;
  const {strict, abstention, citations, byField, sourceMethods} = metrics;
  const holds = browserReplay.holds;
  if (coverage.scored !== 18 || holds.length !== 1 || holds[0].id !== 'E10') {
    throw Error('This page describes a specific complete run. Review the prose before replacing it.');
  }
  const rows = Object.entries(byField).map(([field, counts]) => scoreRow(field, counts));
  const matrix = Object.entries(metrics.contextMatrix).map(([name, row]) => {
    const cells = [...contexts, 'missed'].map(key => '<td>' + row[key] + '</td>');
    return '<tr><th scope="row">' + title(name) + '</th>' + cells.join('') + '</tr>';
  });
  const scannerOnly = sourceMethods['literal-scan'] + sourceMethods['literal-review'];
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Enquiry extraction results · Leafline</title>
<link rel="icon" href="assets/mark.svg">
<link rel="stylesheet" href="style.css"><link rel="stylesheet" href="audit.css">
<link rel="stylesheet" href="door-recall.css"><link rel="stylesheet" href="extraction.css">
</head>
<body>
<a class="skip" href="#scores">Skip to field results</a>
<header class="topbar"><div class="wrap mast">
<a class="brand" href="index.html"><img src="assets/mark.svg" alt="" width="34" height="34">Leafline</a>
<nav aria-label="Main navigation"><a href="index.html">Studio</a><a href="index.html#enquiry">Try the extractor</a></nav>
</div></header>
<main class="wrap dossier recall extraction">
<header class="dossier-head">
<p class="eyebrow"><i></i> Enquiry review · 13 December 2026</p>
<h1>Can we trust the wording?</h1>
<p>We sent 18 original, synthetic UK-style clauses to the hosted enquiry extractor. It returned ${citations.cited} excerpts. All could be traced to their source, yet one fire rating lost a suffix.</p>
<nav class="subnav"><a href="#suffix">Inspect the clipped rating</a><a href="#scores">Compare fields</a><a href="#cases">Review all 18 clauses</a></nav>
</header>
<section id="suffix"><p class="eyebrow">E10 · literal scan</p>
<h2>A missing letter matters.</h2>
<div class="comparison">
<div><h3>Source wording</h3><p>Supply DR_17 at <mark>FD 60 S</mark>.</p></div>
<div><h3>Hosted response</h3><p>“FD 60” · requested</p></div>
<div><h3>Browser review</h3><p>“FD 60” · uncertain</p></div>
</div>
<p>The returned text matches the source at characters [39, 44). The next two characters are “ S”. The browser now flags that omission for review. It leaves the complete requirement for an estimator to confirm.</p>
<p class="source-note">We added this check after observing E10. Replaying the same 18 responses reduced incorrect current claims from ${citations.wrongCurrent} to ${browserReplay.metrics.citations.wrongCurrent}. The incomplete span still fails strict scoring. Raw results below retain the original error.</p>
</section>
<section id="scores"><p class="eyebrow">Hosted service · ${report.model} · ${report.revision}</p>
<h2>How often was the whole field right?</h2>
<p class="finding">${strict.tp} of ${strict.tp + strict.fn} labelled occurrences matched in full.</p>
<p>Each result needs the correct field, exact source span and context. A wrong context counts as both a false positive and a miss. F1 balances precision and recall.</p>
<table class="bench scores"><caption>Six fields across ${coverage.scored} completed requests</caption>
<thead><tr><th scope="col">Field</th><th scope="col">TP</th><th scope="col">FP</th><th scope="col">FN</th><th scope="col">Precision</th><th scope="col">Recall</th><th scope="col">F1</th></tr></thead>
<tbody>${rows.join('\n')}</tbody><tfoot>${scoreRow('all fields', strict)}</tfoot>
</table>
<p class="source-note">TP = correct, FP = extra or incorrect, FN = missed or incorrect. Ignoring context raises the overall F1 to ${percent(metrics.spansOnly.f1)}. The service missed both dimensions written partly or fully in metres.</p>
<details><summary>When did the service withhold a current value?</summary>
<p>In ${abstention.noCurrent} of 18 clauses (${percent(abstention.noCurrentRate)}) nothing was marked requested. That included ${abstention.withheldCorrectly} of the ${abstention.shouldWithhold} clauses whose labels had no current requirement. The response contained no fields at all in ${abstention.noFields} clauses (${percent(abstention.emptyRate)}), including the pending ratings in E05. These are clause-level behaviours, independent of provider refusals.</p>
<table class="bench matrix"><caption>Expected context down the rows, returned context across the columns</caption>
<thead><tr><th scope="col">Expected</th><th scope="col"><abbr title="Requested">R</abbr></th><th scope="col"><abbr title="Superseded">S</abbr></th><th scope="col"><abbr title="Uncertain">U</abbr></th><th scope="col">Missed</th></tr></thead>
<tbody>${matrix.join('\n')}</tbody></table>
<p class="source-note">R = requested, S = superseded, U = uncertain. The extra row counts unmatched returned spans.</p>
</details>
<details><summary>What was measured and what was visible?</summary>
<p>The recorded pipeline combines model suggestions, source verification, context checks and a literal fire-code scan. It returned ${sourceMethods['model-verified']} verified model excerpts, ${sourceMethods['model-and-literal']} excerpts found by both routes and ${scannerOnly} from the scan alone. The service discarded ${citations.discarded} suggestions, including possible duplicates. Their content and the raw model’s hallucination rate are unknown.</p>
<p>All 18 requests succeeded. Each clause was submitted once. The original labels allowed precise variants such as “door D21” or “D21” at the same location. Zero-based UTF-16 ranges exclude the end position. All ${citations.cited} published citations reproduced the exact source characters.</p>
<p>The cases were written for this exercise. They include mixed units, conflicting schedules, revised requirements, blank targets and negative controls. Real tenders, unseen projects and commercial decisions need separate validation.</p>
</details>
</section>
<section id="cases"><p class="eyebrow">Source evidence</p>
<h2>Read each clause.</h2>
<p>Expand a case to compare the wording, published spans and missed labels. This page replays saved results without using the live allowance.</p>
<div id="filters" hidden><label for="scope">Show cases</label><select id="scope"><option value="all">All clauses</option><option value="issues">Only cases with differences</option></select>
<output id="shown" role="status"></output></div>
<div id="ledger">${report.cases.map(casePanel).join('\n')}</div>
</section>
<nav class="subnav"><a href="data/enquiry-extraction-v28.json" download>Download labels, responses and scores</a>
<a href="https://github.com/rongsenzhang/leafline-doorset-studio/tree/main/research/extraction">Reproduce the scores</a>
<a href="index.html#enquiry">Try a public enquiry →</a></nav>
</main><script type="module" src="extraction.mjs"></script></body></html>\n`;
}
