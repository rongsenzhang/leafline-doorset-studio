import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {selection,compareD02} from "../site/public-rates.mjs";
import {loadQuoteCase} from "../site/quote-case.mjs";

const site=new URL("../site/",import.meta.url);
const data=JSON.parse(await readFile(new URL("data/public-rates.json",site)));
const opts={mode:"closer",quantity:"1",basis:"inc"};
test("identical closer SKU and taxed unit basis reproduce the independent channel spread without inferring the missing net price",()=>{
  const check=selection(data,{...opts,quantity:"3"});
  assert.deepEqual(check.lines.map(l=>l.sku),["2003V.SES","2003V.SES"]);
  assert.deepEqual(check.lines.map(l=>l.totalPence),[18357,43839]);assert.equal(check.differencePence,25482);
  const net=selection(data,{...opts,basis:"ex"});
  assert.deepEqual(net.lines.map(l=>l.totalPence),[5099,null]);assert.equal(net.differencePence,null);
  assert.equal(net.installedPrice,null);assert.equal(net.companyAcquisitionCost,null);
});
test("retail variants retain separate primed glazed set and leaf dimensions and remain unapproved for Rev C D02",async()=>{
  const quote=await loadQuoteCase({readText:path=>readFile(new URL(path,site),"utf8")});
  for(const [id,vid,amount,sizeMatch] of [["set-686","57152069402999",53200,false],["set-926","57152069599607",54100,true]]) {
    const o=data.offers.find(o=>o.id===id),check=selection(data,{...opts,mode:"doorset",variant:id});
    assert.equal(o.variant,vid);assert.equal(check.lines[0].totalPence,amount);
    const d=compareD02(quote,o);assert.equal(d.nominalSizeMatches,sizeMatch);
    assert.equal(d.requiredFire,"FD60S");assert.equal(d.reportedFire,"FD30");assert.equal(d.requiredAcousticDb,35);
    assert.equal(d.appliedBudgetRate,null);assert.equal(d.approval,false);
  }
});
test("historic kit width boundaries must retain page 5 scope, page 2 VAT and carriage terms, and unpriced selections",()=>{
  const at=(width,more={})=>selection(data,{...opts,mode:"kit",basis:"ex",quantity:2,width,height:2100,thickness:44,...more});
  assert.equal(at(626).lines[0].totalPence,121600);
  assert.equal(at(926).lines[0].sku,"PFD30 SD");
  assert.equal(at(927).lines[0].sku,"PFD30 ID");assert.equal(at(1250).lines[0].totalPence,160800);
  for(const r of [at(1251),at(625),at(926,{height:2101}),at(927,{thickness:45})]){
    assert.deepEqual(r.lines,[]);assert.equal(r.missing.length,1);
    assert.equal(r.evidence[0].id,"portman");assert.equal(r.assemblyApproval,null);
  }
  assert.equal(at(926,{basis:"inc"}).lines[0].totalPence,null);
});
test("invalid quantities and terms cannot generate a numeric rate receipt",()=>{
  for(const q of ["",0,-1,1001,1.5,"0x2","1e2","1+1"])assert.throws(()=>selection(data,{...opts,quantity:q}));
  assert.throws(()=>selection(data,{...opts,mode:"doorset",variant:"unrecognised"}));
  assert.throws(()=>selection(data,{...opts,mode:"kit",width:"",height:2100,thickness:44}));
});
