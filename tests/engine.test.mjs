import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePack, estimate } from '../site/engine.mjs';

const sample = name => readFileSync(new URL('../site/sample/' + name, import.meta.url), 'utf8');
const csv = sample('schedule.csv');
const spec = sample('specification.txt');
const header = csv.split('\n')[0];
const line = csv.split('\n')[1];
const statement = spec.split('\n')[0];
const rates = { leaf: 100, frame: 40, hardware: 15, hours: 1.75, hourly: 25, markup: 10 };

test('published fixtures expose the independent source lines and exact discrepancy', () => {
  const result = parsePack(csv, spec);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.unmatched, []);
  assert.deepEqual(result.rows.map(row => [row.id, row.issues.length]), [
    ['D01', 0], ['D02', 1], ['D03', 3], ['D04', 0]
  ]);
  const row = result.rows[1];
  assert.equal(row.fire, 'FD30S');
  assert.equal(row.specs[0].fields.fire, 'FD60S');
  assert.equal(row.specs[0].line, 2);
  assert.equal(row.sourceLine, 3);
  assert.deepEqual([row.issues[0].code, row.issues[0].field, row.issues[0].owner],
    ['SOURCE_CONFLICT', 'fire', 'Compliance']);
  assert.equal(result.rows[2].acoustic, null);
});

test('CSV handles BOM, reordered headers, escaped quotes and multiline fields', () => {
  const columns = ['location', 'id', 'height', 'width', 'quantity', 'fire', 'finish', 'evidence', 'acoustic'];
  const multi = '\uFEFF' + columns.join(',') + '\r\n"North, ""a""\r\nwing",d01,2040,926,1,fd30s,Oak veneer,TRAIN-E01,32\r\n';
  const { rows, errors } = parsePack(multi, statement);
  assert.deepEqual(errors, []);
  assert.equal(rows[0].location, 'North, "a" wing');
  assert.equal(rows[0].sourceLine, 2);
  assert.deepEqual(rows[0].issues, []);
});

test('malformed quotes, missing, extra or duplicate columns halt parsing', () => {
  for (const broken of [header + '\n"open', header + '\n"closed"x', header + '\na"b',
    header.replace('height,', ''), header + ',unexpected', header + ',id']) {
    const { rows, errors } = parsePack(broken, statement);
    assert.equal(rows.length, 0);
    assert.ok(errors.length);
  }
});

test('malformed records and duplicate IDs block their rows', () => {
  const result = parsePack([header, line, line + ',surplus', line.replace('D01,', '?,')].join('\n'), statement);
  const [first, second, third] = result.rows;
  assert.ok(first.issues.some(issue => issue.code === 'DUPLICATE_ID'));
  assert.ok(second.issues.some(issue => issue.code === 'DUPLICATE_ID'));
  assert.ok(second.issues.some(issue => issue.code === 'CSV_WIDTH'));
  assert.ok(third.issues.some(issue => issue.field === 'id'));
  assert.equal(third.specs.length, 0);
});

test('malformed and unknown specification lines remain visible with physical line numbers', () => {
  const { rows, unmatched } = parsePack(csv, [spec.trim(), 'D99: Fire FD60S.', 'Refer to details on next sheet.'].join('\n'));
  assert.deepEqual(unmatched.map(item => [item.id, item.line]), [['D99', 5], ['', 6]]);
  assert.equal(unmatched[1].text, 'Refer to details on next sheet.');
  assert.equal(rows[0].issues.length, 0); // Pack-level holds are independent of per-door holds.
});

test('each field rejects unsupported values and contradictions retain both sources', () => {
  const bad = 'D01: Fire FD30S; fire FD90; acoustic high; width -9 mm; note see sheet; evidence passed.';
  const { rows } = parsePack([header, line].join('\n'), bad + '\nD01: Fire FD90; acoustic 32 dB.');
  const [row] = rows;
  for (const [code, field] of [['SPEC_REPEAT', 'fire'], ['SPEC_CONFLICT', 'fire'], ['SOURCE_CONFLICT', 'fire'],
    ['SPEC_UNSUPPORTED', 'acoustic'], ['SPEC_UNSUPPORTED', 'width'], ['SPEC_UNSUPPORTED', 'specification'],
    ['SPEC_UNSUPPORTED', 'evidence']]) {
    assert.ok(row.issues.some(issue => issue.code === code && issue.field === field));
  }
  assert.equal(row.specs[0].text, bad);
  assert.equal(row.specs[1].fields.fire, 'FD90');
});

test('missing inputs, impossible quantities, unsupported fire codes and missing critical evidence hold rows', () => {
  assert.ok(parsePack('', '').errors.length);
  assert.ok(parsePack(header, '').errors.length);
  assert.ok(parsePack(null, '').errors.length);
  const bad = [header, 'D01,Room A,-1,0,2040,FD75,TBC,Paint,TBC'].join('\n');
  const { rows } = parsePack(bad, '');
  for (const field of ['quantity', 'width', 'fire', 'acoustic', 'evidence', 'id']) {
    assert.ok(rows[0].issues.some(issue => issue.field === field));
  }
  const { rows: noPerformance } = parsePack(csv, 'D01: finish Oak veneer.');
  assert.deepEqual(noPerformance[0].issues.map(({ field }) => field), ['fire', 'acoustic']);
});

test('count reconciliation accepts explicit units and ordinary case and whitespace variations', () => {
  const controlled = 'd01: Fire = fd30s; acoustic: 32dB; width 926mm; HEIGHT 2040 MM; quantity 1; finish OAK   veneer; location Meeting room.';
  const { rows } = parsePack([header, line].join('\n'), controlled);
  assert.equal(rows[0].issues.length, 0);
  assert.equal(rows[0].specs[0].fields.width, 926);
});

test('line arithmetic includes quantity, rounds in pennies and computes markup on cost', () => {
  assert.deepEqual(estimate({ quantity: 2 }, rates),
    { materials: 310, labour: 87.5, cost: 397.5, markup: 39.75, total: 437.25 });
  const edge = { leaf: '0.01', frame: 0, hardware: 0, hours: '0.50', hourly: '0.01', markup: 25 };
  assert.deepEqual(estimate({ quantity: 1 }, edge),
    { materials: 0.01, labour: 0.01, cost: 0.02, markup: 0.01, total: 0.03 });
});

test('incomplete rates, negatives, fractional pennies and overflow have no price', () => {
  for (const value of [null, undefined, '', '  ', -1, Infinity, NaN, '0.001', '1e-2', '£12']) {
    assert.equal(estimate({ quantity: 1 }, { ...rates, leaf: value }), null);
  }
  for (const quantity of [null, 0, -1, 1.1, '1', 2 ** 53]) {
    assert.equal(estimate({ quantity }, rates), null);
  }
  assert.equal(estimate({ quantity: Number.MAX_SAFE_INTEGER }, rates), null);
  assert.equal(estimate({ quantity: 1 }, {}), null);
  assert.equal(estimate(null, rates), null);
  assert.equal(estimate({ quantity: 2 }, { ...rates, leaf: 0, frame: 0, hardware: 0, hourly: 0 }).total, 0);
});

const english = { naturalEnglish: true };

test('English fixture retains the original row outcomes and field-level evidence', () => {
  const pack = parsePack(csv, sample('enquiry.txt'), english);
  assert.deepEqual(pack.errors, []);
  assert.deepEqual(pack.unmatched, []);
  assert.deepEqual(pack.rows.map(r => [r.id, r.issues.length]), [['D01', 0], ['D02', 1], ['D03', 3], ['D04', 0]]);
  const [rating, dimensions] = pack.rows[1].specs;
  assert.equal(rating.parser, 'english-sentence');
  assert.equal(rating.text, 'Door D02 is specified as FD60S with an acoustic rating of 35 dB.');
  assert.deepEqual(rating.provenance.fire, { line: 3, text: 'FD60S' });
  assert.deepEqual(rating.provenance.acoustic, { line: 3, text: 'an acoustic rating of 35 dB' });
  assert.deepEqual(dimensions.fields, { width: 926, height: 2040 });
  assert.deepEqual(dimensions.provenance.width, { line: 4, text: '926 by 2040 mm' });
  assert.equal(pack.rows[1].issues[0].code, 'SOURCE_CONFLICT');
});

test('the sentence parser is opt-in and can be mixed with controlled field lists', () => {
  const sentence = '  Door d01 requires a fire rating of FD30S and an acoustic rating of 32 db. ';
  assert.equal(parsePack(csv, sentence).unmatched.length, 1);
  const pack = parsePack(csv, sentence + '\nD01: finish Oak veneer.', english);
  const row = pack.rows[0];
  assert.deepEqual(row.issues, []);
  assert.equal(row.specs[0].text, sentence);
  assert.equal(row.specs[0].fields.acoustic, 32);
  assert.equal(row.specs[1].parser, 'field-list');
  assert.deepEqual(row.specs[1].provenance.finish, { line: 2, text: 'finish Oak veneer' });
});

test('English rules keep explicit smoke designations distinct and reject ambiguous minute conversions', () => {
  const pack = parsePack(csv, 'Door D01 requires FD30 and an acoustic rating of 32 dB.', english);
  assert.equal(pack.rows[0].specs[0].fields.fire, 'FD30');
  assert.ok(pack.rows[0].issues.some(issue => issue.code === 'SOURCE_CONFLICT' && issue.field === 'fire'));
  const minutes = parsePack(csv, 'Door D01 requires 30 minutes of fire resistance and smoke control.', english);
  assert.equal(minutes.unmatched.length, 1);
  assert.deepEqual(minutes.rows[0].specs[0].fields, {});
});

test('unsupported sentences never salvage a plausible fragment or silently discard scope', () => {
  const fragments = [
    'does not require FD30S.',
    'requires FD30S unless the architect confirms otherwise.',
    'requires FD30S; confirm with client.',
    'requires FD30S or FD60S.',
    'requires FD60S and FD30S.',
    'requires FD30S and an acoustic rating of 32 to 35 dB.',
    'requires FD30S and an acoustic rating of 35 dBA.',
    'requires FD30S and an acoustic rating of 35.',
    'requires FD30S with no smoke seal.',
    'requires FD45S and an acoustic rating of 32 dB.',
    'requires FD30S and an acoustic rating of 0 dB.',
    'or D02 requires FD30S.',
    'requires FD30S. Door D02 requires FD60S.',
    'has nominal dimensions of 926 x 2040 in.',
    'has nominal dimensions of 926 x 2040 mm ±10 mm.',
    'has nominal dimensions of 926 x 0 mm.'
  ];
  for (const fragment of fragments) {
    const text = 'Door D01 ' + fragment;
    const result = parsePack(csv, spec.trim() + '\n' + text, english);
    const row = result.rows[0];
    assert.ok(row.issues.some(issue => issue.code === 'SPEC_UNSUPPORTED'), fragment);
    assert.equal(result.unmatched.at(-1)?.text, text, fragment);
    assert.deepEqual(row.specs.at(-1).fields, {}, fragment);
    assert.deepEqual(row.specs.at(-1).provenance, {}, fragment);
  }
});

test('unknown doors and unanchored English prose remain unresolved at pack level', () => {
  const out = parsePack(csv, 'Door D99 requires FD60S.\nPlease set D01 to FD30S.', english);
  assert.deepEqual(out.unmatched.map(item => [item.id, item.line]), [['D99', 1], ['', 2]]);
  assert.ok(out.rows.every(row => row.specs.length === 0));
});
