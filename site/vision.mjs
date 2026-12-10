// Door-mark detector for orthogonal, single-leaf swings in line drawings.
// Match scores measure template agreement. They are not calibrated probabilities.
const RADII = [19, 23, 27, 31, 35, 39, 43];
const QUADRANTS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const REFERENCES = [
  {id: "D01", x: 263.5, y: 185.5}, {id: "D02", x: 645.5, y: 185.5},
  {id: "D03", x: 270.5, y: 272.5}, {id: "D04", x: 638.5, y: 272.5}
];
const MAX_ANALYSIS_EDGE = 1200;

function makeMasks(grey, width, height) {
  const ink = new Uint8Array(width * height);
  const nearInk = new Uint8Array(ink.length);
  for (let i = 0; i < ink.length; i++) ink[i] = Number(grey[i] <= 145);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (ink[i]) {
        nearInk.fill(1, i - width - 1, i - width + 2);
        nearInk.fill(1, i - 1, i + 2);
        nearInk.fill(1, i + width - 1, i + width + 2);
      }
    }
  }
  return {ink, nearInk};
}

function templates(width) {
  const result = [];
  const angles = [8, 18, 28, 36, 45, 54, 62, 72, 82].map(d => d * Math.PI / 180);
  for (const r of RADII) {
    for (const [sx, sy] of QUADRANTS) {
      const offset = (x, y) => Math.round(r * sy * y) * width + Math.round(r * sx * x);
      const arc = angles.map(a => offset(Math.cos(a), Math.sin(a)));
      const clear = [[.22, .22], [.45, .21], [.21, .53], [.50, .52], [.64, .36]]
        .map(([x, y]) => offset(x, y));
      const fractions = [.11, .25, .41, .58, .75, .92];
      for (const leaf of ["vertical", "horizontal"]) {
        const line = fractions.map(f => leaf === "vertical" ? offset(0, f) : offset(f, 0));
        // Wall segments immediately behind the hinge provide a straight-edge baseline.
        const wall = [.16, .3, .44].map(f => leaf === "vertical" ? offset(-f, 0) : offset(0, -f));
        result.push({r, sx, sy, leaf, arc, clear, line, wall});
      }
    }
  }
  return result;
}

function hits(mask, origin, offsets) {
  let count = 0;
  for (const offset of offsets) count += mask[origin + offset];
  return count;
}

function suppressAdjacent(candidates) {
  const selected = [];
  const cells = new Map();
  const bin = 48;
  for (const candidate of candidates.sort((a, b) => b.score - a.score || a.radius - b.radius)) {
    const cx = Math.floor(candidate.x / bin);
    const cy = Math.floor(candidate.y / bin);
    let overlap = false;
    for (let dx = -1; dx <= 1 && !overlap; dx++) {
      for (let dy = -1; dy <= 1 && !overlap; dy++) {
        const neighbours = cells.get((cx + dx) + "," + (cy + dy)) || [];
        overlap = neighbours.some(other =>
          Math.hypot(other.x - candidate.x, other.y - candidate.y) <
          .86 * Math.max(other.radius, candidate.radius));
      }
    }
    if (overlap) continue;
    selected.push(candidate);
    const key = cx + "," + cy;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(candidate);
  }
  return selected.sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Shared pixel-level detector used by both the browser and the evaluation suite. */
export function detectSwings(grey, width, height, method = "enhanced") {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
      grey.length !== width * height) throw new Error("Invalid raster dimensions");
  if (!["enhanced", "baseline"].includes(method)) throw new Error("Unknown vision method");
  const {ink, nearInk} = makeMasks(grey, width, height);
  const enhanced = method === "enhanced";
  const candidates = [];
  for (const t of templates(width)) {
    // Leave space for the quadrant and the wall segment behind its hinge.
    const margin = 2;
    const rear = Math.ceil(t.r * .44) + margin;
    const x0 = t.sx < 0 ? t.r + margin : rear;
    const y0 = t.sy < 0 ? t.r + margin : rear;
    const x1 = width - (t.sx > 0 ? t.r + margin : rear);
    const y1 = height - (t.sy > 0 ? t.r + margin : rear);
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const origin = y * width + x;
        if (!nearInk[origin] || !nearInk[origin + t.line[3]]) continue;
        if (enhanced && !nearInk[origin + t.arc[4]]) continue;
        const leafHits = hits(nearInk, origin, t.line);
        if (leafHits < 5) continue;
        const clearHits = t.clear.length - hits(ink, origin, t.clear);
        if (clearHits < 4) continue;
        let score;
        if (enhanced) {
          const arcHits = hits(nearInk, origin, t.arc);
          if (arcHits < 8) continue;
          score = (arcHits + leafHits + clearHits) / (t.arc.length + t.line.length + t.clear.length);
        } else {
          const wallHits = hits(nearInk, origin, t.wall);
          if (wallHits !== t.wall.length) continue;
          score = (wallHits + leafHits + clearHits) / (t.wall.length + t.line.length + t.clear.length);
        }
        candidates.push({
          x: x + t.sx * t.r / 2, y: y + t.sy * t.r / 2,
          radius: t.r, score, id: null, leaf: t.leaf, quadrant: [t.sx, t.sy]
        });
      }
    }
  }
  return suppressAdjacent(candidates);
}

/** Associate known schedule IDs only with found marks in the bundled 920 x 480 artwork. */
export function matchSampleReferences(detections, width, height) {
  if (width !== 920 || height !== 480) return detections;
  const free = new Set(REFERENCES);
  return [...detections].sort((a, b) => b.score - a.score).map(detection => {
    const distance = ref => Math.hypot(detection.x - ref.x, detection.y - ref.y);
    const nearest = [...free].sort((a, b) => distance(a) - distance(b))[0];
    if (!nearest || distance(nearest) > 13) return detection;
    free.delete(nearest);
    return {...detection, id: nearest.id};
  }).sort((a, b) => a.y - b.y || a.x - b.x);
}

const MAX_PLAN_BYTES = 12 * 1024 * 1024;

function checkDimensions(width, height) {
  if (!width || !height || Math.max(width, height) > 16384 || width * height > 24000000) {
    throw new Error("Choose a drawing up to 24 megapixels and 16,384 pixels per side.");
  }
}

// Check dimensions from compressed-file metadata before asking the browser to decode the bitmap.
export function checkRasterHeader(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const matches = (offset, sequence) => sequence.every((v, i) => bytes[offset + i] === v);
  if (bytes.length >= 24 && matches(0, [137, 80, 78, 71, 13, 10, 26, 10]) &&
      matches(12, [73, 72, 68, 82]) && view.getUint32(8) === 13) {
    checkDimensions(view.getUint32(16), view.getUint32(20));
    return;
  }
  if (matches(0, [255, 216])) {
    let offset = 2;
    while (offset + 4 < bytes.length && bytes[offset] === 255) {
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 217 || marker === 218) break;
      if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      const hasDimensions = marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker);
      if (hasDimensions && length >= 8) {
        checkDimensions(view.getUint16(offset + 5), view.getUint16(offset + 3));
        return;
      }
      offset += length;
    }
  }
  throw new Error("Choose a readable PNG or JPEG drawing.");
}

async function readPlan(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("The drawing could not be loaded.");
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const {value, done} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_PLAN_BYTES) {
      await reader.cancel();
      throw new Error("Choose a drawing of 12 MiB or less.");
    }
    chunks.push(value);
  }
  const blob = new Blob(chunks);
  checkRasterHeader(new Uint8Array(await blob.arrayBuffer()));
  const src = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = src;
    await image.decode();
    checkDimensions(image.naturalWidth, image.naturalHeight);
    return image;
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Analyse a URL or object URL locally. Coordinates and radius refer to original pixels. */
export async function analysePlan(url, {sample = false} = {}) {
  const image = await readPlan(url);
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const scale = Math.min(1, MAX_ANALYSIS_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", {willReadFrequently: true});
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const grey = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < grey.length; i++) {
    const j = i * 4;
    grey[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  }
  const scaleX = width / canvas.width, scaleY = height / canvas.height;
  let detections = detectSwings(grey, canvas.width, canvas.height).map(mark => ({
    ...mark, x: mark.x * scaleX, y: mark.y * scaleY, radius: mark.radius * (scaleX + scaleY) / 2
  }));
  if (sample) detections = matchSampleReferences(detections, width, height);
  return {width, height, detections};
}
