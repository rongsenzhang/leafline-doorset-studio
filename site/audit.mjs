import {sourceSearch} from "./public-citations.mjs";
const filter=document.querySelector("#audit-filter");
const version=document.querySelector("#audit-version");
function refresh(){
  const current=version.value==="v28";
  let total=0;
  for(const layer of document.querySelectorAll("[data-layer]")){
    let count=0;
    for(const row of layer.querySelectorAll("[data-status]")){
      const status=current ? row.dataset.current : row.dataset.status;
      row.hidden=filter.value!=="all" && status!==filter.value;
      row.querySelector("[data-latest]").hidden=!current;
      row.querySelector("[data-history]").hidden=current;
      row.querySelector("details").open=!current;
      if(!row.hidden)count++;
    }
    layer.hidden=count===0;total+=count;
  }
  document.querySelector("#shown").textContent=total+" capabilities shown.";
}
version.addEventListener("change",refresh);
filter.addEventListener("change",refresh);refresh();
const input=document.querySelector("#source-query"),hits=document.querySelector("#source-hits");
input.addEventListener("input",()=>{
  hits.replaceChildren();
  for(const row of sourceSearch(input.value)){
    const li=document.createElement("li"),a=document.createElement("a");
    a.href=row.source.href;a.textContent=row.source.title;
    li.append(a," · "+row.source.locator+" · "+row.source.date);hits.append(li);
  }
  if(input.value.trim() && !hits.children.length){
    const li=document.createElement("li");li.textContent="No indexed citation matched. Review the register or request the controlled source.";hits.append(li);
  }
});
