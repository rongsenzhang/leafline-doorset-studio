const byId = (id) => document.getElementById(id);
const svgNS = "http://www.w3.org/2000/svg";
const doorKinds = new Set(["door", "entranceDoor"]);
const kindLabel = { door: "Door", entranceDoor: "Entrance door" };
const format = (number) => new Intl.NumberFormat("en-GB").format(number);
const pointText = (point) =>
  point.map((coordinate) => coordinate.toFixed(2)).join(", ");

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function svg(tag, attributes = {}) {
  const node = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(attributes))
    node.setAttribute(name, value);
  return node;
}

function pair(label, value) {
  const group = element("div", "");
  group.append(element("dt", label), element("dd", value));
  return group;
}

function centre(feature) {
  const xs = feature.polygon[0].map(([x]) => x);
  const ys = feature.polygon[0].map(([, y]) => y);
  return [
    (Math.min(...xs) + Math.max(...xs)) / 2,
    (Math.min(...ys) + Math.max(...ys)) / 2,
  ];
}

function polygonPath(rings) {
  return rings
    .map(
      (ring) =>
        ring
          .map(([x, y], index) => (index ? "L" : "M") + x + "," + -y)
          .join(" ") + "Z",
    )
    .join(" ");
}

function putScale(map, x, y, span) {
  const target = span / 6;
  const order = 10 ** Math.floor(Math.log10(target));
  const length = [1, 2, 5, 10]
    .map((n) => n * order)
    .filter((n) => n <= target)
    .pop();
  if (!length) return;
  const tick = span * 0.008;
  const bar = svg("path", {
    d: "M" + x + " " + (y - tick) + "v" + tick + "h" + length + "v-" + tick,
    class: "map-scalebar",
    fill: "none",
  });
  const label = svg("text", {
    x: x + length / 2,
    y: y - tick * 1.8,
    "text-anchor": "middle",
    "font-size": span * 0.022,
    class: "map-scale-label",
  });
  label.textContent = length + " m";
  map.append(bar, label);
}

const map = byId("floor-map");
const selector = byId("floor-select");
const doorSelect = byId("door-select");
let dataset;
let floor;
let doors = [];
let selected = 0;
const marks = new Map();
let activeMark;

function drawMap() {
  const [xMin, yMin, xMax, yMax] = floor.bounds;
  const width = xMax - xMin;
  const height = yMax - yMin;
  const span = Math.max(width, height);
  const margin = span * 0.07;
  map.setAttribute(
    "viewBox",
    [
      xMin - margin,
      -yMax - margin,
      width + margin * 2,
      height + margin * 2.5,
    ].join(" "),
  );
  const title = svg("title", { id: "map-title" });
  title.textContent = "Swiss Dwellings floor " + floor.floorId;
  const desc = svg("desc", { id: "map-desc" });
  desc.textContent =
    "Published area, wall, window and door polygons. Use the door register beside this sheet for keyboard access to individual openings.";
  map.replaceChildren(title, desc);
  marks.clear();
  activeMark = undefined;
  for (const kind of ["room", "wall", "window", "door", "entranceDoor"]) {
    const layer = svg("g", { "aria-hidden": "true" });
    for (const feature of floor.features.filter((item) => item.kind === kind))
      layer.append(
        svg("path", {
          class: "map-feature " + kind,
          d: polygonPath(feature.polygon),
        }),
      );
    map.append(layer);
  }
  const markerLayer = svg("g", { "aria-hidden": "true" });
  for (const feature of doors) {
    const [x, y] = centre(feature);
    const group = svg("g", {
      class: "map-anchor " + feature.kind,
      transform: "translate(" + x + " " + -y + ")",
      "data-row": feature.sourceRow,
    });
    const tip = svg("title");
    tip.textContent = kindLabel[feature.kind] + " · row " + feature.sourceRow;
    group.append(
      tip,
      svg("circle", { r: span * 0.016, class: "hit" }),
      svg("circle", { r: span * 0.006, class: "map-dot" }),
    );
    const ring = svg("circle", {
      r: span * 0.013,
      class: "selection-ring",
      visibility: "hidden",
    });
    group.append(ring);
    marks.set(feature.sourceRow, { group, ring });
    markerLayer.append(group);
  }
  map.append(markerLayer);
  putScale(map, xMin, -yMin + margin * 1.12, span);
}

function displayRecord(index) {
  selected = index;
  const feature = doors[index];
  const hasDoor = Boolean(feature);
  byId("previous-door").disabled = !hasDoor || index === 0;
  byId("next-door").disabled = !hasDoor || index === doors.length - 1;
  byId("coordinates").parentElement.hidden = !hasDoor;
  doorSelect.disabled = !hasDoor;
  if (activeMark) {
    activeMark.ring.setAttribute("visibility", "hidden");
    activeMark.group.classList.remove("selected");
  }
  const detail = byId("selected-details");
  if (!hasDoor) {
    detail.replaceChildren(
      element("p", "No door polygons are recorded on this sample floor."),
    );
    return;
  }
  doorSelect.selectedIndex = index;
  activeMark = marks.get(feature.sourceRow);
  activeMark.ring.setAttribute("visibility", "visible");
  activeMark.group.classList.add("selected");
  activeMark.group.parentNode.append(activeMark.group);
  const description = element(
    "p",
    kindLabel[feature.kind] +
      " " +
      (index + 1) +
      " of " +
      doors.length +
      " opening records on this floor.",
  );
  description.className = "record-copy";
  const values = element("dl", "");
  values.className = "record-list";
  values.append(
    pair("geometries.csv row", feature.sourceRow),
    pair("Original subtype", feature.subtype),
    pair("Site / building", floor.siteId + " / " + floor.buildingId),
    pair("Plan / floor", floor.planId + " / " + floor.floorId),
    pair("Unit ID", feature.unitId || "Unspecified"),
    pair("Footprint centre¹ (m)", pointText(centre(feature))),
  );
  const note = element(
    "p",
    "¹ Midpoint of the footprint’s bounding box, in local x, y coordinates.",
  );
  note.className = "map-instruction";
  detail.replaceChildren(description, values, note);
  byId("coordinates").textContent = JSON.stringify(feature.polygon);
}

function displayFloor(index) {
  floor = dataset.floors[index];
  doors = floor.features.filter((feature) => doorKinds.has(feature.kind));
  byId("plan-ref").textContent =
    "Plan " + floor.planId + " / Floor " + floor.floorId;
  const summary = byId("floor-counts");
  summary.replaceChildren(
    ...[
      ["Areas", floor.counts.rooms],
      ["Walls", floor.counts.walls],
      ["Doors", floor.counts.doors],
      ["Entrance doors", floor.counts.entranceDoors],
      ["Windows", floor.counts.windows],
    ].map(([label, count]) => pair(label, format(count))),
  );
  doorSelect.replaceChildren(
    ...doors.map(
      (feature) =>
        new Option(
          kindLabel[feature.kind] + " · row " + feature.sourceRow,
          String(feature.sourceRow),
        ),
    ),
  );
  drawMap();
  displayRecord(0);
}

async function openDataset() {
  const status = byId("geometry-status");
  status.textContent = "Opening the published geometry…";
  try {
    const response = await fetch(
      new URL("data/swiss-dwellings.json", import.meta.url),
    );
    if (!response.ok) throw new Error("HTTP " + response.status);
    dataset = await response.json();
    if (dataset.schemaVersion !== 1 || !dataset.floors?.length)
      throw new Error("Unsupported floor extract");
    selector.replaceChildren(
      ...dataset.floors.map(
        (record, i) =>
          new Option(
            "Building ID " +
              record.buildingId +
              " · floor ID " +
              record.floorId,
            String(i),
          ),
      ),
    );
    const source = dataset.source;
    byId("sample-count").textContent =
      dataset.floors.length + " floors in this extract";
    byId("source-credit").textContent = source.attribution;
    byId("source-selection").textContent = dataset.selection;
    byId("source-modifications").textContent = dataset.modifications;
    byId("swiss-publisher").textContent = source.doi + " ↗";
    byId("swiss-publisher").href = "https://doi.org/" + source.doi;
    byId("swiss-licence").href = source.licenseUrl;
    displayFloor(0);
    byId("swiss-viewer").hidden = false;
    status.hidden = true;
  } catch {
    const retry = element("button", "Retry loading");
    retry.type = "button";
    retry.addEventListener("click", openDataset);
    status.replaceChildren(
      document.createTextNode("The floor extract could not be loaded. "),
      retry,
    );
  }
}
selector.addEventListener("change", () => displayFloor(selector.selectedIndex));
doorSelect.addEventListener("change", () =>
  displayRecord(doorSelect.selectedIndex),
);
byId("previous-door").addEventListener("click", () => {
  if (selected > 0) displayRecord(selected - 1);
});
byId("next-door").addEventListener("click", () => {
  if (selected < doors.length - 1) displayRecord(selected + 1);
});
map.addEventListener("click", (event) => {
  const mark = event.target.closest(".map-anchor");
  if (mark) {
    const index = doors.findIndex(
      (feature) => String(feature.sourceRow) === mark.dataset.row,
    );
    if (index >= 0) displayRecord(index);
  }
});

const cadClasses = [
  [
    "Single door",
    "An estimator can check whether a single-leaf symbol has a matching door-schedule entry. The symbol alone leaves fire performance and hardware unresolved.",
  ],
  [
    "Double door",
    "One double-door symbol describes one opening. Its two leaves need an assembly specification before a member of the estimating team can cost them.",
  ],
  [
    "Sliding door",
    "A sliding symbol calls for a separate operating type in the register. A detector built around a swing arc can miss this class.",
  ],
  [
    "Folding door",
    "Folding panels can create several line segments within one opening. Count the annotated opening instance before linking it to a schedule row.",
  ],
  [
    "Revolving door",
    "A revolving symbol signals a different assembly and supply scope. Route it to a scope review before including it in a timber doorset budget.",
  ],
  [
    "Rolling door",
    "A rolling-door symbol belongs to a separate operating family. The estimator can ask whether this opening belongs in the tender package.",
  ],
];
const cadSelect = byId("cad-class");
cadSelect.replaceChildren(
  ...cadClasses.map(([label], i) => new Option(label, String(i))),
);
function showCadClass() {
  byId("cad-use").textContent = cadClasses[cadSelect.selectedIndex][1];
}
cadSelect.addEventListener("change", showCadClass);
showCadClass();
openDataset();

import("./cad-annotations.mjs")
  .then(({ mountAnnotationReader }) =>
    mountAnnotationReader(byId("cad-annotations")),
  )
  .catch(() => {
    byId("cad-annotations").textContent =
      "The local annotation reader could not be loaded. Reload this page to try again.";
  });
