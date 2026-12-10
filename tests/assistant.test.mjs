import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import worker, { ReviewLedger, verify, revision, model } from '../worker/index.mjs';
import { sources } from '../worker/sources.mjs';
import { sourceModule } from '../worker/build-sources.mjs';

const origin='https://rongsenzhang.github.io';
const questions={
  D01:'Which report should the reviewer check for this opening?',
  D02:'Could you confirm which fire rating governs this opening?',
  D03:'Which acoustic requirement and evidence reference should the reviewer record?',
  D04:'Which evidence should the technical reviewer consult for this assembly?'
};
function draft(door='D02') {
  return {citationIds:['S1','S2'],support:'geometry',question:questions[door]};
}
function generated(value) {
  return Response.json({status:'completed',output:[{type:'reasoning'},{
    type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(value)}]}]});
}
function fixture(transport=async()=>generated(draft()),present=true) {
  const db=new DatabaseSync(':memory:');
  const sql={exec(text,...args){
    const rows=db.prepare(text).all(...args);
    return {toArray:()=>rows};
  }};
  const env={OPENAI_API_KEY:present?'local-test-value':''};
  let object;
  const state={
    db,env,
    restart(){object=new ReviewLedger({storage:{sql,transactionSync(fn){
      db.exec('BEGIN');
      try {const result=fn();db.exec('COMMIT');return result;}
      catch(error) {db.exec('ROLLBACK');throw error;}
    }}},env);object.transport=transport;},
    review(input={door:'D02',intent:'clarify'},requestOrigin=origin) {
      return worker.fetch(new Request('https://worker.test/review',{method:'POST',
        headers:{'Content-Type':'application/json',...(requestOrigin?{Origin:requestOrigin}:{})},
        body:JSON.stringify(input)}),env);
    },
    extract(input={text:'Please confirm the finish for the meeting room.'},requestOrigin=origin) {
      return worker.fetch(new Request('https://worker.test/extract',{method:'POST',
        headers:{'Content-Type':'application/json',...(requestOrigin?{Origin:requestOrigin}:{})},
        body:JSON.stringify(input)}),env);
    },
    health(){return worker.fetch(new Request('https://worker.test/health'),env);}
  };
  state.restart();
  env.REVIEWS={idFromName:name=>name,get(name){
    assert.equal(name,'leafline-shared-review-ledger');
    return {fetch:(url,init)=>object.fetch(new Request(url,init))};
  }};
  return state;
}
test('AI references exactly match published samples and generated revision input',async()=>{
  assert.equal(await sourceModule(),await readFile(new URL('../worker/sources.mjs',import.meta.url),'utf8'));
  for (const [door,entries] of Object.entries(sources)) {
    for (const entry of entries) {
      const orig=await readFile(new URL('../site/sample/'+entry.file,import.meta.url),'utf8');
      assert.equal(orig.split(/\r?\n/)[entry.line-1],entry.text);
    }
    assert.deepEqual(verify(door,'handover',draft(door)).citations,entries);
  }
});
test('only original source data reaches Responses; validated response survives a new DO instance',async()=>{
  let calls=0;
  const app=fixture(async(url,init)=>{
    calls++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(init.method,'POST');
    const body=JSON.parse(init.body), input=JSON.parse(body.input);
    assert.equal(body.model,model);assert.equal(body.store,false);assert.equal(body.max_output_tokens,450);
    assert.equal(body.text.format.type,'json_schema');assert.equal(body.text.format.strict,true);
    assert.deepEqual(input.sources,sources.D02);assert.equal('tools' in body,false);
    return generated(draft());
  });
  const res=await app.review();assert.equal(res.status,200);assert.equal(res.headers.get('Access-Control-Allow-Origin'),origin);
  const live=await res.json();assert.equal(live.mode,'live');assert.deepEqual(live.citations,sources.D02);
  assert.match(live.summary,/FD30S.*FD60S/);assert.equal(live.nextStep,questions.D02);
  app.restart();
  const cached=await (await app.review()).json();assert.deepEqual(cached,{...live,mode:'cached'});assert.equal(calls,1);
  assert.deepEqual(await (await app.health()).json(),{configured:true,model,revision});app.db.close();
});
test('invalid origins, fields, content types and excessive bodies consume no attempts',async()=>{
  const app=fixture();const input={door:'D02',intent:'clarify'};
  for(const invalid of [{...input,question:'private text'}, {...input,door:'D05'}, {...input,intent:'approve'}, null,[],{text:'q'.repeat(400)}])
    assert.equal((await app.review(invalid)).status,400);
  for(const bad of [null,'https://rongsenzhang.github.io.example.org','https://other.github.io','http://localhost.test'])
    assert.equal((await app.review(input,bad)).status,403);
  const req=(method,headers,body)=>new Request('https://worker.test/review',{method,headers,body});
  assert.equal((await worker.fetch(req('POST',{Origin:origin,'Content-Type':'text/plain'},'{}'),app.env)).status,400);
  assert.equal((await worker.fetch(req('OPTIONS',{Origin:'http://localhost:4173'}),app.env)).status,204);
  assert.equal((await worker.fetch(req('GET',{Origin:origin}),app.env)).status,405);
  assert.equal(app.db.prepare('SELECT count(*) n FROM reviews').get().n,0);app.db.close();
});
test('missing key and unavailable storage are visible; a later configured key can use both attempts',async()=>{
  const app=fixture(async()=>new Response('',{status:503}),false);
  assert.equal((await (await app.health()).json()).configured,false);
  assert.equal((await (await app.review()).json()).error,'unconfigured');assert.equal(app.db.prepare('SELECT count(*) n FROM reviews').get().n,0);
  app.env.OPENAI_API_KEY='local-test-value';
  for(let i=0;i<2;i++)assert.equal((await (await app.review()).json()).error,'upstream_unavailable');
  assert.equal((await app.review()).status,429);
  delete app.env.REVIEWS;
  assert.equal((await (await app.health()).json()).configured,false);
  assert.equal((await (await app.review()).json()).error,'storage_unavailable');app.db.close();
});
test('one concurrent reservation per intent; old lease token cannot overwrite the new result',async()=>{
  let respond,entered;
  const started=new Promise(resolve=>{entered=resolve;});let calls=0;
  const app=fixture(async()=>{
    if(++calls===1){entered();return new Promise(resolve=>{respond=resolve;});}
    return generated({...draft(),support:'none'});
  });
  const first=app.review();await started;
  const busy=await app.review();assert.equal(busy.status,409);assert.ok(busy.headers.get('Retry-After'));
  assert.equal(calls,1);
  app.db.prepare('UPDATE reviews SET lease_until=0').run();
  const newer=await (await app.review()).json();assert.equal(newer.mode,'live');assert.equal(newer.statements.length,1);
  respond(generated(draft()));assert.equal((await first).status,409);
  assert.equal((await (await app.review()).json()).statements.length,1);assert.equal(calls,2);app.db.close();
});
test('definitive provider rejections refund this reservation and persist a shared cooldown without exposing service text',async()=>{
  for(const [status,code,expected] of [
    [401,'invalid_api_key','invalid_credential'],[404,'model_not_found','model_unavailable'],
    [403,'unknown','provider_access_denied'],[429,'insufficient_quota','provider_quota'],
    [429,'rate_limit_exceeded','provider_rate_limited'],[400,'invalid_request_error','upstream_request_rejected']
  ]){
    let calls=0;
    const app=fixture(async()=>{
      calls++;
      if(calls===1)return new Response('',{status:500});
      if(calls===2)return Response.json({error:{code,message:'Internal text to suppress'}},{status});
      return generated(draft());
    });
    assert.equal((await app.review()).status,502);
    const failed=await app.review();assert.equal(failed.status,503);
    assert.ok(failed.headers.get('Retry-After'));assert.deepEqual(await failed.json(),{error:expected});
    assert.equal(app.db.prepare('SELECT attempts FROM reviews').get().attempts,1);
    app.restart();assert.equal((await (await app.health()).json()).providerStatus,expected);
    assert.equal((await (await app.review({door:'D03',intent:'handover'})).json()).error,expected);assert.equal(calls,2);
    app.db.prepare('UPDATE provider_pause SET until_ms=0').run();
    assert.equal((await (await app.review()).json()).mode,'live');assert.equal(calls,3);app.db.close();
  }
});
test('unverified or refused output is never shown; per-revision ceiling covers all four doors and two tasks',async()=>{
  let calls=0;
  const app=fixture(async()=>{
    calls++;
    if(calls%2) return generated({...draft(),question:'Is FD90 approved?'});
    return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'refusal',refusal:'no'}]}]});
  });
  for (const door of Object.keys(sources)) for (const intent of ['clarify','handover']) {
    for(let attempt=0;attempt<2;attempt++){
      const denied=await app.review({door,intent});assert.equal(denied.status,502);
      assert.deepEqual(await denied.json(),{error:'unverified_output'});
    }
    assert.equal((await app.review({door,intent})).status,429);
  }
  assert.equal(calls,16);app.db.close();
});
test('numeric inventions, approvals, foreign citations, unsupported scope and extra claims fail validation',()=>{
  for(const value of [
    {...draft(),question:'Could you approve the fire rating for release?'},
    {...draft(),question:'Which fire rating allows 90 minutes?'},
    {...draft(),question:'Which fire rating should be used for the glazing?'},
    {...draft(),question:'Which fire rating governs? Use the larger one.'},
    {...draft(),citationIds:['S2','S2']},{...draft(),citationIds:['S1','S3']},
    {...draft(),support:'hardware'},{...draft(),note:'A new price'},{...draft(),support:['geometry']},
  ]) assert.equal(verify('D02','clarify',value),null);
});
test('extract requests share daily and lifetime counters across clients and restarts without storing snippets',async()=>{
  let calls=0;
  const input={text:'Please confirm the finish for meeting room Cedar.'};
  const app=fixture(async()=>{calls++;return generated({fields:[]});});
  for (let day=0;day<4;day++) {
    for(let i=0;i<6;i++){
      const response=await app.extract(input);
      assert.equal(response.status,200);
      const body=await response.json();
      assert.equal(body.mode,'live');assert.deepEqual(body.fields,[]);assert.equal(body.discarded,0);
    }
    app.restart();
    const limited=await app.extract(input);
    assert.equal(limited.status,429);
    assert.equal((await limited.json()).error,day===3?'extract_lifetime_limit':'extract_daily_limit');
    app.db.prepare("UPDATE extract_attempts SET utc_day='2000-01-01'").run();
  }
  const records=app.db.prepare('SELECT * FROM extract_attempts').all();
  assert.equal(records.length,24);assert.equal(calls,24);
  assert.deepEqual(Object.keys(records[0]).sort(),['lease_until','ticket','utc_day','version']);
  assert.ok(!JSON.stringify(records).includes('Cedar'));app.db.close();
});
test('custom processing rejects extra fields, duplicates, disallowed origins and oversized snippets before reserving',async()=>{
  let calls=0;
  const app=fixture(async()=>{calls++;return generated({fields:[]});});
  for (const input of [{text:'too short'}, {text:'x'.repeat(601)}, {text:'A'.repeat(30),door:'D01'}, {text:123}, {}])
    assert.equal((await app.extract(input)).status,400);
  assert.equal((await app.extract(undefined,null)).status,403);
  const dup='{"text":"First version documented.","text":"Second version documented."}';
  const res=await worker.fetch(new Request('https://worker.test/extract',{method:'POST',headers:{
    Origin:origin,'Content-Type':'application/json'},body:dup}),app.env);
  assert.equal(res.status,400);assert.equal(calls,0);
  assert.equal((await app.extract({text:'The drawing reads "note": customer to confirm its finish.'})).status,200);
  assert.equal(calls,1);app.db.close();
});
test('duplicate paid extraction is prevented while running; credential failure refunded and shared with reviews',async()=>{
  let started,finish;
  const running=new Promise(resolve=>{started=resolve;});
  const app=fixture(async()=>{
    started();return new Promise(resolve=>{finish=resolve;});
  });
  const first=app.extract();await running;
  assert.equal((await app.extract()).status,409);
  finish(Response.json({error:{code:'insufficient_quota',message:'hidden'}},{status:429}));
  const failed=await first;assert.equal(failed.status,503);
  assert.deepEqual(await failed.json(),{error:'provider_quota'});
  assert.equal(app.db.prepare('SELECT count(*) n FROM extract_attempts').get().n,0);
  assert.equal((await (await app.review()).json()).error,'provider_quota');app.db.close();
});
