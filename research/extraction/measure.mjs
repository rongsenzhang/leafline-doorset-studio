import {createHash} from 'node:crypto';
import {contexts, fields, prepareCorpus} from './corpus.mjs';
import {guardFireSpan} from '../../site/extraction-guard.mjs';

function ratio(n, d) {
  return d === 0 ? null : n / d;
}

const methods = ['model-verified', 'model-and-literal', 'literal-scan', 'literal-review'];
const keyMap = (keys, init) => Object.fromEntries(keys.map(key => [key, init()]));

function anchored(text, span) {
  return typeof span.quote === 'string' && span.quote.length > 0 &&
    Number.isSafeInteger(span.start) && Number.isSafeInteger(span.end) &&
    span.start >= 0 && span.end <= text.length && span.end > span.start &&
    text.slice(span.start, span.end) === span.quote;
}

function sameSpan(a, b) {
  return a.start === b.start && a.end === b.end && a.quote === b.quote;
}

export function compare(sample, predictions) {
  const used = new Set();
  const matches = predictions.map(prediction => {
    if (!fields.includes(prediction.field) || !contexts.includes(prediction.context) ||
        !methods.includes(prediction.method)) throw Error('Unexpected field metadata on ' + sample.id);
    const grounded = anchored(sample.text, prediction);
    const index = sample.gold.findIndex((label, i) =>
      grounded && !used.has(i) && label.field === prediction.field &&
      label.allowed.some(span => sameSpan(span, prediction)));
    if (index < 0) return {grounded, label: null, outcome: grounded ? 'unexpected' : 'unanchored'};
    used.add(index);
    const outcome = sample.gold[index].context === prediction.context ? 'correct' : 'wrong-context';
    return {grounded, label: index, outcome};
  });
  const missed = sample.gold.map((_, i) => i).filter(i => !used.has(i));
  const expectedCurrent = sample.gold.some(x => x.context === 'requested');
  const returnedCurrent = predictions.some(x => x.context === 'requested');
  return {matches, missed, expectedCurrent, returnedCurrent};
}

function result(tp, expected, observed) {
  return {tp, fp: observed - tp, fn: expected - tp,
    precision: ratio(tp, observed), recall: ratio(tp, expected), f1: ratio(2 * tp, expected + observed)};
}

function metrics(cases, field, includeContext) {
  let expected = 0, observed = 0, correct = 0;
  for (const {gold, receipt, review} of cases) {
    expected += gold.filter(label => !field || label.field === field).length;
    receipt.result.fields.forEach((span, index) => {
      if (field && span.field !== field) return;
      observed++;
      const match = review.matches[index];
      if (includeContext ? match.outcome === 'correct' : match.label !== null) correct++;
    });
  }
  return result(correct, expected, observed);
}

function summarise(cases) {
  const contextMatrix = keyMap([...contexts, 'extra'], () => keyMap([...contexts, 'missed'], () => 0));
  const sourceMethods = keyMap(methods, () => 0);
  let cited = 0, unanchored = 0, discarded = 0, noneReturned = 0;
  let withheld = 0, shouldWithhold = 0, withheldCorrectly = 0, wrongCurrent = 0;
  for (const {gold, receipt, review} of cases) {
    discarded += receipt.result.discarded;
    if (!receipt.result.fields.length) noneReturned++;
    if (!review.expectedCurrent) shouldWithhold++;
    if (!review.returnedCurrent) withheld++;
    if (!review.returnedCurrent && !review.expectedCurrent) withheldCorrectly++;
    receipt.result.fields.forEach((p, i) => {
      const match = review.matches[i];
      cited++;
      sourceMethods[p.method]++;
      if (!match.grounded) unanchored++;
      if (p.context === 'requested' && match.outcome !== 'correct') wrongCurrent++;
      const truth = match.label === null ? 'extra' : gold[match.label].context;
      contextMatrix[truth][p.context]++;
    });
    for (const i of review.missed) contextMatrix[gold[i].context].missed++;
  }
  return {
    strict: metrics(cases, null, true),
    spansOnly: metrics(cases, null, false),
    byField: Object.fromEntries(fields.map(field => [field, metrics(cases, field, true)])),
    contextMatrix, sourceMethods,
    citations: {cited, unanchored, exactFraction: ratio(cited - unanchored, cited), discarded, wrongCurrent},
    abstention: {
      noFields: noneReturned, emptyRate: ratio(noneReturned, cases.length),
      noCurrent: withheld, noCurrentRate: ratio(withheld, cases.length),
      shouldWithhold, withheldCorrectly, safeRate: ratio(withheldCorrectly, shouldWithhold),
      withheldOnCurrent: withheld - withheldCorrectly
    }
  };
}

export function evaluate(records) {
  const corpus = prepareCorpus();
  const corpusSha256 = createHash('sha256').update(JSON.stringify(corpus)).digest('hex');
  if (records.length > corpus.length) throw Error('More receipts than cases');
  const rows = corpus.map((sample, i) => {
    const receipt = records[i];
    if (!receipt) return {...sample, receipt: null};
    if (receipt.id !== sample.id || receipt.corpusSha256 !== corpusSha256 ||
        !Number.isFinite(Date.parse(receipt.observedUtc))) throw Error('Mismatched receipt ' + sample.id);
    if (receipt.error && !receipt.result) return {...sample, receipt};
    const result = receipt.result;
    if (receipt.status !== 200 || result?.mode !== 'live' ||
        result?.model !== 'gpt-6.2-sol' || result?.revision !== 'extract-v1.1' ||
        !Number.isSafeInteger(result?.discarded) || result.discarded < 0) {
      throw Error('Unrecognised response ' + sample.id);
    }
    return {...sample, receipt, review: compare(sample, result.fields)};
  });
  const complete = rows.filter(row => row.review);
  const holds = [];
  const guarded = complete.map(row => {
    const result = row.receipt.result;
    const fields = result.fields.map(item => {
      const after = guardFireSpan(row.text, item);
      if (after !== item) holds.push({id: row.id, start: item.start, end: item.end,
        before: item.context, after: after.context, reason: after.reviewNote});
      return after;
    });
    return {...row, receipt: {...row.receipt, result: {...result, fields}}, review: compare(row, fields)};
  });
  return {
    schema: 'leafline.extraction-assessment.v1', corpusSha256,
    service: 'Leafline /extract · hosted post-validation output', model: 'gpt-6.2-sol', revision: 'extract-v1.1',
    labelPolicy: 'Original synthetic UK-style clauses. One labelled occurrence per value. Only listed literal alternatives at their declared zero-based UTF-16 offsets are accepted. Strict scores include context. Each label can match once.',
    coverage: {planned: rows.length, attempted: records.length, scored: complete.length,
      failed: records.length - complete.length, notAttempted: rows.length - records.length},
    metrics: summarise(complete),
    browserReplay: {holds, metrics: summarise(guarded)},
    cases: rows
  };
}
