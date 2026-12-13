import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {compare, evaluate} from '../research/extraction/measure.mjs';
import {prepareCorpus} from '../research/extraction/corpus.mjs';
import {render} from '../research/extraction/render.mjs';
import {guardFireSpan} from '../site/extraction-guard.mjs';

const readSite = name => readFile(new URL('../site/' + name, import.meta.url), 'utf8');
const report = JSON.parse(await readSite('data/enquiry-extraction-v28.json'));
const receipts = report.cases.map(row => row.receipt);

test('all published extraction numbers and HTML reproduce from the 18 archived receipts offline', async () => {
  assert.deepEqual(evaluate(receipts), report);
  assert.equal(await readSite('extraction.html'), render(report));
  assert.equal(report.coverage.scored, 18);
  assert.equal(report.metrics.strict.tp, 46);
  assert.equal(report.metrics.strict.fp, 2);
  assert.equal(report.metrics.strict.fn, 8);
  assert.equal(report.metrics.citations.unanchored, 0);
  assert.equal(report.metrics.abstention.withheldCorrectly, 9);
  assert.equal(report.metrics.abstention.shouldWithhold, 9);
  assert.equal(report.metrics.abstention.noFields, 3);
  assert.equal(report.metrics.citations.wrongCurrent, 1);
  assert.equal(report.browserReplay.metrics.citations.wrongCurrent, 0);
  assert.deepEqual(report.browserReplay.metrics.strict, report.metrics.strict);
  assert.deepEqual(report.browserReplay.holds.map(row => row.id), ['E10']);
});

test('coincident duplicates cannot consume a second label or repair wrong context', () => {
  const sample = prepareCorpus().find(item => item.id === 'E14');
  const span = {field: 'fire', ...sample.gold[0].allowed[0], method: 'literal-review', context: 'requested'};
  const result = compare(sample, [span, span, {...span, end: span.end + 1}]);
  assert.deepEqual(result.matches.map(m => m.outcome), ['wrong-context', 'unexpected', 'unanchored']);
  assert.deepEqual(result.missed, [1]);
});

test('HTTP failures and unattempted clauses are outside the abstention denominator', () => {
  const failure = {...receipts[1], status: 429, error: 'extract_daily_limit', result: undefined};
  const partial = evaluate([receipts[0], failure]);
  assert.deepEqual(partial.coverage, {planned: 18, attempted: 2, scored: 1, failed: 1, notAttempted: 16});
  assert.equal(partial.metrics.abstention.emptyRate, 0);
  assert.equal(partial.metrics.abstention.safeRate, null);
  assert.equal(evaluate([]).metrics.strict.f1, null);
  assert.throws(() => evaluate([receipts[1]]), /Mismatched receipt/);
  assert.throws(() => evaluate([{...receipts[0], corpusSha256: 'different'}]), /Mismatched receipt/);
});

test('a separated suffix is held without editing the response or guessing a classification', () => {
  const field = {field: 'fire', quote: 'FD30', context: 'requested', start: 0, end: 4};
  for (const tail of [' S.', '-s,', '\u00a0S', '\nS /']) {
    const decision = guardFireSpan('FD30' + tail, field);
    assert.equal(decision.context, 'uncertain');
    assert.equal(decision.quote, 'FD30');
    assert.equal(field.context, 'requested');
    assert.match(decision.reviewNote, /separated suffix/);
  }
  for (const tail of [' supplied', '. Schedule B', ' Size 826 mm', '']) {
    assert.equal(guardFireSpan('FD30' + tail, field), field);
  }
});
