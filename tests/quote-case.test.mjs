import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {loadQuoteCase} from "../site/quote-case.mjs";

const readText = path=>readFile(new URL("../site/"+path,import.meta.url),"utf8");
function sequence(model) {
  const states=[model.initial];
  while(states.at(-1).nextAction) states.push(model.advance(states.at(-1),states.at(-1).nextAction));
  return states;
}
function csvRecords(text) {
  const rows=[], token=/"((?:[^"]|"")*)"(,|\r\n)/gy;
  let current=[], pos=0;
  while(pos<text.length) {
    token.lastIndex=pos;
    const cell=token.exec(text);
    assert.ok(cell,"Unparseable exported CSV cell");
    current.push(cell[1].replace(/""/g,'"'));
    pos=token.lastIndex;
    if(cell[2]!==",") { rows.push(current);current=[]; }
  }
  return rows.slice(1).map(row=>{
    assert.equal(row.length,rows[0].length);
    return Object.fromEntries(row.map((value,index)=>[rows[0][index],value]));
  });
}

test("an answered RFI reconciles the client requirement; a separate estimator action prices D02",async()=>{
  const model=await loadQuoteCase({readText});
  const states=sequence(model);
  assert.deepEqual(states.map(s=>s.stage),["conflict","rfi-open","revision-applied","repriced"]);
  assert.deepEqual(states.map(s=>s.revision),["B","B","C","C"]);
  assert.deepEqual(states.map(s=>s.rfi.status),["draft","open","answered","answered"]);
  assert.deepEqual(states.map(s=>s.subtotalPence),[22000,22000,22000,56375]);
  assert.deepEqual(states.map(s=>s.deltaPence),[0,0,0,34375]);
  assert.deepEqual(states.map(s=>s.lines[1].included),[false,false,false,true]);
  assert.deepEqual(states.map(s=>s.lines[1].requestedFire),["FD30S","FD30S","FD60S","FD60S"]);
  assert.deepEqual(states.map(s=>s.lines[1].specifiedFire),Array(4).fill("FD60S"));
  for(const s of states) {
    assert.equal(s.lines[0].amountPence,22000);
    assert.equal(s.lines[0].rateId,"PB-D01-30");
    assert.equal(s.lines[0].pricedOn,"2026-12-07");
    assert.match(s.lines[1].technicalStatus,/pending technical review/);
    assert.deepEqual(s.approval,{customerQuote:false,production:false});
  }
  const final=states[3];
  assert.equal(final.previousSubtotalPence,22000);
  assert.equal(final.lines[1].amountPence,34375);
  assert.equal(final.lines[1].pricedOn,"2026-12-10");
  assert.equal(final.lines[1].priceBook.id,"LL-DEMO-2026-12");
  assert.equal(final.lines[1].rateId,"PB-D02-60");
  assert.deepEqual(final.lines[1].breakdownPence,{materials:25000,labour:6250,cost:31250,markup:3125,total:34375});
  assert.match(final.assumptions.join(" "),/D03 and D04 remain in the source pack outside this exercise/);
  assert.match(final.exclusions.join(" "),/VAT, freight, installation/);
});

test("snapshots replay exactly, stay immutable and admit only their documented next action",async()=>{
  const model=await loadQuoteCase({readText}), states=sequence(model), latest=states.at(-1);
  assert.throws(()=>model.advance(states[0],"reprice"));
  assert.throws(()=>model.advance(latest,null));
  assert.throws(()=>model.advance({...states[1]},"apply-rev-c"));
  assert.throws(()=>model.exportFile(states[0],"production"));
  assert.throws(()=>{latest.lines[1].rates.leaf="0";},TypeError);
  assert.throws(()=>{states[1].rfi.reply="private";},TypeError);
  assert.equal(model.advance(states[0],"raise-rfi"),states[1]);
  const second=await loadQuoteCase({readText});
  assert.deepEqual(sequence(second),states);
  assert.deepEqual(states.map(s=>s.history.length),[1,2,3,4]);
  assert.equal(states[0].rfi.reply,null);
  assert.ok(states[1].sources.every(src=>!src.id.startsWith("schedule-c-") && src.id!=="reply-001"));
  assert.match(states[2].rfi.reply,/use FD60S/);
});

test("all cited source lines, original revision figures and associated price rows remain inspectable",async()=>{
  const states=sequence(await loadQuoteCase({readText}));
  for(const state of states) {
    const byId=new Map(state.sources.map(src=>[src.id,src]));
    for(const src of state.sources) {
      assert.match(src.href,/^https:\/\/.+\/v2\.0\.0\/site\//);
      if(src.related) {
        assert.match(src.related.href,/^https:\/\/.+\/v2\.0\.0\/site\//);
        const local=new URL(src.related.localHref.replace(/^\.\//,""),new URL("../site/",import.meta.url));
        assert.ok((await readFile(local)).length>0);
      }
      if(src.kind==="drawing") {
        assert.deepEqual(src.positionPx,[645.5,185.5]);
        assert.ok((await readFile(new URL("../site/"+src.path,import.meta.url))).length>0);
        continue;
      }
      assert.equal(src.quote,(await readText(src.path)).split(/\r?\n/)[src.line-1]);
      assert.ok(src.href.endsWith("#L"+src.line));
    }
    for(const id of [...state.lines.flatMap(l=>l.sourceIds),...state.rfi.sourceIds]) assert.ok(byId.has(id),id);
  }
  const final=states.at(-1);
  assert.equal(final.sources.find(s=>s.id==="schedule-c-D02").related.locator,"Rev C!F7");
  assert.equal(final.sources.find(s=>s.id==="rate-D02").line,3);
  const b=final.sources.find(s=>s.id==="schedule-b-D02"), c=final.sources.find(s=>s.id==="schedule-c-D02");
  assert.equal(c.quote,b.quote.replace("FD30S","FD60S"));
});

test("exports include held lines and centres of responsibility, with no later events leaking into earlier exports",async()=>{
  const model=await loadQuoteCase({readText}), states=sequence(model);
  for(const s of states) {
    const budget=model.exportFile(s,"budget"), handover=model.exportFile(s,"handover"),rfi=model.exportFile(s,"rfi");
    const lines=csvRecords(budget.text), [record]=csvRecords(rfi.text);
    assert.ok(budget.filename.endsWith("-budget.csv") && handover.filename.endsWith("-handover.json"));
    assert.deepEqual(lines.map(l=>l.opening),["D01","D02"]);
    assert.equal(lines[0].amount_gbp,"220.00");
    assert.equal(lines[1].amount_gbp,s.step===3 ? "343.75" : "");
    assert.equal(lines[1].included,String(s.step===3));
    assert.equal(lines[1].authority,"Internal budget only");
    assert.equal(lines[1].materials_gbp,s.step===3 ? "250.00" : "");
    assert.equal(lines[1].labour_gbp,s.step===3 ? "62.50" : "");
    assert.equal(lines[1].direct_cost_gbp,s.step===3 ? "312.50" : "");
    assert.equal(lines[1].markup_gbp,s.step===3 ? "31.25" : "");
    assert.equal(lines[1].price_book,s.step===3 ? "LL-DEMO-2026-12" : "");
    assert.equal(lines[1].price_book_valid_to,s.step===3 ? "2026-12-31" : "");
    assert.equal(lines[1].hours_per_unit,s.step===3 ? "2.50" : "");
    assert.equal(lines[1].markup_percent_on_cost,s.step===3 ? "10.00" : "");
    assert.equal(record.status,s.rfi.status);
    assert.equal(record.owner,"Sales");
    assert.equal(record.customer_reply,s.rfi.reply ?? "");
    assert.ok(record.source_locators.includes("schedule.csv?plain=1#L3"));
    assert.match(record.related_source_files,/https:\/\/[^ ]+\/v2\.0\.0\/site\/sample\/v2\/west-wing-schedules\.xlsx \(Rev B!F7\)/);
    assert.match(record.related_source_files,/west-wing-w101\.pdf#page=1/);
    assert.match(lines[1].related_source_files,/west-wing-schedules\.xlsx/);
    const archive=JSON.parse(handover.text);
    assert.deepEqual(archive.current,s);
    assert.equal(archive.snapshots.length,s.step+1);
    assert.deepEqual(archive.previous,s.step ? states[s.step-1] : null);
    assert.equal(archive.current.approval.production,false);
    assert.ok(archive.snapshots.every(a=>a.step<=s.step));
  }
});

test("mismatched, expired or incomplete training rates and unrelated schedule changes cannot silently produce a draft",async()=>{
  for(const [target,mutate,expected] of [
    ["price-book.csv",s=>s.replaceAll("2026-12-31","2026-12-05"),/effective budget rate/],
    ["price-book.csv",s=>s.replace("D02,FD60S","D02,FD30S"),/effective budget rate/],
    ["price-book.csv",s=>s.replace("165.00","unknown"),/Incomplete training budget inputs/],
    ["schedule-rev-c.csv",s=>s.replace("Quiet room","Another room"),/single revised D02/],
    ["schedule-rev-c.csv",s=>s.replace("FD60S","FD30S"),/document the D02 fire revision/],
  ]) {
    await assert.rejects(()=>loadQuoteCase({readText:async path=>{
      const original=await readText(path);
      return path.endsWith(target) ? mutate(original) : original;
    }}),expected);
  }
});
