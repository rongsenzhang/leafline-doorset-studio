import { sourceDigest, sources } from './sources.mjs';
import { validSnippet, requestExtraction } from './extract.mjs';

import { model, matchesRequestedModel } from './model.mjs';
export { model };
export const revision = 'west-wing.r2.' + model + '.' + sourceDigest;
const publishedOrigin = 'https://rongsenzhang.github.io';
const attemptsLimit = 2;
const leaseMs = 90000;
const reservationName = 'leafline-shared-review-ledger';
const extractionRevision = 'extract-v1.1';
const extractionDailyLimit = 30;
const customEnquiryAllowance = { daily: extractionDailyLimit, reset: '00:00 UTC', lifetime: null };
const supportedDoors = Object.keys(sources);
const intents = ['clarify', 'handover'];

function reply(status, body, extra = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status, headers: {'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra}
  });
}
function fail(status, error, extra) { return reply(status, {error}, extra); }
function hasKey(env) { return typeof env.OPENAI_API_KEY === 'string' && !!env.OPENAI_API_KEY.trim(); }

// The single SQLite-backed Durable Object serialises these synchronous SQL reservations.
// Network inference happens outside the reservation. The lease token fences late responses.
export class ReviewLedger {
  constructor(ctx, env) {
    this.env = env;
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS reviews (
      revision TEXT NOT NULL, door TEXT NOT NULL, intent TEXT NOT NULL,
      attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 2),
      lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0, result TEXT,
      PRIMARY KEY(revision,door,intent))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS provider_pause (
      singleton INTEGER PRIMARY KEY CHECK (singleton=1), code TEXT NOT NULL, until_ms INTEGER NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS extract_attempts (
      version TEXT NOT NULL, ticket TEXT PRIMARY KEY, utc_day TEXT NOT NULL, lease_until INTEGER NOT NULL)`);
  }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/health') {
      const pause=activePause(this.sql);
      return reply(200, {configured:hasKey(this.env),model,revision,customEnquiryAllowance,...(pause ? {providerStatus:pause.code}: {})});
    }
    if (!['/review','/extract'].includes(path) || request.method !== 'POST') return fail(404,'not_found');
    const input = await request.json();
    if (!validFor(path,input)) return fail(400,'invalid_request');
    if (!hasKey(this.env)) return fail(503,'unconfigured');
    const transport=this.transport ?? globalThis.fetch;
    return path === '/review' ? handleReview(this.storage, this.env, input, transport) :
      handleExtraction(this.storage, this.env, input.text, transport);
  }
}
function validInput(input) {
  return input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).length === 2 && supportedDoors.includes(input.door) && intents.includes(input.intent);
}
function validFor(path,input) {
  if (path === '/review') return validInput(input);
  return input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).length === 1 && typeof input.text === 'string' && validSnippet(input.text);
}
function allowedOrigin(origin) {
  if (origin === publishedOrigin) return true;
  try {
    const url = new URL(origin);
    return origin === url.origin && ['http:','https:'].includes(url.protocol) &&
      ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  } catch { return false; }
}
async function limitedInput(request, path) {
  const byteLimit = path === '/review' ? 256 : 4096;
  if (!request.body || Number(request.headers.get('Content-Length')) > byteLimit) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      if ((bytes += value.byteLength) > byteLimit) { await reader.cancel(); return null; }
      text += decoder.decode(value,{stream:true});
    }
    text += decoder.decode();
    // Each endpoint accepts a fixed number of string-valued properties. Count JSON
    // string tokens followed by a colon to detect duplicate keys without interpreting
    // quotes or colons that are part of the user's actual prose.
    const tokens = [...text.matchAll(/"(?:\\[\s\S]|[^"\\])*"/g)];
    const keys = tokens.filter(m => /^\s*:/.test(text.slice(m.index + m[0].length)));
    if (keys.length !== (path === '/review' ? 2 : 1)) return null;
    return JSON.parse(text);
  } catch { return null; } finally { reader.releaseLock(); }
}
function cors(response, origin) {
  const result = new Response(response.body, response);
  result.headers.set('Vary','Origin');
  if (origin) {
    result.headers.set('Access-Control-Allow-Origin',origin);
    result.headers.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');
    result.headers.set('Access-Control-Allow-Headers','Content-Type');
    result.headers.set('Access-Control-Expose-Headers','Retry-After');
  }
  return result;
}
export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const path = new URL(request.url).pathname;
    if (origin && !allowedOrigin(origin)) return fail(403,'origin_denied');
    const finish = res => cors(res, origin);
    if (!['/health','/review','/extract'].includes(path)) return finish(fail(404,'not_found'));
    if (request.method === 'OPTIONS') {
      return finish(origin ? reply(204,null) : fail(403,'origin_denied'));
    }
    const health = path === '/health';
    if (request.method !== (health ? 'GET' : 'POST')) return finish(fail(405,'method_not_allowed'));
    if (!health && !origin) return finish(fail(403,'origin_denied'));
    let input;
    if (!health) {
      if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        return finish(fail(400,'invalid_request'));
      input = await limitedInput(request,path);
      if (!validFor(path,input)) return finish(fail(400,'invalid_request'));
    }
    try {
      const stub = env.REVIEWS.get(env.REVIEWS.idFromName(reservationName));
      return finish(await stub.fetch('https://internal' + path, {
        method:request.method, ...(input ? {body:JSON.stringify(input)} : {})
      }));
    } catch {
      return finish(health ? reply(200,{configured:false,model,revision,customEnquiryAllowance}) : fail(503,'storage_unavailable'));
    }
  }
};

function evidence(d) {
  const [schedule,spec] = sources[d];
  const [,room,qty,width,height,fire,acoustic,finish] = schedule.text.split(',');
  const specFire = spec.text.match(/Fire (FD\d+S?)/)[1];
  const common = {
    geometry:{text:`Both sources give nominal dimensions of ${width} × ${height} mm.`,refs:['S1','S2']},
    finish:{text:`Both sources record the finish as ${finish.toLowerCase()}.`,refs:['S1','S2']},
    opening:{text:`The schedule assigns ${qty} opening to ${room}.`,refs:['S1']}
  };
  if (d === 'D02') return {
    primary:{text:`The schedule requests ${fire}, while the specification requests ${specFire}.`,refs:['S1','S2']},
    topic:'Ask which document governs the conflicting fire rating.',
    example:'Which source should govern the fire rating for this opening?', common
  };
  if (d === 'D03') return {
    primary:{text:'The schedule and specification leave the acoustic requirement and evidence reference unstated.',refs:['S1','S2']},
    topic:'Ask for both the missing acoustic requirement and the supporting evidence reference.',
    example:'Could you provide the acoustic requirement and the supporting evidence reference for this opening?',common
  };
  return {
    primary:{text:`Both source lines record a ${fire} requirement and an acoustic target of ${acoustic} dB.`,refs:['S1','S2']},
    topic:'Ask which supporting evidence the technical reviewer should examine for this assembly.',
    example:'Which evidence should the reviewer check for this assembly?',common
  };
}
function promptFor(door,intent) {
  const context = evidence(door);
  const schema = {
    type:'object',additionalProperties:false,required:['citationIds','support','question'],
    properties:{
      citationIds:{type:'array',minItems:2,maxItems:2,items:{type:'string',enum:['S1','S2']}},
      support:{type:'string',enum:['none', ...Object.keys(context.common)]},
      question:{type:'string',pattern:'^(Who|What|Which|Where|How|Can|Could|Would|Will)( (' + [...questionVocabulary].join('|') + '))+\\?$'}
    }
  };
  return {
    model,store:false,reasoning:{effort:'low'},max_output_tokens:1024,
    instructions:'Draft a short review question for an independent demonstration using only the two supplied source lines. Choose none or one relevant supporting observation and cite both originals exactly once. Write one original concise open question asking for information. Use ordinary professional English. Avoid introducing any facts, approval, prices, units, codes, digits, recommendations, people, company names or real-world events. Use only the review vocabulary supplied. The example illustrates the safe scope. Return only the requested schema.',
    input:JSON.stringify({
      intent, audience:intent==='clarify'?'A customer receiving a clarification request':'The next colleague in a handover',
      sources:sources[door],scheduleColumns:'id,location,quantity,width,height,fire,acoustic,finish,evidence',
      finding:context.primary.text,focus:context.topic,supportingObservations:context.common,
      exampleQuestion:context.example,reviewVocabulary:[...questionVocabulary].join(' ')
    }),
    text:{format:{type:'json_schema',name:'leafline_review',strict:true,schema}}
  };
}
// Free phrasing is allowed only for requests for information. Every factual sentence is
// rendered from source-checked values. This deliberately limits the language of the question.
const questionVocabulary = new Set((
  'a an the this that these those which what where who how can could would will should ' +
  'is are do does we you our your us they their for from by of on in to with and or before ' +
  'please tell say confirm clarify provide specify identify share supply advise check review examine record use ' +
  'required requiring requirement requirements requested intended needs need applicable applies apply ' +
  'governs govern governing takes precedence governs controlling authoritative supersedes refer references referenced ' +
  'source sources document documents documentation drawing schedule specification specifications revision version ' +
  'fire rating ratings conflict conflicting discrepancy difference stated listed opening door doorset assembly ' +
  'acoustic acoustics target performance evidence supporting reference report reports corresponding associated ' +
  'missing outstanding relevant technical reviewer colleague estimator estimating team customer project pack it our its me his her initial related current updated supplied include confirm required between against details detail recorded statement wording documented guidance relevant qualified ' +
  'follow follows back up clarify clarification check checked compare resolve resolves resolves resolved ' +
  'seek obtain find send point both should currently available basis defines define controls control ' +
  'original confirm supply applicable for consult most next handover case floor information priority'
).split(/\s+/));

function checkedQuestion(door,q) {
  if (typeof q !== 'string' || q.length < 18 || q.length > 220 ||
      !/^(Who|What|Which|Where|How|Can|Could|Would|Will) [A-Za-z ,'-]+\?$/i.test(q)) return false;
  const words=q.toLowerCase().match(/[a-z]+/g);
  if (!words.every(w => questionVocabulary.has(w))) return false;
  if (door === 'D02') return /\bfire\b/i.test(q) && /\bratings?\b/i.test(q) &&
    /\b(source|document|specification|schedule|revision|version|govern|governs|governing|requirement|requirements|precedence|rating)\b/i.test(q);
  if (door === 'D03') return /\bacoustic[s]?\b/i.test(q) && /\b(evidence|reference|report|documentation)\b/i.test(q);
  return /\b(evidence|reports?|reference|documentation)\b/i.test(q);
}
export function verify(door,intent,raw) {
  if (!validInput({door,intent}) || !raw || Object.keys(raw).length !== 3 ||
      !Array.isArray(raw.citationIds) || raw.citationIds.length !== 2 ||
      !['S1','S2'].every(id=>raw.citationIds.includes(id)) || !checkedQuestion(door,raw.question)) return null;
  const facts = evidence(door);
  if (typeof raw.support !== 'string' || (raw.support !== 'none' && !Object.hasOwn(facts.common,raw.support))) return null;
  const statements = [facts.primary];
  if (raw.support !== 'none') statements.push(facts.common[raw.support]);
  return {door,intent,model,revision,citations:sources[door],statements,
    summary:statements.map(s => s.text).join(' '), nextStep:raw.question};
}
async function infer(env,input,transport) {
  const response = await transport('https://api.openai.com/v1/responses',{
    method:'POST',headers:{Authorization:'Bearer '+env.OPENAI_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify(promptFor(input.door,input.intent)),signal:AbortSignal.timeout(40000)
  });
  if (!response.ok) return providerError(response);
  const payload=await response.json();
  const content=payload.output?.filter(part=>part.type==='message' && part.role==='assistant')
    .flatMap(part=>part.content ?? []);
  if (!matchesRequestedModel(payload.model,model) || payload.status!=='completed' || content?.length!==1 || content[0].type!=='output_text')
    return {error:'unverified_output'};
  let value;
  try { value=JSON.parse(content[0].text); } catch { return {error:'unverified_output'}; }
  return verify(input.door,input.intent,value) ? {value} : {error:'unverified_output'};
}
async function providerError(response) {
  // Only these coarse codes are returned. Never copy provider messages, headers or IDs.
  const status=response.status;
  let code;
  try { code=(await response.json()).error?.code; } catch { /* Non-JSON provider errors are handled by status. */ }
  if (status === 401) return {error:'invalid_credential',cooldown:60};
  if (status === 404 || code === 'model_not_found') return {error:'model_unavailable',cooldown:120};
  if (status === 403) return {error:'provider_access_denied',cooldown:120};
  if (status === 429) return ['insufficient_quota','billing_hard_limit_reached','billing_not_active'].includes(code)
    ? {error:'provider_quota',cooldown:180} : {error:'provider_rate_limited',cooldown:60};
  if (status === 400 || status === 422) return {error:'upstream_request_rejected',cooldown:120};
  return {error:'upstream_unavailable'};
}
function activePause(sql) {
  return sql.exec('SELECT code,until_ms FROM provider_pause WHERE singleton=1 AND until_ms>?',Date.now()).toArray()[0];
}
function retryHeaders(until) {
  return {'Retry-After':String(Math.max(1,Math.ceil((until-Date.now())/1000)))};
}
function savePause(sql, error, until) {
  sql.exec(`INSERT INTO provider_pause(singleton,code,until_ms) VALUES(1,?,?)
    ON CONFLICT(singleton) DO UPDATE SET code=excluded.code,until_ms=excluded.until_ms
    WHERE provider_pause.until_ms < excluded.until_ms`,error,until);
}
async function handleReview(storage,env,input,transport) {
  const {sql}=storage;
  const {door,intent}=input, key=[revision,door,intent];
  const state=sql.exec('SELECT attempts,lease_until,result FROM reviews WHERE revision=? AND door=? AND intent=?',...key).toArray()[0];
  if (state?.result) {
    const saved=verify(door,intent,JSON.parse(state.result));
    return saved ? reply(200,{mode:'cached',...saved}) : fail(502,'unverified_output');
  }
  const now=Date.now();
  const pause=activePause(sql);
  if (pause) return fail(503,pause.code,retryHeaders(pause.until_ms));
  if (state?.lease_until > now) return fail(409,'busy',retryHeaders(state.lease_until));
  if (state?.attempts >= attemptsLimit) return fail(429,'budget_exhausted');
  const token=crypto.randomUUID();
  // The state check and reservation above/below share one synchronous DO execution turn.
  sql.exec(`INSERT INTO reviews(revision,door,intent,attempts,lease,lease_until)
    VALUES (?,?,?,1,?,?) ON CONFLICT(revision,door,intent) DO UPDATE SET
    attempts=attempts+1, lease=excluded.lease, lease_until=excluded.lease_until`,...key,token,now+leaseMs);
  let result;
  try { result=await infer(env,input,transport); }
  catch { result={error:'upstream_unavailable'}; }
  if (result.cooldown) {
    const until=Date.now() + result.cooldown * 1000;
    storage.transactionSync(() => {
      // Definite request rejection happened before model output. Preserve an earlier
      // counted attempt, and undo only this token's reservation.
      sql.exec('DELETE FROM reviews WHERE revision=? AND door=? AND intent=? AND lease=? AND attempts=1',...key,token);
      sql.exec(`UPDATE reviews SET lease=NULL,lease_until=0,attempts=attempts-1
        WHERE revision=? AND door=? AND intent=? AND lease=? AND attempts>1`,...key,token);
      savePause(sql,result.error,until);
    });
    return fail(503,result.error,retryHeaders(until));
  }
  const rows=sql.exec(`UPDATE reviews SET lease=NULL,lease_until=0,result=?
    WHERE revision=? AND door=? AND intent=? AND lease=? RETURNING attempts`,
    result.value ? JSON.stringify(result.value) : null,...key,token).toArray();
  if (!rows.length) return fail(409,'busy',{'Retry-After':'2'});
  if (result.error) return fail(502,result.error);
  return reply(200,{mode:'live',...verify(door,intent,result.value)});
}

async function handleExtraction(storage,env,text,transport) {
  const {sql}=storage;
  const pause=activePause(sql);
  if (pause) return fail(503,pause.code,retryHeaders(pause.until_ms));
  const now=Date.now(), day=new Date(now).toISOString().slice(0,10);
  // Preserve earlier releases' reservations for today and any live lease crossing midnight.
  sql.exec('DELETE FROM extract_attempts WHERE utc_day < ? AND lease_until <= ?',day,now);
  const count=sql.exec(`SELECT COUNT(CASE WHEN utc_day=? THEN 1 END) AS daily,
    MAX(lease_until) AS busy_until FROM extract_attempts`,day).toArray()[0];
  if (count.busy_until > now) return fail(409,'busy',retryHeaders(count.busy_until));
  if (count.daily >= extractionDailyLimit) return fail(429,'extract_daily_limit',
    retryHeaders(Date.parse(day+'T00:00:00.000Z')+86400000));
  const ticket=crypto.randomUUID();
  // The SQLite-backed DO executes the count and reservation in this synchronous turn.
  // Neither the snippet nor any derivative of its contents is stored in the ledger.
  sql.exec('INSERT INTO extract_attempts(version,ticket,utc_day,lease_until) VALUES(?,?,?,?)',
    extractionRevision,ticket,day,now+leaseMs);
  try {
    const {fields,discarded}=await requestExtraction(text,{
      transport,apiKey:env.OPENAI_API_KEY,model,classifyError:providerError
    });
    sql.exec('UPDATE extract_attempts SET lease_until=0 WHERE ticket=?',ticket);
    return reply(200,{mode:'live',model,revision:extractionRevision,fields,discarded});
  } catch (error) {
    if (error.cooldown && typeof error.code === 'string') {
      const until=Date.now()+error.cooldown*1000;
      storage.transactionSync(()=>{
        sql.exec('DELETE FROM extract_attempts WHERE ticket=?',ticket);
        savePause(sql,error.code,until);
      });
      return fail(503,error.code,retryHeaders(until));
    }
    sql.exec('UPDATE extract_attempts SET lease_until=0 WHERE ticket=?',ticket);
    return fail(502,error.code === 'unverified_output' ? error.code : 'upstream_unavailable');
  }
}
