import {mountSwissDoorViewer} from "./swiss-openings.mjs";

const element = id => document.getElementById(id);
const format = value => value.toLocaleString("en-GB");
const pageSize = 10;
const keyNames = ["siteId", "buildingId", "planId", "floorId"];

function node(tag, value) {
  const result = document.createElement(tag);
  result.textContent = value;
  return result;
}

function floorLink(record) {
  const url = new URL(location.pathname, location.origin);
  for (const name of keyNames) url.searchParams.set(name, record[name]);
  url.hash = "floor-detail";
  return url;
}

function showDetail(record) {
  const content = element("floor-content");
  content.replaceChildren();
  element("floor-title").textContent = "Floor " + record.floorId;
  content.append(node("p", "Site " + record.siteId + " · Building " + record.buildingId + " · Plan " + record.planId));
  const counts = document.createElement("dl");
  counts.className = "catalogue-detail-list";
  for (const [label, value] of [
    ["Ordinary door rows", record.doors], ["Entrance door rows", record.entranceDoors],
    ["Window rows", record.windows], ["All opening rows", record.openings],
    ["Area rows", record.areas], ["Separator rows (including walls)", record.separators],
    ["Wall rows", record.walls], ["Fixed feature rows", record.features],
    ["All geometry rows", record.geometryRows], ["First geometries.csv line", record.firstSourceRow],
  ]) {
    counts.append(node("dt", label), node("dd", format(value)));
  }
  const exportDetails = document.createElement("details");
  exportDetails.append(node("summary", "Export this floor’s original WKT"),
    node("p", "Run from the repository root with the official ZIP on disk. The CSV retains the original coordinates, source subtype and source line for every geometry on this floor."),
    node("code", "python3 research/swiss_dwellings/export_floor.py /path/to/swiss-dwellings-v3.0.0.zip " +
      keyNames.map(name => record[name]).join(" ") + " --output floor-" + record.floorId + ".csv"));
  const permanent = node("a", "Link to this floor");
  permanent.href = floorLink(record);
  content.append(counts, exportDetails, permanent);
}

function mount(data) {
  if (data.schemaVersion !== 1 || !Array.isArray(data.floors) || data.floors.length !== data.totals.floors) {
    throw Error("Unsupported catalogue");
  }
  const floors = data.floors.map(row => Object.fromEntries(data.columns.map((name, i) => [name, row[i]])));
  const totals = data.totals;
  const stats = element("coverage");
  for (const [label, count] of [
    ["floors", totals.floors], ["geometry rows", totals.geometryRows],
    ["ordinary + entrance door rows", totals.doors + totals.entranceDoors], ["window rows", totals.windows],
  ]) {
    const box = document.createElement("div");
    box.append(node("strong", format(count)), node("span", label));
    stats.append(box);
  }
  element("scope-counts").textContent = "All " + format(totals.geometryRows) + " geometry rows have been grouped into " +
    format(totals.floors) + " floors across " + format(totals.sites) + " sites and " + format(totals.buildings) +
    " buildings, with " + format(totals.plans) + " distinct plans within those buildings.";
  const search = element("id-value"), field = element("id-field");
  const detail = element("floor-detail"), rows = element("floor-rows");
  const selectGeometry = mountSwissDoorViewer(element("catalogue-geometry"));
  const params = new URLSearchParams(location.search);
  const hasFloorAddress = keyNames.some(name => params.has(name));
  const initial = keyNames.every(name => params.has(name)) ?
    floors.find(floor => keyNames.every(name => String(floor[name]) === params.get(name))) : null;
  if (initial) search.value = String(initial.floorId);
  let matches = floors, page = 0;
  function renderPage(preferred) {
    const offset = page * pageSize;
    const visible = matches.slice(offset, offset + pageSize);
    const selected = preferred ?? visible[0];
    element("catalogue-results").hidden = !visible.length;
    detail.hidden = !visible.length;
    rows.replaceChildren();
    element("search-status").textContent = visible.length ?
      format(matches.length) + (matches.length === 1 ? " floor matches" : " floors match") +
        " · Showing " + format(offset + 1) + "–" + format(offset + visible.length) :
      "No floors match this identifier.";
    element("page-label").textContent = "Page " + format(page + 1) + " of " + format(Math.ceil(matches.length / pageSize));
    element("prev").disabled = page === 0;
    element("next").disabled = offset + pageSize >= matches.length;
    for (const floor of visible) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      const link = node("a", String(floor.floorId));
      link.href = floorLink(floor);
      link.setAttribute("aria-label", "Show floor " + floor.floorId);
      link.addEventListener("click", event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        rows.querySelector('[aria-current="true"]')?.removeAttribute("aria-current");
        tr.setAttribute("aria-current", "true");
        showDetail(floor);
        selectGeometry(floor);
        history.replaceState(null, "", floorLink(floor));
        if (matchMedia("(max-width: 760px)").matches) detail.scrollIntoView();
      });
      td.append(link);
      tr.append(td, node("td", [floor.siteId, floor.buildingId, floor.planId].join(" / ")),
        node("td", format(floor.doors + floor.entranceDoors)));
      if (floor === selected) tr.setAttribute("aria-current", "true");
      rows.append(tr);
    }
    if (selected) showDetail(selected);
    selectGeometry(selected ?? null);
  }
  function filter(initialFloor) {
    const query = search.value.trim();
    matches = query ? floors.filter(floor => String(floor[field.value]) === query) : floors;
    page = 0;
    renderPage(initialFloor);
  }
  function clearAddress() { history.replaceState(null, "", location.pathname + "#lookup"); }
  function refilter() { clearAddress(); filter(); }
  search.addEventListener("input", refilter);
  field.addEventListener("change", refilter);
  element("reset-search").addEventListener("click", () => { search.value = ""; refilter(); search.focus(); });
  element("prev").addEventListener("click", () => { page--; clearAddress(); renderPage(); });
  element("next").addEventListener("click", () => { page++; clearAddress(); renderPage(); });
  if (hasFloorAddress && !initial) {
    matches = [];
    renderPage();
    element("search-status").textContent = "The linked source floor was not found. Search an ID or show all floors.";
  } else {
    filter(initial);
  }
  element("catalogue-status").hidden = true;
  element("catalogue").hidden = false;
  if (initial && location.hash === "#floor-detail") detail.scrollIntoView();
}

try {
  const response = await fetch("data/swiss-catalogue.json");
  if (!response.ok) throw Error("Catalogue unavailable");
  mount(await response.json());
} catch {
  element("catalogue-status").textContent = "The floor index could not be opened. Reload this page or use the original ";
  const link = node("a", "Swiss Dwellings deposit");
  link.href = "https://zenodo.org/records/7788422";
  element("catalogue-status").append(link, ".");
}
