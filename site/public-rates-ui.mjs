import {selection,compareD02} from "./public-rates.mjs";
import {loadQuoteCase} from "./quote-case.mjs";
const $=id=>document.getElementById(id);
const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const money=n=>new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"}).format(n/100);
const names={closer:"Briton 2003V.SES",doorset:"Glazed FD30 prehung doorset",kit:"Portman single pocket kit"};
const notes={closer:"Both sellers list the same silver closer SKU. Change VAT basis to see which comparisons the evidence supports.",
  doorset:"Match the exact size and variant ID in the merchant’s feed. The frame and leaf dimensions differ.",
  kit:"Check a standard-height kit against two selected rows in the manufacturer’s April 2025 price list."};
let mode="closer",data,last,quote;
function run() {
  if(!data)return;
  $("case-name").textContent=names[mode];$("case-note").textContent=notes[mode];
  $("set-controls").hidden=mode!=="doorset";$("kit-controls").hidden=mode!=="kit";
  $("suitability").hidden=mode!=="doorset";$("d02-result").replaceChildren();
  for(const b of document.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed",String(b.dataset.mode===mode));
  const result=$("rate-result"),scope=$("rate-scope"),sources=$("rate-sources");
  result.replaceChildren();scope.replaceChildren();sources.replaceChildren();last=null;$("download").disabled=true;
  try {
    last=selection(data,{mode,quantity:$("qty").value,basis:$("vat").value,variant:$("variant").value,width:$("width").value,
      height:$("height").value,thickness:$("thickness").value});
    for(const l of last.lines) {
      const line=node("div");line.className="rate-line";
      line.append(node("span",l.channel+" · "+l.sku),node("strong",l.totalPence===null ? "Price unavailable" : money(l.totalPence)));
      if(l.unitPence!==null) line.append(node("small",l.quantity+" × "+money(l.unitPence)+" per "+l.unit+" · "+(last.basis==="inc"?"including VAT":"excluding VAT")));
      result.append(line);
    }
    if(last.differencePence!==null)result.append(node("p","Difference between the two channel totals is "+money(last.differencePence)+"."));
    for(const msg of last.missing) result.append(node("p",msg));
    if(mode==="closer") {
      const workedLink = node("a", "Read the separate D05 closer sizing case ↗");
      workedLink.href = "index.html#case-D05";
      scope.append(node("p","Each observation covers one sprayed-silver Briton 2003V.SES closer. Allegion’s leaflet gives a model-family maximum door width of "+
        data.manufacturer.maximumLeafWidthMm+" mm and maximum mass of "+data.manufacturer.maximumLeafMassKg+" kg. The selected doorset and installation still require technical review."),
        node("p","Door Hardware Online publishes both VAT bases. WME’s verified price is VAT-inclusive. Delivery and negotiated trade terms remain open."), workedLink);
    } else if(mode==="doorset") {
      const offer=data.offers.find(o=>o.id===last.selectedVariant),d=offer.dimensions;
      scope.append(node("p","Variant "+offer.variant+" · set "+d.setHeight+" × "+d.setWidth+" mm · leaf "+d.leafHeight+" × "+d.leafWidth+" × "+d.leafThickness+" mm."),
        node("p","The listing describes a primed glazed leaf prehung in a frame. Hardware and architrave choices require confirmation. The observed variant price precedes checkout extras and delivery. Project acoustic performance and the complete assembly evidence remain open."));
    } else {
      scope.append(node("p","The two checked PFD30 rows cover door widths 626–926 mm and 927–1,250 mm respectively, up to 2,100 mm high and 44 mm thick. They are kit-only list rates from April 2025."),
        node("p","Page 2 excludes VAT and charges carriage separately at cost. Confirm today's price, door leaf, installation and applicable assembly scope with the supplier."));
    }
    const list=node("ul");
    for(const s of last.evidence) {
      const li=node("li"),link=node("a",s.title+" ↗");
      link.href=s.url+(s.id==="allegion"?"#page=3":s.id==="portman"?"#page=5":"");
      li.append(link,node("small",s.publisher+" · "+s.locator));list.append(li);
    }
    sources.append(list);$("download").disabled=false;
  } catch(e) {result.append(node("p",e.message));}
}
for(const b of document.querySelectorAll("[data-mode]"))b.addEventListener("click",()=>{
  mode=b.dataset.mode;$("vat").value=mode==="kit"?"ex":"inc";run();
});
for(const id of ["qty","vat","variant","width","height","thickness"])$(id).addEventListener("input",run);
$("check-d02").addEventListener("click",async()=>{
  const selected=last;
  if(!selected || selected.mode!=="doorset")return;
  try {
    quote??=await loadQuoteCase();
    if(last!==selected)return;
    const check=compareD02(quote,data.offers.find(o=>o.id===selected.selectedVariant));
    last.workedCaseComparison=check;
    const info="Rev C D02 requests "+check.requiredWidthMm+" × "+check.requiredHeightMm+" mm, "+check.requiredFire+" and "+check.requiredAcousticDb+" dB. "+
      (check.nominalSizeMatches?"The nominal width and height match. ":"The nominal size differs. ")+
      "The merchant lists "+check.reportedFire+" and supplies no acoustic value in this observation. The substitution remains on hold. D02 keeps its existing budget basis. ";
    const link=node("a","Read the Rev C source row ↗");link.href=check.source;$("d02-result").replaceChildren(info,link);
  } catch{$("d02-result").textContent="The worked D02 evidence could not be loaded.";}
});
$("download").addEventListener("click",()=>{
  if(!last)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(last,null,2)+"\n"],{type:"application/json"}));
  const a=node("a");a.href=url;a.download="leafline-public-rate-"+mode+".json";document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
});
try{
  const res=await fetch(new URL("data/public-rates.json",import.meta.url));
  if(!res.ok)throw Error();data=await res.json();run();
}catch{$("rate-result").textContent="The published observations could not be loaded. Reload this page or download the source observations.";}
