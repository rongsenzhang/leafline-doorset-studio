import qrcode from "./handover-vendor/qrcode.mjs";
export const tracePattern=/^DEMO-[0-9A-F]{16}-[0-9]{3,4}$/;
export function locator(id) {
  if(!tracePattern.test(id))throw Error("Invalid demonstration trace ID.");
  return "https://rongsenzhang.github.io/leafline-doorset-studio/handover.html#trace-"+id;
}
export function labelSVG(id) {
  const address=locator(id),code=qrcode(0,"M");code.addData(address,"Byte");code.make();
  const size=code.getModuleCount(),quiet=4,step=6,wide=420;
  const left=Math.floor((wide-(size+quiet*2)*step)/2)+quiet*step, top=20+quiet*step;
  let path="";
  for(let row=0;row<size;row++)for(let col=0;col<size;col++)if(code.isDark(row,col))
    path+="M"+(left+col*step)+" "+(top+row*step)+"h"+step+"v"+step+"h-"+step+"z";
  const caption=top+(size+quiet)*step+14, h=caption+63;
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+wide+'" height="'+h+'" viewBox="0 0 '+wide+' '+h+'">'+
    '<title>Leafline demonstration trace label '+id+'</title><rect width="100%" height="100%" fill="#fff"/>'+
    '<path d="'+path+'" fill="#111" shape-rendering="crispEdges"/><g fill="#111" text-anchor="middle" font-family="Arial, sans-serif">'+
    '<text x="210" y="'+caption+'" font-size="18" font-weight="bold">'+id+'</text>'+
    '<text x="210" y="'+(caption+23)+'" font-size="13">Leafline · demonstration trace locator</text>'+
    '<text x="210" y="'+(caption+43)+'" font-size="11">Review evidence · installation sign-off pending</text></g></svg>';
}
