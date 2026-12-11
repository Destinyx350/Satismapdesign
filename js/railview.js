// Draws railways the way rail guides draw them: every track a coloured band
// with rails, each signal block its own colour, junctions green, path signals
// (P, yellow) where trains enter a junction and block signals (B, orange)
// where they leave it and along the line. Trains run on the right.
import { RAIL } from "./rail.js";

const BLOCK_COLOURS = ["#e5533d", "#f28c28", "#f2c230", "#9ad14f", "#3ec1d3", "#3d7cff", "#9b6dff", "#e056c9", "#d9774a", "#5ad19a", "#c9a0ff", "#ff8fa3"];
export const JUNCTION_GREEN = "#3ddc47";
// "direction" colouring: towards the hub (loaded) warm, away from it (empty) cool; each extra pair a shade lighter
const DIR_COLOURS = { in: ["#ff9f43", "#ffb86b", "#ffcf96", "#ffe0b8"], out: ["#4aa3ff", "#77baff", "#a3d0ff", "#c6e2ff"] };
export function laneColour(inbound, pair) {
  const list = inbound ? DIR_COLOURS.in : DIR_COLOURS.out;
  return list[Math.min(pair, list.length - 1)];
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const add = (p, v, k = 1) => ({ x: p.x + v.x * k, y: p.y + v.y * k });
const unit = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1; return { x: dx / L, y: dy / L }; };
const right = (u) => ({ x: -u.y, y: u.x }); // the right-hand side of travel along u (screen y points down)

/** Sizes in pixels for a map scale (pixels per metre). */
export function railScale(z) {
  const ds = clamp(RAIL.pairGap * z, 2.4, 11);           // between the two tracks of a pair
  const bw = clamp(ds * 0.72, 1.8, 7.5);                  // width of one track band
  return { ds, bw, pair: ds * 2.3, detail: ds >= 6.5 ? 2 : ds >= 3.6 ? 1 : 0, z };
}

function blockColour(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return BLOCK_COLOURS[Math.abs(h) % BLOCK_COLOURS.length];
}

/** One track along a polyline: band, rails, sleepers. */
function track(ctx, pts, colour, S) {
  const path = () => { ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); };
  ctx.lineCap = "butt";
  ctx.lineJoin = "round";
  path(); ctx.strokeStyle = "rgba(12,16,20,.85)"; ctx.lineWidth = S.bw + 1.6; ctx.stroke();
  path(); ctx.strokeStyle = colour; ctx.lineWidth = S.bw; ctx.stroke();
  if (S.detail >= 2) {
    // two rails: draw the band edge darker, then refill the middle
    path(); ctx.strokeStyle = "rgba(10,14,18,.9)"; ctx.lineWidth = S.bw * 0.62; ctx.stroke();
    path(); ctx.strokeStyle = colour; ctx.lineWidth = S.bw * 0.38; ctx.stroke();
  }
}

/** A cubic curve as points (for tracks inside junctions). */
function bezier(p0, c1, c2, p1, steps = 14) {
  const out = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, m = 1 - t;
    out.push({
      x: m * m * m * p0.x + 3 * m * m * t * c1.x + 3 * m * t * t * c2.x + t * t * t * p1.x,
      y: m * m * m * p0.y + 3 * m * m * t * c1.y + 3 * m * t * t * c2.y + t * t * t * p1.y,
    });
  }
  return out;
}

/** Small arrow along a track showing the running direction. */
function arrow(ctx, p, u, size) {
  const n = right(u);
  ctx.beginPath();
  ctx.moveTo(p.x + u.x * size, p.y + u.y * size);
  ctx.lineTo(p.x - u.x * size * 0.6 + n.x * size * 0.7, p.y - u.y * size * 0.6 + n.y * size * 0.7);
  ctx.lineTo(p.x - u.x * size * 0.6 - n.x * size * 0.7, p.y - u.y * size * 0.6 - n.y * size * 0.7);
  ctx.closePath();
  ctx.fillStyle = "rgba(255,255,255,.92)";
  ctx.fill();
}

/** Signal badge: P (path, yellow circle) or B (block, orange square). */
export function signal(ctx, p, kind, S) {
  const r = S.detail >= 2 ? 6.5 : 4.2;
  ctx.beginPath();
  if (kind === "P") ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  else { const k = r * 0.9; ctx.moveTo(p.x - k + 2, p.y - k); ctx.arcTo(p.x + k, p.y - k, p.x + k, p.y + k, 2); ctx.arcTo(p.x + k, p.y + k, p.x - k, p.y + k, 2); ctx.arcTo(p.x - k, p.y + k, p.x - k, p.y - k, 2); ctx.arcTo(p.x - k, p.y - k, p.x + k, p.y - k, 2); ctx.closePath(); }
  ctx.fillStyle = kind === "P" ? "#ffe14a" : "#e8742a";
  ctx.fill();
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = "#2a1a00";
  ctx.stroke();
  if (S.detail >= 2) {
    ctx.fillStyle = kind === "P" ? "#2a1a00" : "#fff";
    ctx.font = "800 8.5px 'Barlow Semi Condensed', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(kind, p.x, p.y + 3);
    ctx.textAlign = "left";
  }
}

/* ---------- polylines: trim, offset, measure, sample ---------- */

function polyLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return L;
}

/** The part of a polyline from distance d0 to d1 along it. */
function slice(pts, d0, d1) {
  const out = [];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L === 0) continue;
    const s = acc, e = acc + L;
    if (e >= d0 && s <= d1) {
      const t0 = Math.max(0, (d0 - s) / L), t1 = Math.min(1, (d1 - s) / L);
      const p0 = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
      const p1 = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
      if (!out.length) out.push(p0);
      out.push(p1);
    }
    acc = e;
  }
  return out;
}

/** A polyline shifted sideways by o pixels (positive: to the right of travel). */
function offset(pts, o) {
  if (pts.length < 2) return pts;
  const seg = [];
  for (let i = 1; i < pts.length; i++) seg.push(right(unit(pts[i - 1], pts[i])));
  return pts.map((p, i) => {
    const a = seg[Math.max(0, i - 1)], b = seg[Math.min(seg.length - 1, i)];
    let nx = a.x + b.x, ny = a.y + b.y;
    const L = Math.hypot(nx, ny) || 1;
    nx /= L; ny /= L;
    const cos = Math.max(0.5, nx * b.x + ny * b.y); // keep sharp corners from spiking
    return { x: p.x + (nx * o) / cos, y: p.y + (ny * o) / cos };
  });
}

/** Point and direction at distance d along a polyline. */
export function pointAt(pts, d) {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + L >= d || i === pts.length - 1) {
      const t = L ? Math.max(0, Math.min(1, (d - acc) / L)) : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dir: unit(a, b) };
    }
    acc += L;
  }
  return { ...pts[0], dir: { x: 1, y: 0 } };
}

/**
 * A stretch of line between two junctions: `pairs` track pairs, each a track
 * per direction, cut into signal blocks. Follows `path` (screen points), or
 * a straight line from A to B. ra and rb keep each end free for a junction.
 */
export function drawLine(ctx, A, B, opt, S) {
  return drawPath(ctx, opt.path || [A, B], opt, S);
}

export function drawPath(ctx, path, opt, S) {
  const total = polyLength(path);
  const L = total - opt.ra - opt.rb;
  if (L <= 2) return [];
  const centre = slice(path, opt.ra, total - opt.rb);
  const back = [...centre].reverse();
  const lanes = [];
  const pairs = opt.pairs;
  if (opt.single) lanes.push({ pts: centre, sign: 0, p: 0 });
  else for (let p = 0; p < pairs; p++) {
    const o = S.ds / 2 + p * S.pair;
    lanes.push({ pts: offset(centre, o), sign: 1, p });  // A to B, on the right
    lanes.push({ pts: offset(back, o), sign: -1, p });   // B to A, on its own right
  }
  for (const ln of lanes) {
    ln.length = polyLength(ln.pts);
    ln.inbound = opt.inboundSign != null ? ln.sign === opt.inboundSign : null;
  }
  const blocks = Math.max(1, Math.min(opt.blocks || 1, Math.floor(L / 18)));
  const byDirection = opt.colourMode === "direction" && !opt.single;
  for (const ln of lanes) {
    for (let k = 0; k < blocks; k++) {
      const colour = opt.colour || (byDirection ? laneColour(ln.inbound, ln.p) : blockColour(`${opt.key}:${ln.sign}:${ln.p}:${k}`));
      track(ctx, slice(ln.pts, (ln.length * k) / blocks, (ln.length * (k + 1)) / blocks), colour, S);
    }
    if (byDirection && blocks > 1 && S.detail >= 1) {
      // block boundaries as dark ticks across the track
      for (let k = 1; k < blocks; k++) {
        const q = pointAt(ln.pts, (ln.length * k) / blocks), n = right(q.dir), h = S.bw / 2 + 1;
        ctx.beginPath(); ctx.moveTo(q.x - n.x * h, q.y - n.y * h); ctx.lineTo(q.x + n.x * h, q.y + n.y * h);
        ctx.strokeStyle = "rgba(10,14,18,.95)"; ctx.lineWidth = 1.6; ctx.stroke();
      }
    }
    if (S.detail >= 1 && !opt.single) {
      const every = S.detail >= 2 ? 110 : 160;
      for (let d = every / 2; d < ln.length - 10; d += every) {
        const q = pointAt(ln.pts, d);
        arrow(ctx, add(q, right(q.dir), S.bw / 2 + 5), q.dir, S.detail >= 2 ? 4.5 : 3.2);
      }
    }
  }
  // block signals at every block boundary, beside the track on its right
  if (S.detail >= 1 && !opt.single && blocks > 1 && (S.detail >= 2 || pairs <= 2)) {
    for (const ln of lanes) for (let k = 1; k < blocks; k++) {
      const q = pointAt(ln.pts, (ln.length * k) / blocks);
      signal(ctx, add(q, right(q.dir), S.bw / 2 + (S.detail >= 2 ? 8 : 5)), "B", S);
    }
  }
  return lanes;
}

/**
 * Trains moving along the lanes of a line. Loaded trains run towards the hub.
 * Trains on one track keep at least one signal block plus a train length
 * apart (opt.blockLength, m), so two trains are never in the same block and
 * can never touch; each train is drawn no wider than its own track.
 */
export function drawTrains(ctx, lanes, opt, S, t) {
  if (!lanes.length || !opt.tph) return;
  const timeScale = 7;                              // sped up so you can watch it
  const speed = RAIL.speed * S.z * timeScale;       // px per second
  const perLane = opt.tph / Math.max(1, lanes.filter((l) => l.sign !== -1).length);
  const len = Math.max(5, opt.trainLen * S.z);
  // real spacing from the timetable, never less than the block rule (and never touching on screen)
  const blockRule = ((opt.blockLength || RAIL.minBlock) + opt.trainLen) * S.z;
  const spacing = Math.max(blockRule, RAIL.speed * S.z * (3600 / Math.max(1, perLane)), len * 2 + 8);
  const width = Math.max(1.4, Math.min(S.bw + 0.4, S.ds * 0.75));
  const line = (pts, colour, w) => { ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.strokeStyle = colour; ctx.lineWidth = w; ctx.stroke(); };
  for (const ln of lanes) {
    const loaded = ln.inbound != null ? ln.inbound : (ln.sign === -1) === (opt.loadedTowards === "A");
    const off = (t * speed + ln.p * spacing * 0.37 + (ln.sign > 0 ? 0 : spacing / 2)) % spacing;
    for (let d = off; d < ln.length - len; d += spacing) {
      const body = slice(ln.pts, d, d + len);
      if (body.length < 2) continue;
      ctx.lineCap = "round";
      line(body, "rgba(10,14,18,.95)", width + 1.6);
      line(body, loaded ? "#ffd27a" : "#e8eef5", width);
      if (len > 12) { // locomotives at both ends
        const k = Math.min(5, len * 0.22);
        line(slice(ln.pts, d, d + k), "#e5533d", width);
        line(slice(ln.pts, d + len - k, d + len), "#e5533d", width);
      }
      ctx.lineCap = "butt";
    }
  }
}

/** A direction label beside the middle of a lane: "→ HUB" or "→ A, B". */
export function laneLabel(ctx, ln, text, S, colour) {
  if (S.detail < 1 || ln.length < 120) return;
  // the two directions label at different points, so the labels never sit on top of each other
  const q = pointAt(ln.pts, ln.length * (ln.inbound ? 0.33 : 0.67) + ln.p * 18);
  const n = right(q.dir);
  const p = add(q, n, S.bw / 2 + (S.detail >= 2 ? 14 : 10));
  ctx.font = "700 10.5px 'Barlow Semi Condensed', sans-serif";
  const w = ctx.measureText(text).width + 8;
  ctx.fillStyle = "rgba(15,20,24,.88)";
  ctx.fillRect(p.x - w / 2, p.y - 7, w, 14);
  ctx.fillStyle = colour;
  ctx.textAlign = "center";
  ctx.fillText(text, p.x, p.y + 4);
  ctx.textAlign = "left";
}

/** Radius in pixels kept free for a junction's curves. */
export function junctionRadius(legs, maxPairs, S, kind = "") {
  const width = S.ds / 2 + (maxPairs - 1) * S.pair + S.bw;
  if (kind === "yard") return Math.max(70 * S.z, width * 1.3, 14);
  return Math.max(RAIL.junctionRadius * S.z, width * (legs >= RAIL.roundaboutLegs ? 2.6 : 2.1), 9);
}

/**
 * A junction at J. legs: [{ u (outward unit), pairs }], in the order of the
 * rail design's legInfo. opt.conn: [{ from, fromPair, to, toPair }] (leg
 * indices); opt.kind "roundabout" draws a one-way ring, "yard" a station yard.
 */
export function drawJunction(ctx, J, legs, R, S, opt = {}) {
  const pts = (leg, p, inbound) => {
    const n = right(leg.u), o = S.ds / 2 + p * S.pair;
    return add(add(J, leg.u, R), n, inbound ? -o : o);
  };
  const green = opt.colour || JUNCTION_GREEN;
  const signals = [];
  const sigIn = (leg, p) => signals.push([add(pts(leg, p, true), right({ x: -leg.u.x, y: -leg.u.y }), S.bw / 2 + 7), "P"]);
  const sigOut = (leg, p) => signals.push([add(pts(leg, p, false), right(leg.u), S.bw / 2 + 7), "B"]);
  if (opt.kind === "roundabout") {
    // ring, one way: anticlockwise on the map, so trains keep right
    const Rr = R * 0.58;
    const ring = [];
    for (let k = 0; k <= 48; k++) { const a = (k / 48) * Math.PI * 2; ring.push({ x: J.x + Math.cos(a) * Rr, y: J.y + Math.sin(a) * Rr }); }
    const delta = Math.min(0.5, (Math.PI / legs.length) * 0.6);
    const tan = (a) => ({ x: Math.sin(a), y: -Math.cos(a) }); // direction of travel on the ring at angle a
    for (const leg of legs) {
      const th = Math.atan2(leg.u.y, leg.u.x);
      const am = th - delta, as = th + delta;
      const Pm = { x: J.x + Math.cos(am) * Rr, y: J.y + Math.sin(am) * Rr };
      const Ps = { x: J.x + Math.cos(as) * Rr, y: J.y + Math.sin(as) * Rr };
      const E = pts(leg, 0, true), X = pts(leg, 0, false);
      track(ctx, bezier(E, add(E, leg.u, -R * 0.35), add(Pm, tan(am), -Rr * 0.45), Pm), green, S);
      track(ctx, bezier(Ps, add(Ps, tan(as), Rr * 0.45), add(X, leg.u, -R * 0.35), X), green, S);
      sigIn(leg, 0); sigOut(leg, 0);
    }
    track(ctx, ring, green, S);
    if (S.detail >= 1) for (const leg of legs) { const a = Math.atan2(leg.u.y, leg.u.x) + Math.PI / legs.length; arrow(ctx, { x: J.x + Math.cos(a) * Rr, y: J.y + Math.sin(a) * Rr }, tan(a), 3.5); }
  } else if (opt.kind === "yard") {
    // the hub: every line runs straight into a yard of stations
    const Ry = R * 0.8;
    for (const leg of legs) {
      if (leg.role === "yard") continue;
      for (let p = 0; p < leg.pairs; p++) {
        for (const inbound of [true, false]) {
          const a = pts(leg, p, inbound);
          const b = add(J, { x: a.x - J.x, y: a.y - J.y }, Ry / R);
          track(ctx, [a, b], green, S);
        }
        sigIn(leg, p); sigOut(leg, p);
      }
    }
    ctx.beginPath(); ctx.arc(J.x, J.y, Ry, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(20,24,30,.94)"; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "#ffb547"; ctx.stroke();
    // platforms: short parallel tracks
    const rows = Math.max(3, Math.min(12, opt.stations || 6));
    for (let k = 0; k < rows; k++) {
      const y = J.y - Ry * 0.62 + (k * (Ry * 1.24)) / (rows - 1);
      const half = Math.sqrt(Math.max(0, Ry * Ry * 0.8 - (y - J.y) ** 2));
      ctx.fillStyle = k % 2 ? "#e5533d" : "#ffb547";
      ctx.fillRect(J.x - half * 0.8, y - Math.max(1, S.bw * 0.35), half * 1.6, Math.max(2, S.bw * 0.7));
    }
  } else {
    for (const c of opt.conn || []) {
      const a = legs[c.from], b = legs[c.to];
      if (!a || !b) continue;
      const E = pts(a, c.fromPair, true), X = pts(b, c.toPair, false);
      track(ctx, bezier(E, add(E, a.u, -R * 0.62), add(X, b.u, -R * 0.62), X), green, S);
    }
    const seenIn = new Set(), seenOut = new Set();
    for (const c of opt.conn || []) {
      if (!seenIn.has(`${c.from}:${c.fromPair}`)) { seenIn.add(`${c.from}:${c.fromPair}`); sigIn(legs[c.from], c.fromPair); }
      if (!seenOut.has(`${c.to}:${c.toPair}`)) { seenOut.add(`${c.to}:${c.toPair}`); sigOut(legs[c.to], c.toPair); }
    }
  }
  if (S.detail >= 1 && opt.signals !== false) for (const [p, k] of signals) signal(ctx, p, k, S);
}

/** A station at the end of a leg: the pair merges into one platform track. */
export function drawStation(ctx, J, leg, R, S, opt) {
  const u = leg.u, n = right(u);
  const o = S.ds / 2;
  const startOut = add(add(J, u, R), n, o), startIn = add(add(J, u, R), n, -o);
  const merge = add(J, u, R + Math.max(8, S.ds * 2.2));
  const end = add(merge, u, Math.max(16, opt.length * S.z));
  const col = opt.colour || "#9aa6b2";
  track(ctx, bezier(startOut, add(startOut, u, S.ds), add(merge, u, -S.ds), merge), col, S);
  track(ctx, bezier(merge, add(merge, u, -S.ds), add(startIn, u, S.ds), startIn), col, S);
  track(ctx, [merge, end], col, S);
  // the station building and platforms beside the track
  const w = Math.max(4, S.bw * 1.6);
  const side = add(n, { x: 0, y: 0 }, 1);
  ctx.save();
  ctx.translate(merge.x, merge.y);
  ctx.rotate(Math.atan2(u.y, u.x));
  const len = Math.hypot(end.x - merge.x, end.y - merge.y);
  ctx.fillStyle = "rgba(20,24,30,.92)";
  ctx.fillRect(0, S.bw / 2 + 1, len, w + 2);
  const pl = Math.max(1, opt.platforms + 1);
  for (let k = 0; k < pl; k++) {
    ctx.fillStyle = k === 0 ? "#ffb547" : opt.fluid?.[k - 1] ? "#00b4d8" : "#e5533d";
    ctx.fillRect((len * k) / pl + 1, S.bw / 2 + 2, len / pl - 2, w);
  }
  ctx.restore();
  // waiting bays beside the approach
  if (opt.bays && S.detail >= 1) for (let b = 1; b <= opt.bays; b++) {
    const s0 = add(add(J, u, R + 4), n, -(o + b * S.pair * 0.9)), s1 = add(s0, u, Math.max(14, (opt.length * 0.8) * S.z));
    track(ctx, [s0, s1], "#7f8b96", S);
  }
  if (S.detail >= 1) {
    signal(ctx, add(startIn, n, -(S.bw / 2 + 7)), "B", S);
    signal(ctx, add(add(J, u, R - 2), n, o + S.bw / 2 + 7), "P", S);
  }
  void side;
  return { end, merge };
}

/** Directions of the legs at a junction, plus a free direction for its station track. */
export function legDirections(J, others) {
  const us = others.map((p) => unit(J, p));
  if (!us.length) return { legs: [], station: { x: 0, y: -1 } };
  const angs = us.map((u) => Math.atan2(u.y, u.x)).sort((a, b) => a - b);
  let best = 0, at = angs[0] + Math.PI;
  for (let i = 0; i < angs.length; i++) {
    const a = angs[i], b = i + 1 < angs.length ? angs[i + 1] : angs[0] + Math.PI * 2;
    if (b - a > best) { best = b - a; at = (a + b) / 2; }
  }
  return { legs: us, station: { x: Math.cos(at), y: Math.sin(at) } };
}
