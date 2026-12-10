/** Same-origin browser storage. The compare-and-write runs in one IndexedDB transaction across tabs. */
const name="leafline-team-handover-v2.3";
export function token(r) { return r.events.at(-1)?.hash??r.id; }
export function openStore() {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open(name,1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore("records",{keyPath:"id"});
      request.result.createObjectStore("settings");
    };
    request.onerror=()=>reject(Error("Browser storage is unavailable."));
    request.onblocked=()=>reject(Error("Close other handover tabs and try again."));
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>db.close();
      function get(store,key) {
        return new Promise((ok,fail)=>{
          const tx=db.transaction(store), req=tx.objectStore(store).get(key);
          req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);
        });
      }
      function write(r,expected) {
        return new Promise((ok,fail)=>{
          const tx=db.transaction(["records","settings"],"readwrite"), records=tx.objectStore("records");
          const req=records.get(r.id);
          let conflict=false;
          req.onsuccess=()=>{
            const prior=req.result;
            if((prior?.token??null)!==expected){conflict=true;tx.abort();return;}
            records.put({id:r.id,original:r.input,events:r.events,token:token(r)});
            tx.objectStore("settings").put(r.id,"active");
            tx.objectStore("settings").put({id:r.id,title:r.view.title,revision:r.view.revision},"entry:"+r.id);
          };
          tx.oncomplete=()=>ok();tx.onabort=()=>fail(Error(conflict ?
            "This review changed in another tab. Reload to read its latest decisions." :
            "Local storage could not save this review. Export a traceability pack to keep your work."));
          tx.onerror=()=>{};
        });
      }
      const list=()=>new Promise((ok,fail)=>{
        const req=db.transaction("settings").objectStore("settings").getAll();
        req.onsuccess=()=>ok(req.result.filter(row=>row && typeof row==="object" && row.id));
        req.onerror=()=>fail(req.error);
      });
      const remove=(r)=>new Promise((ok,fail)=>{
        const tx=db.transaction(["records","settings"],"readwrite"),records=tx.objectStore("records"),settings=tx.objectStore("settings");
        const current=records.get(r.id);
        current.onsuccess=()=>{
          if(current.result?.token!==token(r)){tx.abort();return;}
          records.delete(r.id);settings.delete("entry:"+r.id);
          const active=settings.get("active");active.onsuccess=()=>{if(active.result===r.id)settings.delete("active");};
        };
        tx.oncomplete=()=>ok();tx.onabort=()=>fail(Error("The stored record changed. Reopen it before removing the local copy."));
      });
      resolve({getRecord:id=>get("records",id),getActive:()=>get("settings","active"),list,write,remove});
    };
  });
}
