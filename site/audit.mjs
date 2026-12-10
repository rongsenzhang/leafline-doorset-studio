import {sourceSearch} from "./public-citations.mjs";
const filter=document.querySelector("#audit-filter");
function refresh(){
  let total=0;
  for(const layer of document.querySelectorAll("[data-layer]")){
    let count=0;
    for(const row of layer.querySelectorAll("[data-status]")){
      row.hidden=filter.value!=="all" && row.dataset.status!==filter.value;
      if(!row.hidden)count++;
    }
    layer.hidden=count===0;total+=count;
  }
  document.querySelector("#shown").textContent=total+" capabilities shown.";
}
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
