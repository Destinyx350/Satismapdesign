// Rail design: turns a rail network (a tree of track between the hub and the
// train outposts) into something buildable the way experienced players build
// it: double track with right-hand running, an interchange at every split
// (T junction, crossing or roundabout), path signals in front of every
// junction, block signals behind it and along the line so several trains can
// follow each other, extra track pairs where one pair can't carry the
// traffic, and waiting bays in front of busy stations.

export const RAIL = {
  speed: 25,          // m/s, average including slowing for junctions
  vehicle: 16,        // m per locomotive or freight car
  pairGap: 12,        // m between the two tracks of a pair (centre to centre)
  minBlock: 200,      // m, shortest block on open line
  safety: 10,         // s of margin between two trains
  maxUse: 0.7,        // plan each track to at most 70% of its capacity
  junctionRadius: 60, // m, radius of the curves inside a junction
  roundaboutLegs: 5,  // this many legs or more: a roundabout instead of an interchange
};

/** Length of a train: two locomotives and its cars, plus coupling slack. */
export function trainLength(cars) {
  return (cars + 2) * RAIL.vehicle + 4;
}

/**
 * Capacity of one track for one direction: trains an hour that can follow
 * each other through blocks of `blockLen` metres.
 */
export function trackCapacity(blockLen, trainLen) {
  const headway = (blockLen + trainLen) / RAIL.speed + RAIL.safety; // s between two trains
  return { headway, perHour: 3600 / headway };
}

/** Shape of a junction with this many legs. */
export function junctionKind(legs) {
  if (legs <= 2) return "end";
  if (legs >= RAIL.roundaboutLegs) return "roundabout";
  return legs === 3 ? "T" : "cross";
}

/**
 * Design the network.
 * @param pts   points: pts[0] is the hub, the rest are train outposts (with
 *              trains, trip in s, platforms[])
 * @param parent parent index of each point in the spanning tree (-1 for the hub)
 * @param terrain factor from straight distance to track length
 * @returns { edges, junctions, totals }
 */
export function designRail(pts, parent, terrain = 1.2, routes = []) {
  const n = pts.length;
  const kids = Array.from({ length: n }, () => []);
  for (let i = 1; i < n; i++) kids[parent[i]].push(i);
  // outposts at or beyond each point
  const beyond = (i) => { const out = []; const st = [i]; while (st.length) { const k = st.pop(); if (k > 0) out.push(k); st.push(...kids[k]); } return out; };

  const edges = [];
  for (let i = 1; i < n; i++) {
    const a = pts[parent[i]], b = pts[i];
    const route = routes[i];
    const length = route?.length ?? Math.hypot(a.x - b.x, a.y - b.y) * terrain;
    const users = beyond(i).map((k) => pts[k]);
    // each train passes once each way per round trip
    const tph = users.reduce((s, o) => s + (o.trains || 0) * (3600 / (o.trip || 3600)), 0);
    const tLen = Math.max(...users.map((o) => trainLength(o.platforms?.length || 1)));
    const blockLen = Math.max(RAIL.minBlock, Math.ceil((tLen * 1.25) / 10) * 10);
    const cap = trackCapacity(blockLen, tLen);
    const tracks = Math.max(1, Math.ceil(tph / (cap.perHour * RAIL.maxUse)));
    const blocks = Math.max(1, Math.floor(length / blockLen));
    edges.push({
      a, b, from: parent[i], to: i, length,
      path: route?.points || [{ x: a.x, y: a.y }, { x: b.x, y: b.y }],  // the track's course in metres
      bridge: route?.water || 0,     // metres over water
      grade: route?.grade || 0,      // steepest slope on the way
      rise: route?.rise || 0,
      trainsPerHour: tph,            // each direction
      trainLength: tLen,
      blockLength: blockLen,
      headway: cap.headway,
      capacity: cap.perHour * tracks,
      use: tph / (cap.perHour * tracks),
      tracks,                        // track pairs side by side
      blocks,                        // blocks along the line, per track
      blockSignals: (blocks - 1) * 2 * tracks,
      outposts: users.map((o) => o.id),
    });
  }

  // junctions: every point where track splits, plus the stations at the ends
  const edgeAt = Array.from({ length: n }, () => []);
  edges.forEach((e, k) => { edgeAt[e.from].push(k); edgeAt[e.to].push(k); });
  const junctions = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const R = RAIL.junctionRadius;
    // legs in a fixed order: the line towards the hub, the lines further out, then the station (or the hub's yard)
    const parentEdge = edgeAt[i].find((k) => edges[k].to === i);
    const childEdges = edgeAt[i].filter((k) => edges[k].from === i);
    const legs = [];
    if (parentEdge !== undefined) legs.push({ edge: parentEdge, role: "parent", pairs: edges[parentEdge].tracks });
    for (const k of childEdges) legs.push({ edge: k, role: "child", pairs: edges[k].tracks });
    legs.push({ edge: null, role: i === 0 ? "yard" : "station", pairs: 1 });
    const allSingle = legs.every((l) => l.pairs === 1);
    const kind = i === 0 ? "yard" : allSingle ? junctionKind(legs.length) : "split";
    // which way in joins which way out (leg, pair) -> (leg, pair), both directions
    const conn = [];
    const both = (a, pa, b, pb) => { conn.push({ from: a, fromPair: pa, to: b, toPair: pb }, { from: b, fromPair: pb, to: a, toPair: pa }); };
    if (kind === "yard") {
      legs.forEach((l, li) => { if (l.role === "child") for (let q = 0; q < l.pairs; q++) both(li, q, legs.length - 1, 0); });
    } else if (kind === "split") {
      // each track pair from the hub carries on to one branch; the outermost pair also serves the station
      const P = legs[0].pairs;
      let off = 0;
      legs.forEach((l, li) => {
        if (l.role !== "child") return;
        for (let q = 0; q < l.pairs; q++) both(0, Math.min(off + q, P - 1), li, q);
        off += l.pairs;
      });
      both(0, P - 1, legs.length - 1, 0);
    } else if (kind !== "roundabout") {
      // a full interchange, as in rail guides: every way in to every other way out
      for (let a = 0; a < legs.length; a++) for (let b = 0; b < legs.length; b++) if (a !== b) conn.push({ from: a, fromPair: 0, to: b, toPair: 0 });
    }
    const lanesIn = legs.reduce((s, l) => s + l.pairs, 0);
    const station = i === 0 ? { hub: true, stations: n - 1 } : {
      trains: p.trains || 0,
      platforms: p.platforms?.length || 0,
      // a train waiting for a busy station needs a bay off the main line
      bays: Math.min(4, Math.max(0, (p.trains || 0) - 1)),
    };
    let track, pathSignals, blockSignals;
    if (kind === "roundabout") {
      track = 2 * Math.PI * R * 0.6 + legs.length * 2 * R;
      pathSignals = lanesIn + legs.length;
      blockSignals = lanesIn + legs.length;
    } else {
      const curves = kind === "yard" ? conn.length : conn.length;
      track = curves * (Math.PI / 2) * R;
      pathSignals = lanesIn;
      blockSignals = lanesIn;
    }
    // waiting bays: one track each, a path signal in, a block signal out
    if (station.bays) { track += station.bays * (trainLength(station.platforms) + 2 * R); pathSignals += station.bays; blockSignals += station.bays; }
    junctions.push({ at: { x: p.x, y: p.y }, point: i, id: i === 0 ? "hub" : p.id, legs: legs.length, legInfo: legs, conn, kind, edges: edgeAt[i], station, track, pathSignals, blockSignals });
  }

  placeStations(junctions, edges);

  const lineTrack = edges.reduce((s, e) => s + e.length * 2 * e.tracks, 0);
  const junctionTrack = junctions.reduce((s, j) => s + j.track, 0);
  const totals = {
    route: edges.reduce((s, e) => s + e.length, 0),
    track: lineTrack + junctionTrack,
    lineTrack,
    junctionTrack,
    pathSignals: junctions.reduce((s, j) => s + j.pathSignals, 0),
    blockSignals: edges.reduce((s, e) => s + e.blockSignals, 0) + junctions.reduce((s, j) => s + j.blockSignals, 0),
    extraPairs: edges.reduce((s, e) => s + e.tracks - 1, 0),
    busiest: edges.reduce((m, e) => Math.max(m, e.use), 0),
    bays: junctions.reduce((s, j) => s + (j.station.bays || 0), 0),
    bridges: edges.reduce((s, e) => s + e.bridge, 0),
    routed: routes.some(Boolean),
    kinds: junctions.reduce((m, j) => ((m[j.kind] = (m[j.kind] || 0) + 1), m), {}),
  };
  return { edges, junctions, totals };
}

/**
 * Signals and track for one point-to-point train route (factory mode).
 * One train: a single track, no signals. Several trains: double track with
 * block signals, and path signals where the line meets each station.
 */
export function routeRail(distance, trains, cars, terrain = 1.2) {
  const length = distance * terrain;
  if (trains <= 1) return { tracks: 0, length, track: length, blockSignals: 0, pathSignals: 0, blockLength: 0, blocks: 1 };
  const tLen = trainLength(cars);
  const blockLength = Math.max(RAIL.minBlock, Math.ceil((tLen * 1.25) / 10) * 10);
  const blocks = Math.max(1, Math.floor(length / blockLength));
  return { tracks: 1, length, track: length * 2 + 4 * RAIL.junctionRadius, blockSignals: (blocks - 1) * 2 + 4, pathSignals: 4, blockLength, blocks };
}

/** Distance from point p to segment ab. */
function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

/** Length of a station as drawn: switches, waiting bays, platforms and the turning loop (m). */
export function stationLength(platforms, bays) {
  const t = trainLength(platforms || 1);
  return RAIL.junctionRadius + 10 + 34 * 2 + (bays ? t + 34 : 0) + t + 40;
}

/**
 * Turn each station so it lies clear of every track: try 24 directions, skip
 * those close to the junction's own lines, and keep the one whose whole length
 * stays farthest from other lines and from stations already placed. Sets
 * junction.stationDir (a unit vector in map metres).
 */
function placeStations(junctions, edges) {
  const placed = [];   // station centre lines already chosen: [a, b]
  const order = junctions.filter((j) => !j.station.hub).sort((a, b) => (b.station.platforms || 0) - (a.station.platforms || 0));
  for (const j of order) {
    const at = j.at;
    const len = stationLength(j.station.platforms, j.station.bays);
    const reach = len + 80;
    // directions of the junction's own lines as they leave it
    const own = j.edges.map((k) => {
      const e = edges[k];
      const path = e.path;
      const q = e.from === j.point ? path[Math.min(1, path.length - 1)] : path[Math.max(0, path.length - 2)];
      const d = Math.hypot(q.x - at.x, q.y - at.y) || 1;
      return { x: (q.x - at.x) / d, y: (q.y - at.y) / d };
    });
    // every segment of every line near this junction
    const segs = [];
    for (const e of edges) {
      const xs = e.path.map((q) => q.x), ys = e.path.map((q) => q.y);
      if (Math.min(...xs) > at.x + reach || Math.max(...xs) < at.x - reach || Math.min(...ys) > at.y + reach || Math.max(...ys) < at.y - reach) continue;
      for (let i = 1; i < e.path.length; i++) segs.push([e.path[i - 1], e.path[i]]);
    }
    for (const [a, b] of placed) segs.push([a, b]);
    let best = null;
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2;
      const u = { x: Math.cos(ang), y: Math.sin(ang) };
      const gap = Math.min(...own.map((v) => Math.acos(Math.max(-1, Math.min(1, u.x * v.x + u.y * v.y)))), Math.PI);
      if (gap < (40 * Math.PI) / 180) continue;
      let clear = Infinity;
      for (let s0 = RAIL.junctionRadius + 20; s0 <= len; s0 += 15) {
        const p = { x: at.x + u.x * s0, y: at.y + u.y * s0 };
        for (const [a, b] of segs) clear = Math.min(clear, segDist(p, a, b));
      }
      // clear of other lines first (up to 60 m counts), then the widest angle from its own lines
      const score = Math.min(clear, 60) * 10 + gap;
      if (!best || score > best.score) best = { u, score, clear };
    }
    if (!best) continue;
    j.stationDir = best.u;
    j.stationClear = Math.round(best.clear);
    placed.push([{ x: at.x + best.u.x * RAIL.junctionRadius, y: at.y + best.u.y * RAIL.junctionRadius }, { x: at.x + best.u.x * len, y: at.y + best.u.y * len }]);
  }
}
