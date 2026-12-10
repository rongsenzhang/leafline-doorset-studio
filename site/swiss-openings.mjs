const labels = ["DOOR", "ENTRANCE_DOOR"];
const keyNames = ["siteId", "buildingId", "planId", "floorId"];
const svgNs = "http://www.w3.org/2000/svg";
const format = value => value.toLocaleString("en-GB");
const metres = mm => (mm / 1000).toFixed(3);
export const shardName = floorId => (floorId % 256).toString(16).padStart(2, "0") + ".bin";

export function decodeFloor(buffer, floor) {
  const bytes = new Uint8Array(buffer), words = new DataView(buffer);
  let pos = 4, limit = bytes.length;
  function uint() {
    let value = 0;
    for (let factor = 1; factor <= 2 ** 49 && pos < limit; factor *= 128) {
      const byte = bytes[pos++];
      value += (byte & 127) * factor;
      if (byte < 128 && Number.isSafeInteger(value)) return value;
    }
    throw Error("Invalid geometry integer");
  }
  function signed() {
    const n = uint();
    return n % 2 ? -(n + 1) / 2 : n / 2;
  }
  if (String.fromCharCode(...bytes.slice(0, 4)) !== "LSO1") throw Error("Unknown geometry format");
  while (pos < limit) {
    const key = keyNames.map(() => uint());
    const count = uint(), length = words.getUint32(pos, true);
    pos += 4;
    const end = pos + length;
    if (end > limit) throw Error("Truncated floor record");
    if (!key.every((v, i) => v === floor[keyNames[i]])) { pos = end; continue; }
    if (count !== floor.doors + floor.entranceDoors) throw Error("Catalogue count mismatch");
    limit = end;
    const doors = [];
    let sourceRow = 0, entrances = 0;
    for (let i = 0; i < count; i++) {
      const tag = uint(), kind = tag % 2;
      if (tag < 2) throw Error("Invalid source line delta");
      sourceRow += Math.floor(tag / 2);
      entrances += kind;
      const rings = [], ringCount = uint();
      if (!ringCount || ringCount > end - pos) throw Error("Invalid polygon");
      for (let j = 0; j < ringCount; j++) {
        const ring = [], n = uint();
        if (n < 3 || 2 * n > end - pos) throw Error("Invalid ring");
        let x = 0, y = 0;
        for (let k = 0; k < n; k++) { x += signed(); y += signed(); ring.push([x,y]); }
        rings.push(ring);
      }
      doors.push({sourceRow, subtype:labels[kind], rings});
    }
    if (pos !== end || entrances !== floor.entranceDoors) throw Error("Unmatched geometry records");
    return doors;
  }
  throw Error("Unknown floor");
}

function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function svgElement(tag) { return document.createElementNS(svgNs, tag); }

function bounds(doors) {
  let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
  for (const door of doors) for (const ring of door.rings) for (const [x,y] of ring) {
    left = Math.min(left,x); right = Math.max(right,x);
    bottom = Math.min(bottom,y); top = Math.max(top,y);
  }
  return {left,bottom,right,top};
}
function viewBox({left,bottom,right,top}) {
  const w = right-left, h = top-bottom;
  const pad = Math.max(75, Math.max(w,h)*0.065);
  return [left-pad,-top-pad,w+2*pad,h+2*pad].join(" ");
}
function diagram(doors, floor) {
  const wrapper = node("div");
  const hint = node("p","Select a source row or tap an opening. Coordinates use the source floor’s local metre frame, rounded to 0.001 m.","opening-hint");
  const legend = node("div",undefined,"opening-legend");
  legend.append(node("span","Ordinary door","ordinary"),node("span","Entrance door","entrance"),
    node("span","Selected opening","selected"));
  const controls = node("div",undefined,"opening-controls");
  const label = node("label","Opening in geometries.csv");
  const picker = node("select");
  for (const [i,door] of doors.entries()) {
    const option = node("option","Line " + format(door.sourceRow) + " · " + door.subtype);
    option.value = String(i);
    picker.append(option);
  }
  label.append(picker);
  const zoomLabel = node("label",undefined,"opening-zoom");
  const zoom = node("input"); zoom.type = "checkbox";
  zoomLabel.append(zoom,"Zoom to selected opening");
  controls.append(label,zoomLabel);
  const map = svgElement("svg");
  map.setAttribute("class","opening-map");
  map.setAttribute("role","img");
  const title = svgElement("title");
  title.textContent = "Door opening polygons on floor " + floor.floorId;
  map.setAttribute("aria-label",title.textContent + ". The source row selector provides the same openings.");
  map.append(title);
  const paths = doors.map((door,index)=>{
    const p = svgElement("path");
    p.setAttribute("class",door.subtype === labels[1] ? "entrance" : "ordinary");
    p.setAttribute("fill-rule","evenodd");
    p.setAttribute("d",door.rings.map(ring=>ring.map(([x,y],i)=>(i ? "L" : "M")+x+" "+(-y)).join("")+"Z").join(""));
    p.dataset.index = String(index);
    const tooltip = svgElement("title");
    tooltip.textContent = door.subtype + " · line " + format(door.sourceRow);
    p.append(tooltip);
    map.append(p);
    return p;
  });
  const extent = bounds(doors);
  const summary = node("p",undefined,"opening-reading"); summary.setAttribute("aria-live","polite");
  const coords = node("details",undefined,"opening-coordinates");
  const coordTitle = node("summary","View polygon vertices");
  const rings = node("div");
  coords.append(coordTitle,rings);
  let previous = 0;
  function choose() {
    const i = Number(picker.value), door = doors[i], box = bounds([door]);
    paths[previous].classList.remove("selected");
    paths[i].classList.add("selected");
    // Keep the selected polygon above overlapping source geometry.
    map.append(paths[i]);
    previous = i;
    map.setAttribute("viewBox",viewBox(zoom.checked ? box : extent));
    summary.textContent = "geometries.csv line " + format(door.sourceRow) + " · " + door.subtype +
      ". Local X " + metres(box.left) + " to " + metres(box.right) + " m · Y " +
      metres(box.bottom) + " to " + metres(box.top) + " m.";
    rings.replaceChildren();
    for (const [j,ring] of door.rings.entries()) {
      const p = node("p",(j===0 ? "Exterior" : "Interior " + j) + " (x, y in metres)");
      const values = node("ol");
      for (const [x,y] of ring) values.append(node("li",metres(x)+", "+metres(y)));
      rings.append(p,values);
    }
  }
  picker.addEventListener("change",choose);
  zoom.addEventListener("change",choose);
  map.addEventListener("click",event=>{
    const path = event.target.closest?.("path[data-index]");
    if (path) { picker.value = path.dataset.index; choose(); }
  });
  choose();
  wrapper.append(hint,controls,map,legend,summary,coords);
  return {wrapper,picker};
}

export function mountSwissDoorViewer(container) {
  let controller, cachedName, cachedBytes;
  return floor => {
    controller?.abort();
    container.replaceChildren();
    container.hidden = !floor;
    if (!floor) return;
    const count = floor.doors + floor.entranceDoors;
    const heading = node("h3","Door geometry for floor " + floor.floorId);
    container.append(heading);
    if (!count) {
      container.append(node("p","The source records zero ordinary or entrance doors on this floor."));
      return;
    }
    const intro = node("p","View " + format(count) + (count===1 ? " opening polygon" : " opening polygons") +
      " on this floor. Each links to its original CSV line. Walls, windows and rooms are outside this drawing.");
    const open = node("button","View door geometry");
    open.type = "button";
    const status = node("p",undefined,"opening-status");
    status.setAttribute("role","status");
    const result = node("div");
    container.append(intro,open,status,result);
    open.addEventListener("click",async()=>{
      open.disabled = true;
      status.textContent = "Loading this floor’s door polygons…";
      const task = new AbortController();
      controller = task;
      try {
        const name = shardName(floor.floorId);
        let bytes = cachedName === name ? cachedBytes : null;
        if (!bytes) {
          const response = await fetch(new URL("./data/swiss-openings/" + name,import.meta.url),{signal:task.signal});
          if (!response.ok) throw Error("Geometry unavailable");
          bytes = await response.arrayBuffer();
        }
        if (task.signal.aborted) return;
        const doors = decodeFloor(bytes,floor);
        const {wrapper,picker} = diagram(doors,floor);
        cachedName = name; cachedBytes = bytes;
        result.replaceChildren(wrapper);
        open.hidden = true;
        status.textContent = format(doors.length) + (doors.length===1 ? " source row loaded." : " source rows loaded.");
        picker.focus({preventScroll:true});
      } catch {
        if (task.signal.aborted) return;
        open.disabled = false;
        open.textContent = "Retry door geometry";
        status.textContent = "This floor’s geometry could not be loaded or verified against the catalogue.";
      }
    });
  };
}
