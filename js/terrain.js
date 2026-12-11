// Terrain-aware routes for railways: an A* search over a 50 m grid of the
// world (land, water, off the map; see data/terrain.json) with ground height
// estimated from the resource nodes' heights. Track prefers land and gentle
// slopes, crosses water only where it saves a long detour (as a bridge), and
// never leaves the map.

const LAND = 0, WATER = 1, VOID = 2;
export const TERRAIN_COST = {
  water: 2.6,      // a bridge over water costs this much more than track on land
  grade: 0.04,     // slopes up to 4% are free
  gradeCost: 18,   // every 1% above that adds 18% to the step cost
  maxGrade: 0.12,  // steeper than 12%: treat as a cliff (10x cost)
  terrain: 1.04,   // routed length to real track length (small curves)
};

/** Decode data/terrain.json into a typed grid. */
export function decodeTerrain(json) {
  const { cols, rows, cell, world } = json;
  const grid = new Uint8Array(cols * rows);
  const code = { L: LAND, W: WATER, V: VOID };
  json.rle.forEach((row, j) => {
    let i = 0;
    for (const [, n, c] of row.matchAll(/(\d+)([LWV])/g)) {
      grid.fill(code[c], j * cols + i, j * cols + i + Number(n));
      i += Number(n);
    }
  });
  return { cols, rows, cell, world, grid };
}

/** Ground height per cell, interpolated from node heights (inverse distance, 8 nearest). */
export function elevationGrid(t, nodes) {
  const pts = nodes.filter((n) => Number.isFinite(n.z));
  const h = new Float32Array(t.cols * t.rows);
  const B = 500; // bucket size in metres for the nearest-node search
  const buckets = new Map();
  for (const n of pts) {
    const k = `${Math.floor(n.x / B)},${Math.floor(n.y / B)}`;
    (buckets.get(k) || buckets.set(k, []).get(k)).push(n);
  }
  for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
    const x = t.world.minX + (i + 0.5) * t.cell, y = t.world.minY + (j + 0.5) * t.cell;
    let near = [];
    for (let r = 1; near.length < 8 && r < 16; r++) {
      near = [];
      const bx = Math.floor(x / B), by = Math.floor(y / B);
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) near.push(...(buckets.get(`${bx + dx},${by + dy}`) || []));
    }
    near = near.map((n) => ({ n, d: Math.hypot(n.x - x, n.y - y) })).sort((a, b) => a.d - b.d).slice(0, 8);
    let w = 0, s = 0;
    for (const { n, d } of near) { const k = 1 / Math.max(25, d) ** 2; w += k; s += k * n.z; }
    h[j * t.cols + i] = w ? s / w : 0;
  }
  // nodes sit on ledges and in pits; blur so the estimate follows the broad shape of the land
  return blur(blur(blur(h, t), t), t);
}

function blur(h, t, r = 2) {
  const out = new Float32Array(h.length);
  for (let j = 0; j < t.rows; j++) for (let i = 0; i < t.cols; i++) {
    let s = 0, n = 0;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < t.cols && b < t.rows) { s += h[b * t.cols + a]; n++; }
    }
    out[j * t.cols + i] = s / n;
  }
  return out;
}

const cellOf = (t, p) => ({
  i: Math.max(0, Math.min(t.cols - 1, Math.floor((p.x - t.world.minX) / t.cell))),
  j: Math.max(0, Math.min(t.rows - 1, Math.floor((p.y - t.world.minY) / t.cell))),
});
const centre = (t, i, j) => ({ x: t.world.minX + (i + 0.5) * t.cell, y: t.world.minY + (j + 0.5) * t.cell });

/** Nearest cell that is on the map. */
function snap(t, c) {
  if (t.grid[c.j * t.cols + c.i] !== VOID) return c;
  for (let r = 1; r < 40; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    const i = c.i + di, j = c.j + dj;
    if (i >= 0 && j >= 0 && i < t.cols && j < t.rows && t.grid[j * t.cols + i] !== VOID) return { i, j };
  }
  return c;
}

/** Cost of one step between neighbouring cells a and b (indices), length d metres. */
function stepCost(t, elev, a, b, d) {
  const kind = t.grid[b];
  if (kind === VOID) return Infinity;
  let c = d * (kind === WATER ? TERRAIN_COST.water : 1);
  if (elev && kind === LAND && t.grid[a] === LAND) {
    const g = Math.abs(elev[b] - elev[a]) / d;
    if (g > TERRAIN_COST.maxGrade) c *= 10;
    else if (g > TERRAIN_COST.grade) c *= 1 + (g - TERRAIN_COST.grade) * 100 * TERRAIN_COST.gradeCost / 100;
  }
  return c;
}

/** Minimal binary heap on [priority, value]. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(p, v) {
    const a = this.a; a.push([p, v]);
    let i = a.length - 1;
    while (i > 0) { const q = (i - 1) >> 1; if (a[q][0] <= a[i][0]) break; [a[q], a[i]] = [a[i], a[q]]; i = q; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
}

/** True if a straight segment between two cells stays on cells of the same kinds as the path it replaces. */
function clearLine(t, elev, a, b, allowWater) {
  const A = { i: a % t.cols, j: Math.floor(a / t.cols) }, Bc = { i: b % t.cols, j: Math.floor(b / t.cols) };
  const n = Math.max(Math.abs(Bc.i - A.i), Math.abs(Bc.j - A.j)) * 2;
  let prev = a;
  for (let k = 1; k <= n; k++) {
    const i = Math.round(A.i + ((Bc.i - A.i) * k) / n), j = Math.round(A.j + ((Bc.j - A.j) * k) / n);
    const c = j * t.cols + i;
    if (c === prev) continue;
    const kind = t.grid[c];
    if (kind === VOID || (kind === WATER && !allowWater)) return false;
    if (elev && kind === LAND && t.grid[prev] === LAND) {
      const d = Math.hypot(i - (prev % t.cols), j - Math.floor(prev / t.cols)) * t.cell;
      if (Math.abs(elev[c] - elev[prev]) / d > TERRAIN_COST.maxGrade) return false;
    }
    prev = c;
  }
  return true;
}

/**
 * Route between two points (metres).
 * @returns { points: [{x,y}], length (m of track), straight, water (m over water), rise, grade (steepest) }
 */
export function routePath(t, elev, from, to) {
  const s = snap(t, cellOf(t, from)), e = snap(t, cellOf(t, to));
  const start = s.j * t.cols + s.i, goal = e.j * t.cols + e.i;
  const straight = Math.hypot(to.x - from.x, to.y - from.y);
  if (start === goal) return { points: [from, to], length: straight * TERRAIN_COST.terrain, straight, water: 0, rise: 0, grade: 0 };
  const N = t.cols * t.rows;
  const g = new Float64Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const heap = new Heap();
  const gx = e.i, gy = e.j;
  const hcost = (c) => Math.hypot((c % t.cols) - gx, Math.floor(c / t.cols) - gy) * t.cell;
  g[start] = 0;
  heap.push(hcost(start), start);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (heap.size) {
    const [, c] = heap.pop();
    if (done[c]) continue;
    if (c === goal) break;
    done[c] = 1;
    const ci = c % t.cols, cj = Math.floor(c / t.cols);
    for (const [di, dj] of dirs) {
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= t.cols || nj >= t.rows) continue;
      const n = nj * t.cols + ni;
      if (done[n]) continue;
      const cost = stepCost(t, elev, c, n, (di && dj ? Math.SQRT2 : 1) * t.cell);
      if (cost === Infinity) continue;
      const ng = g[c] + cost;
      if (ng < g[n]) { g[n] = ng; came[n] = c; heap.push(ng + hcost(n), n); }
    }
  }
  if (came[goal] < 0) return { points: [from, to], length: straight * 1.2, straight, water: 0, rise: 0, grade: 0, failed: true };
  const cells = [];
  for (let c = goal; c !== -1; c = came[c]) cells.push(c);
  cells.reverse();
  // string pulling: keep only the corners the track really needs
  const keep = [cells[0]];
  let k = 0;
  while (k < cells.length - 1) {
    let far = k + 1;
    const water = (a, b) => { for (let q = a; q <= b; q++) if (t.grid[cells[q]] === WATER) return true; return false; };
    for (let m = cells.length - 1; m > k + 1; m--) {
      if (clearLine(t, elev, cells[k], cells[m], water(k, m))) { far = m; break; }
    }
    keep.push(cells[far]);
    k = far;
  }
  const pts = keep.map((c) => centre(t, c % t.cols, Math.floor(c / t.cols)));
  pts[0] = { x: from.x, y: from.y };
  pts[pts.length - 1] = { x: to.x, y: to.y };
  // measure: length, water crossed, steepest grade
  let len = 0, water = 0, grade = 0;
  for (let q = 1; q < pts.length; q++) len += Math.hypot(pts[q].x - pts[q - 1].x, pts[q].y - pts[q - 1].y);
  for (let q = 1; q < cells.length; q++) {
    const a = cells[q - 1], b = cells[q];
    const d = Math.hypot((a % t.cols) - (b % t.cols), Math.floor(a / t.cols) - Math.floor(b / t.cols)) * t.cell;
    if (t.grid[b] === WATER) water += d;
    if (elev && t.grid[a] === LAND && t.grid[b] === LAND) grade = Math.max(grade, Math.abs(elev[b] - elev[a]) / d);
  }
  const rise = elev ? Math.round(elev[goal] - elev[start]) : 0;
  return { points: smooth(pts), length: len * TERRAIN_COST.terrain, straight, water: Math.round(water), rise, grade };
}

/** One round of corner cutting so the track curves instead of turning sharply. */
function smooth(pts) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    out.push({ x: b.x + (a.x - b.x) * 0.25, y: b.y + (a.y - b.y) * 0.25 }, { x: b.x + (c.x - b.x) * 0.25, y: b.y + (c.y - b.y) * 0.25 });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** The middle of the nearest water cell to p (within maxR metres), or null. */
export function nearestWater(t, p, maxR = 3000) {
  const ci = Math.floor((p.x - t.world.minX) / t.cell), cj = Math.floor((p.y - t.world.minY) / t.cell);
  const R = Math.ceil(maxR / t.cell);
  let best = null, bd = Infinity;
  for (let r = 0; r <= R && r * t.cell <= bd; r++) {
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
      if (i < 0 || j < 0 || i >= t.cols || j >= t.rows || t.grid[j * t.cols + i] !== WATER) continue;
      const x = t.world.minX + (i + 0.5) * t.cell, y = t.world.minY + (j + 0.5) * t.cell;
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < bd) { bd = d; best = { x: Math.round(x), y: Math.round(y) }; }
    }
  }
  return best;
}
