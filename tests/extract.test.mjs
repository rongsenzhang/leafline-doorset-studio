import test from 'node:test';
import assert from 'node:assert/strict';
import {requestExtraction, validSnippet, ExtractionError} from '../worker/extract.mjs';

const sample = 'The earlier schedule listed FD30S for door D07. Please price D07 to FD60S; the acoustic target is still awaiting confirmation.';
const entry = (field, quote, context = 'requested') => ({field, quote, context});
const completed = data => ({
  model: 'test-model', status: 'completed',
  output: [{type: 'message', role: 'assistant', content: [{type: 'output_text', text: JSON.stringify(data)}]}],
});
const mock = (value, inspect = () => {}) => async (url, request) => {
  inspect(url, request);
  return Response.json(value);
};
const run = (text, fields) => requestExtraction(text, {
  apiKey: 'dummy', model: 'test-model', transport: mock(completed({fields})),
});
const codeIs = code => err => err instanceof ExtractionError && err.code === code && err.message === code;

test('snippet limits, plain text and exact UTF-16 length are checked before transport', async () => {
  assert.equal(validSnippet('x'.repeat(19)), false);
  assert.equal(validSnippet('x'.repeat(20)), true);
  assert.equal(validSnippet('x'.repeat(600)), true);
  assert.equal(validSnippet('🚪'.repeat(301)), false);
  assert.equal(validSnippet('A short line.\r\nA second line.'), true);
  for (const invalid of [null, {}, [], ' '+sample, sample+' ', sample+'\0', sample+'\rX', sample+'\u202e', sample+'\udead']) {
    assert.equal(validSnippet(invalid), false);
    let called = false;
    await assert.rejects(requestExtraction(invalid, {transport: () => { called = true; }}), codeIs('unverified_output'));
    assert.equal(called, false);
  }
});

test('published example keeps earlier fire and requested fire distinct and exposes incomplete acoustics', async () => {
  const snippets = [
    entry('fire', 'FD30S'), entry('fire', 'FD60S'),
    entry('opening', 'D07'), entry('opening', 'door D07', 'superseded'),
    entry('acoustic', 'the acoustic target is still awaiting confirmation', 'uncertain'),
    entry('dimensions', '926 × 2040 mm'),
  ];
  const result = await run(sample, snippets);
  assert.equal(result.discarded, 2);
  assert.deepEqual(result.fields.map(({field, quote, context}) => [field, quote, context]), [
    ['fire','FD30S','superseded'],
    ['opening','door D07','superseded'],
    ['fire','FD60S','requested'],
    ['acoustic','the acoustic target is still awaiting confirmation','uncertain'],
  ]);
  for (const item of result.fields) {
    assert.equal(sample.slice(item.start, item.end), item.quote);
    assert.equal(item.start, sample.indexOf(item.quote));
  }
});

test('source scan recovers the current FD60S missed by the model, preserving distinct provenance', async () => {
  const result = await run(sample, [
    entry('fire', 'FD30S', 'superseded'),
    entry('fire', 'D07 to FD60S'),
    entry('opening', 'door D07', 'superseded'),
    entry('acoustic', 'the acoustic target is still awaiting confirmation', 'uncertain'),
  ]);
  assert.equal(result.discarded, 1);
  assert.deepEqual(result.fields.map(row => [row.quote, row.context, row.method]), [
    ['FD30S', 'superseded', 'model-and-literal'],
    ['door D07', 'superseded', 'model-verified'],
    ['FD60S', 'requested', 'literal-scan'],
    ['the acoustic target is still awaiting confirmation', 'uncertain', 'model-verified'],
  ]);
  for (const row of result.fields) assert.equal(sample.slice(row.start, row.end), row.quote);
  const none = await run(sample, []);
  assert.equal(none.discarded, 0);
  assert.deepEqual(none.fields.map(row => [row.quote, row.context, row.method]), [
    ['FD30S', 'superseded', 'literal-scan'], ['FD60S', 'requested', 'literal-scan'],
  ]);
});

test('literal scan retains repeated and unfamiliar tokens as separate uncertain source positions', async () => {
  const input = '🚪 Price FD60S today. Supply fd 60s again. Consider FD45, FD30.5, FD-75 and XFD90S.';
  const result = await run(input, [entry('fire', 'FD30')]);
  assert.equal(result.discarded, 1);
  assert.deepEqual(result.fields.map(row => row.quote), ['FD60S', 'fd 60s', 'FD45', 'FD30.5', 'FD-75']);
  for (const row of result.fields) {
    assert.equal(row.method, 'literal-review');
    assert.equal(row.context, 'uncertain');
    assert.equal(input.slice(row.start, row.end), row.quote);
    assert.equal(row.start, input.indexOf(row.quote));
  }
});

test('model omissions cannot promote negated, conflicting or conditional fire codes to requested', async () => {
  for (const input of [
    'Do not price FD60S on the initial quote.',
    'Please price FD60S, subject to client approval.',
    'Please supply FD30S/FD60S for door D13.',
    'Please price either FD30S or FD60S for this opening.',
    'Please supply FD30S and FD60S for this opening.',
  ]) {
    const result = await run(input, []);
    assert.ok(result.fields.length >= 1);
    for (const row of result.fields) {
      assert.equal(row.context, 'uncertain', input);
      assert.equal(input.slice(row.start, row.end), row.quote);
    }
  }
  const uncertain = await run('Please quote FD30S for this opening.', [entry('fire', 'FD30S', 'uncertain')]);
  assert.equal(uncertain.fields[0].context, 'uncertain');
  assert.equal(uncertain.fields[0].method, 'model-and-literal');
});

test('uses structured Responses with no stored conversation, tools, or logged/persisted history', async () => {
  const text = '🚪 Please supply D17 to FD60S with oak veneer.';
  let observed = false;
  const result = await requestExtraction(text, {
    apiKey: 'dummy', model: 'test-model', transport: mock(completed({fields:[entry('fire','FD60S')]}), (url, req) => {
      observed = true;
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(req.method, 'POST');
      const body = JSON.parse(req.body);
      assert.equal(body.store,false);
      assert.equal(body.model,'test-model');
      assert.deepEqual(body.reasoning,{effort:'low'});
      assert.equal(body.max_output_tokens,2048);
      assert.equal(body.text.format.type,'json_schema');
      assert.equal(body.text.format.strict,true);
      for (const key of ['tools','conversation','previous_response_id']) assert.equal(Object.hasOwn(body,key),false);
      assert.deepEqual(JSON.parse(body.input),{enquiry:text});
    }),
  });
  assert.equal(observed,true);
  assert.equal(result.fields[0].start,text.indexOf('FD60S'));
  assert.equal(result.fields[0].end,text.indexOf('FD60S')+5);
  assert.equal(result.fields[0].context,'requested');
});

test('quoted quantities, millimetre dimensions, decibels, finish and opening retain their original span', async () => {
  const text = 'Please quote 2 doorsets for door DR-19. Supply 926 × 2040 mm leaves with oak veneer and Rw 35 dB.';
  const result = await run(text,[entry('opening','door DR-19'),entry('dimensions','926 × 2040 mm'),
    entry('acoustic','Rw 35 dB'),entry('finish','oak veneer'),entry('quantity','2 doorsets')]);
  assert.equal(result.fields.length,5);
  assert.equal(result.discarded,0);
  for (const record of result.fields) {
    assert.equal(text.slice(record.start,record.end),record.quote);
    assert.equal(record.context,'requested');
  }
});

test('partial values, repeats, unknown units, pasted unrelated claims and fabricated spans are discarded', async () => {
  const text = 'Please use FD60S with -35 dB and 926 × 2040 cm, FD60S, 2 doorsets and an untested filler.';
  const result = await run(text,[entry('fire','FD60S'),entry('fire','FD60'),entry('acoustic','35 dB'),
    entry('dimensions','926 × 2040 cm'),entry('quantity','2 doorsets'),entry('quantity','2 doorsets'),
    entry('finish','untested filler'),entry('opening','D08'),entry('price','2')]);
  assert.deepEqual(result.fields.map(f=>[f.quote,f.method]),[
    ['FD60S','literal-review'],['FD60S','literal-review'],['2 doorsets','model-verified'],
  ]);
  assert.equal(result.fields[0].context,'uncertain');
  assert.equal(result.fields[1].context,'uncertain');
  assert.ok(result.fields[0].end < result.fields[1].start);
  assert.equal(result.discarded,8);
});

test('conditional, negative, questioned, superseded and cross-clause values never release as active requirements', async () => {
  for (const text of [
    'Please do not supply FD60S in this case.',
    'Please supply FD60S, unless the architect changes the scope.',
    'Can we use FD60S for the meeting room?',
    'Use FD60S. This requirement was withdrawn.',
    'Please quote FD60S. Subject to the next inspection.',
    'The previously rejected FD60S was never requested.',
    'The earlier FD30S was replaced by FD60S for this opening.',
  ]) {
    const result = await run(text,[entry('fire','FD60S')]);
    assert.equal(result.fields[0].context,'uncertain',text);
  }
  const old = await run('Previously FD30S, now price FD60S for the door.',[entry('fire','FD30S'),entry('fire','FD60S')]);
  assert.deepEqual(old.fields.map(f=>f.context),['superseded','requested']);
  const ambiguous = await run('Please price FD30S and FD60S for the door.',[entry('fire','FD30S'),entry('fire','FD60S')]);
  assert.deepEqual(ambiguous.fields.map(f=>f.context),['uncertain','uncertain']);
});

test('unknown or incomplete provider outputs fail with generic errors, legitimate empty extraction succeeds', async () => {
  for (const payload of [null, {}, {status:'incomplete',output:[]}, completed({bogus:[]}), completed({fields:new Array(31).fill({})}),
    {status:'completed',output:[{role:'assistant',type:'message',content:[{type:'refusal',refusal:'source text'}]}]}]) {
    await assert.rejects(requestExtraction(sample,{model:'test',apiKey:'dummy',transport:mock(payload)}),codeIs('unverified_output'));
  }
  assert.deepEqual(await run('Please confirm the enquiry reference.',[]),{fields:[],discarded:0});
});

test('failed provider requests expose only a coarse error and the classified cooldown', async () => {
  const provider = async () => Response.json({private:'detail'}, {status:429});
  await assert.rejects(requestExtraction(sample,{transport:provider,classifyError:async r => {
    assert.equal(r.status,429);return {error:'provider_quota',cooldown:180};
  }}), err => codeIs('provider_quota')(err) && err.cooldown===180);
  await assert.rejects(requestExtraction(sample,{transport:async()=>{throw Error('source material');}}),codeIs('upstream_unavailable'));
  await assert.rejects(requestExtraction(sample,{transport:provider}),codeIs('upstream_unavailable'));
});
