// Pictures of rail kit pieces: a 3D (isometric) view, a top view and a
// cross-section with measurements. Drawn from the same parts list that the
// blueprint is built from (js/railkit.js), so the picture matches the file.

const COL = {
  track: ["#8d969d", "#6c757c", "#5a6268"],    // concrete: top, side light, side dark
  service: ["#c3c9cd", "#9aa2a8", "#868e94"],  // polished concrete
  road: ["#3b4148", "#2d3237", "#24282c"],     // asphalt
  bridge: ["#a7aeb3", "#848c92", "#717980"],
  rail: "#3d4349",
  sleeper: "#7a5a3a",
  tube: "rgba(170,225,245,.55)",
  tubeEdge: "#e9f7fc",
  pole: "#d8dde1",
  light: "#ffe58a",
  wire: "#2a2f35",
  entrance: "#ff9f43",
};

const rotZ = (deg, x, y) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };

function setup(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || canvas.width, H = canvas.clientHeight || canvas.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, W, H };
}

/* ---------- 3D view ---------- */

/** Isometric projection of a point in metres. */
const ISO = { cx: Math.cos(Math.PI / 6), sy: Math.sin(Math.PI / 6) };
function iso(x, y, z) { return [(x - y) * ISO.cx, (x + y) * ISO.sy - z]; }

/** The 3D picture of a piece. opts.cutaway draws the street on top see-through. */
export function drawIso(canvas, lay, opts = {}) {
  const { ctx, W, H } = setup(canvas);
  ctx.fillStyle = opts.background || "#151b21";
  ctx.fillRect(0, 0, W, H);
  const m = (v) => v / 100;
  const prims = lay.prims;
  // the corridor turned so it runs across the picture
  const pts = [];
  for (const p of prims) {
    if (p.k === "slab") for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const c = rotZ(p.yaw, (dx * p.len) / 2, (dy * p.wid) / 2); pts.push([m(p.x + c[0]), m(p.y + c[1]), m(p.z + p.h / 2)], [m(p.x + c[0]), m(p.y + c[1]), m(p.z - p.h / 2)]); }
    if (p.k === "light" || p.k === "pole") pts.push([m(p.x), m(p.y), m(p.z) + 10]);
  }
  const proj = pts.map((q) => iso(...q));
  const xs = proj.map((q) => q[0]), ys = proj.map((q) => q[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const k = Math.min((W - 24) / (maxX - minX), (H - 24) / (maxY - minY));
  const ox = (W - (maxX - minX) * k) / 2 - minX * k, oy = (H - (maxY - minY) * k) / 2 - minY * k;
  const P = (x, y, z) => { const q = iso(x, y, z); return [q[0] * k + ox, q[1] * k + oy]; };
  const poly = (corners, fill, stroke) => {
    ctx.beginPath();
    corners.forEach((c, i) => (i ? ctx.lineTo(c[0], c[1]) : ctx.moveTo(c[0], c[1])));
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 0.6; ctx.stroke(); }
  };
  const line = (a, b, colour, w) => { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.strokeStyle = colour; ctx.lineWidth = w; ctx.stroke(); };
  const polyline = (list, colour, w, cap = "round") => { ctx.beginPath(); list.forEach((c, i) => (i ? ctx.lineTo(c[0], c[1]) : ctx.moveTo(c[0], c[1]))); ctx.strokeStyle = colour; ctx.lineWidth = w; ctx.lineCap = cap; ctx.lineJoin = "round"; ctx.stroke(); };

  // a soft shadow under the corridor
  ctx.save();
  ctx.filter = "blur(6px)";
  for (const p of prims.filter((q) => q.k === "slab" && q.mat !== "road")) {
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]) => { const c = rotZ(p.yaw, (dx * p.len) / 2, (dy * p.wid) / 2); return P(m(p.x + c[0]) + 1.5, m(p.y + c[1]) + 1.5, 0); });
    poly(cs, "rgba(0,0,0,.35)");
  }
  ctx.restore();

  const box = (p) => {
    const mat = p.mat === "road" ? COL.road : p.cls?.includes("8x1_01") ? COL.bridge : p.mat === "service" ? COL.service : COL.track;
    const z0 = m(p.z - p.h / 2), z1 = m(p.z + p.h / 2);
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]) => { const r = rotZ(p.yaw, (dx * p.len) / 2, (dy * p.wid) / 2); return [m(p.x + r[0]), m(p.y + r[1])]; });
    const alpha = p.mat === "road" && opts.cutaway ? 0.55 : 1;
    ctx.globalAlpha = alpha;
    // the two side faces that face the viewer (outward normal towards +x+y)
    for (let i = 0; i < 4; i++) {
      const a = c[i], b = c[(i + 1) % 4];
      const nx = b[1] - a[1], ny = -(b[0] - a[0]);
      if (nx + ny <= 0) continue;
      poly([P(a[0], a[1], z1), P(b[0], b[1], z1), P(b[0], b[1], z0), P(a[0], a[1], z0)], nx > ny ? mat[1] : mat[2], "rgba(0,0,0,.25)");
    }
    poly(c.map(([x, y]) => P(x, y, z1)), mat[0], "rgba(0,0,0,.18)");
    if (p.mat === "road") {
      // lane markings along the middle of the street
      const s0 = rotZ(p.yaw, -p.len / 2, 0), s1 = rotZ(p.yaw, p.len / 2, 0);
      if (Math.abs(p.y - 0) < 1 || opts.marks !== false) {
        ctx.setLineDash([k * 1.2, k * 1.2]);
        line(P(m(p.x + s0[0]), m(p.y + s0[1]), z1 + 0.02), P(m(p.x + s1[0]), m(p.y + s1[1]), z1 + 0.02), "rgba(255,255,255,.75)", Math.max(1, k * 0.18));
        ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
  };

  // 1. ground slabs from back to front
  const depth = (p) => m(p.x) + m(p.y);
  const ground = prims.filter((p) => p.k === "slab" && p.mat !== "road").sort((a, b) => depth(a) - depth(b));
  for (const p of ground) box(p);
  // 2. tracks: sleepers, then two rails
  for (const t of prims.filter((p) => p.k === "track")) {
    const ptsM = t.pts.map((q) => q.map(m));
    for (let i = 0; i < ptsM.length - 1; i++) {
      const a = ptsM[i], b = ptsM[i + 1];
      const segs = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8));
      const dx = (b[0] - a[0]), dy = (b[1] - a[1]), L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
      for (let j = 0; j < segs; j++) {
        const u = j / segs, x = a[0] + dx * u, y = a[1] + dy * u;
        line(P(x - nx * 1.3, y - ny * 1.3, a[2] + 0.05), P(x + nx * 1.3, y + ny * 1.3, a[2] + 0.05), COL.sleeper, Math.max(1, k * 0.25));
      }
    }
    for (const side of [-0.75, 0.75]) {
      const off = ptsM.map((q, i) => {
        const a = ptsM[Math.max(0, i - 1)], b = ptsM[Math.min(ptsM.length - 1, i + 1)];
        const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
        return P(q[0] - (dy / L) * side, q[1] + (dx / L) * side, q[2] + 0.18);
      });
      polyline(off, COL.rail, Math.max(1.2, k * 0.22));
    }
  }
  // 3. things standing on the deck, back to front
  const standing = prims.filter((p) => ["support", "light", "pole", "entrance"].includes(p.k)).sort((a, b) => depth(a) - depth(b));
  const tubes = prims.filter((p) => p.k === "tube");
  const drawTube = (t) => {
    const ptsM = t.pts.map((q) => q.map(m));
    const tp = ptsM.map((q) => P(...q));
    polyline(tp, "rgba(20,30,40,.5)", k * 2.6);
    polyline(tp, COL.tube, k * 2.4);
    polyline(tp.map(([x, y]) => [x, y - k * 0.6]), "rgba(255,255,255,.7)", Math.max(1, k * 0.35));
  };
  for (const p of standing) {
    const x = m(p.x), y = m(p.y), z = m(p.z);
    if (p.k === "support") {
      line(P(x, y, z), P(x, y, z + m(p.h) - 1.2), "#9aa2a8", Math.max(1.5, k * 0.5));
      const ring = P(x, y, z + m(p.h));
      ctx.beginPath(); ctx.ellipse(ring[0], ring[1], k * 1.4, k * 1.4, 0, 0, Math.PI * 2); ctx.strokeStyle = "#c8ced2"; ctx.lineWidth = Math.max(1, k * 0.3); ctx.stroke();
    } else if (p.k === "light") {
      const [ax, ay] = rotZ(p.yaw, 0, -1.7);
      line(P(x, y, z), P(x, y, z + 9.5), COL.pole, Math.max(1.4, k * 0.35));
      line(P(x, y, z + 9.5), P(x + ax, y + ay, z + 9.4), COL.pole, Math.max(1.2, k * 0.3));
      const lamp = P(x + ax, y + ay, z + 9.2);
      const g = ctx.createRadialGradient(lamp[0], lamp[1], 0, lamp[0], lamp[1], k * 4);
      g.addColorStop(0, "rgba(255,229,138,.9)"); g.addColorStop(1, "rgba(255,229,138,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(lamp[0], lamp[1], k * 4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = COL.light; ctx.beginPath(); ctx.arc(lamp[0], lamp[1], Math.max(1.5, k * 0.45), 0, Math.PI * 2); ctx.fill();
    } else if (p.k === "pole") {
      line(P(x, y, z), P(x, y, z + 7.6), "#b8bfc5", Math.max(1.6, k * 0.45));
      const top = P(x, y, z + 7.8);
      ctx.fillStyle = "#ffd27a"; ctx.beginPath(); ctx.arc(top[0], top[1], Math.max(1.6, k * 0.5), 0, Math.PI * 2); ctx.fill();
    } else if (p.k === "entrance") {
      const base = [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]].map(([a, b]) => { const r = rotZ(p.yaw, a, b); return [x + r[0], y + r[1]]; });
      poly(base.map(([a, b]) => P(a, b, z + 0.2)), "#5a6268");
      for (const zz of [1.2, 2.6]) poly(base.map(([a, b]) => P(a, b, z + zz)), zz > 2 ? COL.entrance : "#c46f1f", "rgba(0,0,0,.3)");
      const lab = P(x, y, z + 4);
      ctx.fillStyle = "#fff"; ctx.font = `700 ${Math.max(9, k * 1.2)}px 'Barlow Semi Condensed', sans-serif`; ctx.textAlign = "center"; ctx.fillText("IN", lab[0], lab[1]); ctx.textAlign = "left";
    }
  }
  for (const t of tubes) drawTube(t);
  // wires hang between the pole top and each light
  for (const w of prims.filter((p) => p.k === "wire")) {
    const a = [m(w.from.x), m(w.from.y), m(w.from.z) + 7.6];
    const b = w.to.k === "light" ? (() => { const r = rotZ(w.to.yaw, 0, -1.73); return [m(w.to.x) + r[0], m(w.to.y) + r[1], m(w.to.z) + 9.5]; })() : [m(w.to.x), m(w.to.y), m(w.to.z) + 2.5];
    const list = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; list.push(P(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - Math.sin(Math.PI * t) * 0.8)); }
    polyline(list, COL.wire, Math.max(0.8, k * 0.12));
  }
  // 4. the street on top
  const road = prims.filter((p) => p.k === "slab" && p.mat === "road").sort((a, b) => depth(a) - depth(b));
  for (const p of road) box(p);
  return { scale: k };
}

/* ---------- top view ---------- */

export function drawTop(canvas, lay, opts = {}) {
  const { ctx, W, H } = setup(canvas);
  ctx.fillStyle = opts.background || "#151b21";
  ctx.fillRect(0, 0, W, H);
  const e = lay.extent;
  const k = Math.min((W - 40) / ((e.maxX - e.minX) / 100), (H - 40) / ((e.maxY - e.minY) / 100));
  const X = (x) => 20 + ((x - e.minX) / 100) * k + ((W - 40) - ((e.maxX - e.minX) / 100) * k) / 2;
  const Y = (y) => 20 + ((y - e.minY) / 100) * k + ((H - 40) - ((e.maxY - e.minY) / 100) * k) / 2;
  for (const p of lay.prims.filter((q) => q.k === "slab" && q.mat !== "road")) {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]) => { const r = rotZ(p.yaw, (dx * p.len) / 2, (dy * p.wid) / 2); return [X(p.x + r[0]), Y(p.y + r[1])]; });
    ctx.beginPath(); c.forEach((q, i) => (i ? ctx.lineTo(...q) : ctx.moveTo(...q))); ctx.closePath();
    ctx.fillStyle = p.mat === "service" ? COL.service[0] : COL.track[0]; ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = 1; ctx.stroke();
  }
  for (const t of lay.prims.filter((p) => p.k === "track")) {
    ctx.beginPath(); t.pts.forEach((q, i) => (i ? ctx.lineTo(X(q[0]), Y(q[1])) : ctx.moveTo(X(q[0]), Y(q[1]))));
    ctx.strokeStyle = COL.rail; ctx.lineWidth = Math.max(2, k * 1.6); ctx.stroke();
    ctx.strokeStyle = COL.sleeper; ctx.lineWidth = Math.max(1, k * 0.9); ctx.setLineDash([2, 3]); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const t of lay.prims.filter((p) => p.k === "tube")) {
    ctx.beginPath(); t.pts.forEach((q, i) => (i ? ctx.lineTo(X(q[0]), Y(q[1])) : ctx.moveTo(X(q[0]), Y(q[1]))));
    ctx.strokeStyle = "#7fd3ee"; ctx.lineWidth = Math.max(2, k * 2.2); ctx.lineCap = "round"; ctx.stroke();
  }
  for (const p of lay.prims) {
    if (p.k === "light") { ctx.fillStyle = COL.light; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), Math.max(3, k * 0.8), 0, Math.PI * 2); ctx.fill(); }
    if (p.k === "pole") { ctx.fillStyle = "#ffd27a"; ctx.fillRect(X(p.x) - 4, Y(p.y) - 4, 8, 8); }
    if (p.k === "support") { ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), Math.max(2.5, k * 0.9), 0, Math.PI * 2); ctx.stroke(); }
    if (p.k === "entrance") { ctx.fillStyle = COL.entrance; ctx.fillRect(X(p.x) - k * 1.6, Y(p.y) - k * 1.6, k * 3.2, k * 3.2); }
  }
  // scale bar
  const bar = [8, 16, 24, 32].filter((v) => v * k < W * 0.35).pop() || 8;
  ctx.strokeStyle = "#e8ecf0"; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(14, H - 12); ctx.lineTo(14 + bar * k, H - 12); ctx.stroke();
  ctx.fillStyle = "#e8ecf0"; ctx.font = "600 11px Barlow, sans-serif"; ctx.fillText(`${bar} m`, 18 + bar * k, H - 8);
}

/* ---------- cross-section ---------- */

export function drawSection(canvas, lay, opts = {}) {
  const { ctx, W, H } = setup(canvas);
  ctx.fillStyle = opts.background || "#151b21";
  ctx.fillRect(0, 0, W, H);
  const street = lay.prims.some((p) => p.mat === "road");
  const deck = lay.top / 100, thick = deck;
  const topZ = street ? deck + 10 : deck + 10.5;
  const k = Math.min((W - 60) / 24, (H - 50) / (topZ + 1));
  const X = (y) => W / 2 + y * k;        // across the corridor (m), service lane on the left
  const Z = (z) => H - 26 - z * k;
  const rect = (y0, y1, z0, z1, fill) => { ctx.fillStyle = fill; ctx.fillRect(X(y0), Z(z1), (y1 - y0) * k, (z1 - z0) * k); ctx.strokeStyle = "rgba(0,0,0,.35)"; ctx.strokeRect(X(y0), Z(z1), (y1 - y0) * k, (z1 - z0) * k); };
  const dim = (x0, x1, y, text, vertical = false) => {
    ctx.strokeStyle = "#9aa6b2"; ctx.fillStyle = "#cfd6dc"; ctx.lineWidth = 1; ctx.font = "600 11px Barlow, sans-serif";
    ctx.beginPath();
    if (vertical) { ctx.moveTo(y, x0); ctx.lineTo(y, x1); ctx.moveTo(y - 4, x0); ctx.lineTo(y + 4, x0); ctx.moveTo(y - 4, x1); ctx.lineTo(y + 4, x1); ctx.stroke(); ctx.fillText(text, y + 6, (x0 + x1) / 2 + 4); }
    else { ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.moveTo(x0, y - 4); ctx.lineTo(x0, y + 4); ctx.moveTo(x1, y - 4); ctx.lineTo(x1, y + 4); ctx.stroke(); ctx.textAlign = "center"; ctx.fillText(text, (x0 + x1) / 2, y - 5); ctx.textAlign = "left"; }
  };
  // the ground line
  ctx.fillStyle = "#2a3138"; ctx.fillRect(0, Z(0), W, H - Z(0));
  // foundations: service lane (-12..-4), track lanes (-4..4) and (4..12)
  rect(-12, -4, 0, thick, COL.service[1]);
  rect(-4, 4, 0, thick, COL.track[1]);
  rect(4, 12, 0, thick, COL.track[1]);
  // trains on both tracks (a locomotive's outline: about 4 m wide, 5 m tall)
  for (const c of [0, 8]) {
    ctx.fillStyle = "rgba(229,83,61,.85)";
    ctx.fillRect(X(c - 1.9), Z(deck + 5.2), 3.8 * k, 5 * k);
    ctx.fillStyle = COL.rail; ctx.fillRect(X(c - 1), Z(deck + 0.3), 2 * k, 0.3 * k);
  }
  // hypertube on its support, light and pole
  const tz = deck + 3;
  if (lay.prims.some((p) => p.k === "tube")) {
    ctx.fillStyle = "#9aa2a8"; ctx.fillRect(X(-10) - 2, Z(tz), 4, (tz - deck) * k);
    ctx.beginPath(); ctx.arc(X(-10), Z(tz), 1.3 * k, 0, Math.PI * 2); ctx.fillStyle = COL.tube; ctx.fill(); ctx.strokeStyle = COL.tubeEdge; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = "#cfd6dc"; ctx.font = "600 11px Barlow, sans-serif"; ctx.fillText("hypertube", X(-10) - 26, Z(tz) - 1.5 * k - 4);
  }
  if (lay.prims.some((p) => p.k === "light")) {
    ctx.strokeStyle = COL.pole; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(X(-5), Z(deck)); ctx.lineTo(X(-5), Z(deck + 9.5)); ctx.lineTo(X(-3.3), Z(deck + 9.4)); ctx.stroke();
    ctx.fillStyle = COL.light; ctx.beginPath(); ctx.arc(X(-3.3), Z(deck + 9.2), 4, 0, Math.PI * 2); ctx.fill();
  }
  if (lay.prims.some((p) => p.k === "pole")) {
    ctx.strokeStyle = "#b8bfc5"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(X(-11.2), Z(deck)); ctx.lineTo(X(-11.2), Z(deck + 7.6)); ctx.stroke();
  }
  // the street
  if (street) {
    const z0 = deck + 9;
    rect(-12, 12, z0, z0 + 1, COL.road[0]);
    ctx.setLineDash([8, 6]); ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.beginPath(); ctx.moveTo(X(-12), Z(z0 + 1) - 1); ctx.lineTo(X(12), Z(z0 + 1) - 1); ctx.stroke(); ctx.setLineDash([]);
    dim(Z(deck), Z(z0), X(12) + 14, "9 m clear", true);
    ctx.fillStyle = "#cfd6dc"; ctx.font = "600 11px Barlow, sans-serif"; ctx.fillText("street (asphalt)", X(-1), Z(z0 + 1) - 6);
  }
  // measurements
  dim(X(-12), X(-4), Z(0) + 16, "8 m");
  dim(X(-4), X(4), Z(0) + 16, "8 m");
  dim(X(4), X(12), Z(0) + 16, "8 m");
  dim(Z(0), Z(deck), X(-12) - 14, `${thick} m`, true);
  ctx.fillStyle = "#cfd6dc"; ctx.font = "600 11px Barlow, sans-serif";
  ctx.fillText("service lane", X(-11.5), Z(deck) + 14);
  ctx.fillText("track", X(-1.3), Z(deck) + 14);
  ctx.fillText("track", X(6.7), Z(deck) + 14);
}
