import assert from "node:assert/strict";
import {createRequire} from "node:module";
const browserType=process.env.QA_BROWSER||"chromium";
const base=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:8925/");
const browser=await createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright")[browserType].launch(process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{});
try{
 for(const width of [320,390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:850},isMobile:width<600,hasTouch:width<600});
  try{
   const page=await ctx.newPage(),errors=[];
   page.on("pageerror",e=>errors.push(e.message));
   await page.goto(base.href);
   await page.locator('a[href="audit.html"]').first().click();
   await page.locator("#shown").getByText("17 capabilities shown.").waitFor();
   assert.equal(await page.locator("#audit-version").inputValue(),"v28");
   for (const [version,usable,sample] of [["v28",5,9],["v24",6,8]]) {
    await page.locator("#audit-version").selectOption(version);
    for(const [status,num] of [["usable",usable],["sample",sample],["missing",3],["all",17]]){
     await page.locator("#audit-filter").selectOption(status);
     assert.equal(await page.locator("article.record:visible").count(),num);
   }
    assert.equal(await page.locator("#standards details").evaluate(e=>e.open),version==="v24");
   }
   await page.locator("#audit-version").selectOption("v28");
   await page.locator("#source-query").fill("CF850");
   assert.match(await page.locator("#source-hits").innerText(),/sashlock/i);
   await page.locator("#source-query").fill("unspecifiedxyz");assert.match(await page.locator("#source-hits").innerText(),/No indexed citation/);
   for(const link of ["public-bim.html","public-geometry.html","field-evidence.html","public-rates.html","public-spec.html"]){
     const href=await page.locator(".audit-paths a[href='"+link+"']").getAttribute("href");
     const result=await page.request.get(new URL(href,base).href);assert.equal(result.status(),200);
   }
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
   if(process.env.QA_AUDIT_SHOTS){
    await page.locator("#source-query").fill("");await page.evaluate(()=>window.scrollTo(0,0));
    await page.screenshot({path:process.env.QA_AUDIT_SHOTS+"-"+browserType+"-"+width+".png"});
   }
   console.log("PASS",browserType,width,"home to audit, source index, 17 evidence rows and all public studies");
  }finally{await ctx.close();}
 }
 const ctx=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
 try{const p=await ctx.newPage();await p.goto(new URL("audit.html",base).href);
 assert.equal(await p.locator("article.record:visible").count(),17);assert.equal(await p.locator("#priorities ol li").count(),8);
 assert.equal(await p.locator("#partner li").count(),6);console.log("PASS no-script matrix, priorities and partner evidence");}finally{await ctx.close();}
}finally{await browser.close();}
