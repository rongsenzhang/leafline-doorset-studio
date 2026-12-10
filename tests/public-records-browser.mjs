import {createRequire} from "node:module";
import {readFile,writeFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {unzipSync,strFromU8} from "../site/intake-vendor/fflate.mjs";

const require=createRequire(import.meta.url),engine=process.env.QA_BROWSER||"chromium";
const browser=await require(process.env.PLAYWRIGHT_PATH||"playwright")[engine].launch(process.env.QA_BROWSER_PATH?{executablePath:process.env.QA_BROWSER_PATH}:{});
const base=new URL(process.env.QA_BASE_URL||"http://127.0.0.1:8925/");
try{
 for(const width of [320,390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:870},isMobile:width<600,hasTouch:width<600,acceptDownloads:true});
  try{
   const page=await ctx.newPage(),errors=[];page.on("pageerror",e=>errors.push(e.message));
   await page.goto(new URL("field-evidence.html",base).href);
   await page.locator("#marks").getByText("104 · Existing reference only",{exact:false}).waitFor();
   await page.locator("#issue").selectOption("offices");assert.match(await page.locator("#marks").innerText(),/inset · plan 2 \/ schedule 2/);
   await page.locator("#task").selectOption("ST00970");assert.match(await page.locator("#task-result").innerText(),/48 door.*43 labelled on time · 5 labelled late/);
   assert.match(await page.locator("#size-result").innerText(),/986 × 2,093/);
   await page.locator("#opening-width").fill("1114");assert.match(await page.locator("#size-result").innerText(),/1,100/);
   await page.locator("#basis").selectOption("leaf");assert.match(await page.locator("#size-result").innerText(),/withheld/);
   await page.locator("#leaves").selectOption("pair");assert.match(await page.locator("#shipping").innerText(),/unassembled/);
   await page.getByText("How were the drawings checked?").click();
   assert.match(await page.locator("#ocr-result").innerText(),/12 of 12/);
   await page.locator("#a101-file").setInputFiles({name:"different.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4 other")});
   await page.locator("#file-status").getByText(/fingerprint differs/).waitFor();
   if(process.env.QA_PUBLIC_RECORDS && width!==390){
     for(const issue of ["permit","construction"]){
       await page.locator("#a101-file").setInputFiles({name:issue+".pdf",mimeType:"application/pdf",buffer:await readFile(process.env.QA_PUBLIC_RECORDS+"/"+issue)});
       await page.locator("#file-status").getByText(/Original verified\. Read plan 102, 103, 104 and schedule 102, 103/).waitFor({timeout:20000});
       assert.equal(await page.locator("#issue").inputValue(),issue);
     }
   }
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   await page.goto(new URL("handover.html#worked-D02-3",base).href);
   const onDownload=page.waitForEvent("download");await page.getByRole("button",{name:"Download BOM Excel"}).click();
   const file=await onDownload,chunks=[];for await(const chunk of await file.createReadStream())chunks.push(chunk);
   const b=Buffer.concat(chunks),entries=unzipSync(b);
   assert.match(strFromU8(entries["xl/workbook.xml"]),/Outstanding findings/);
   assert.match(strFromU8(entries["xl/worksheets/sheet1.xml"]),/Production released/);
   const check=await page.evaluate(({xml})=>{const x=new DOMParser().parseFromString(xml,"application/xml");
     return {records:x.querySelectorAll("row").length,example:x.querySelector('c[r="D5"]')?.textContent,authority:x.querySelector('c[r="O5"]')?.textContent,sku:x.querySelector('c[r="J5"]')?.textContent||null};},{xml:strFromU8(entries["xl/worksheets/sheet1.xml"])});
   assert.deepEqual(check,{records:7,example:"D02",authority:"0",sku:null});
   if(process.env.QA_XLSX_PATH && width===1440)await writeFile(process.env.QA_XLSX_PATH,b);
   assert.deepEqual(errors,[]);
   console.log("PASS",engine,width,"public project records, source input, guarded sizing and live BOM workbook");
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
