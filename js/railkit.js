// Rail kit: prebuilt corridor pieces for railways, as real blueprints.
// Every piece is a double track on foundations with a service lane beside it
// carrying a hypertube (for the player), street lights and a power line, and
// optionally a street (asphalt deck) on top. Pieces come in many shapes:
// straights, curves to the left and right, a hypertube entrance and a thin
// bridge deck. The same description is used for the blueprint file and for
// the pictures, so the picture always matches the blueprint.
//
// Units: centimetres for blueprints, metres for pictures. The corridor runs
// along +X; the service lane is at -Y, the two tracks at 0 and +8 m.
import { Builder, DESIGNERS, placeStation } from "./blueprint.js";

export const KIT = {
  lane: 800,          // one foundation, cm
  trackLanes: [0, 800],
  serviceLane: -800,
  tubeY: -1000,       // hypertube line, inside the service lane
  lightY: -500,       // street lights, at the inner edge of the service lane
  poleY: -1120,
  tubeHeight: 300,    // hypertube support length: tube centre this far above the deck
  lightEvery: 1600,
  supportEvery: 1600,
  roadClearance: 900, // underside of the street above the deck top
};

/** Station pieces: where the station sits beside the corridor (cm). */
export const STATION = {
  trackY: 3200,       // station track: 24 m from the outer main track, clear of the 34 m wide station
  halfWidth: 1700,    // a station or platform is 34 m wide, its track down the middle
  approach: 4000,     // room at each end for the switch onto the station track (radius about 20 m)
  unit: 1600,         // one station or platform is 16 m long
  sideLanes: [1600, 2400, 3200, 4000, 4800, 5600, 6400],
  containerY: 5400,   // Industrial Storage Containers behind the platforms
};

/** Every piece in the kit. station: { platforms, cargo: "solid"|"fluid" } for the station pieces. */
export function kitPieces(station = {}) {
  const list = [];
  for (const L of [8, 16, 32, 48]) list.push({ id: `straight-${L}`, group: "Straights", name: `Straight ${L} m`, shape: "straight", length: L * 100 });
  for (const [a, R] of [[15, 9600], [30, 6400], [45, 4800], [90, 2800]]) {
    for (const dir of ["left", "right"]) list.push({ id: `curve-${a}-${dir}`, group: "Curves", name: `Curve ${a}° ${dir}`, shape: "curve", angle: a, radius: R, dir });
  }
  list.push({ id: "entrance-16", group: "Stops and bridges", name: "Hypertube entrance", shape: "straight", length: 1600, entrance: true });
  list.push({ id: "bridge-32", group: "Stops and bridges", name: "Bridge deck 32 m", shape: "straight", length: 3200, bridge: true });
  const n = Math.max(1, Math.min(8, Math.round(station.platforms || 2)));
  const fluid = station.cargo === "fluid";
  for (const mode of ["load", "unload"]) {
    list.push({
      id: `station-${mode}`, group: "Stations", shape: "station", platforms: n, fluid, load: mode === "load",
      name: `${mode === "load" ? "Loading" : "Unloading"} station, ${n} ${fluid ? "fluid " : ""}platform${n > 1 ? "s" : ""}`,
      length: 2 * STATION.approach + (n + 1) * STATION.unit,
    });
  }
  return list;
}

/** Options: { street: bool, tube: bool, lights: bool, power: bool } */
export const KIT_DEFAULTS = { street: false, tube: true, lights: true, power: true };

const rad = (d) => (d * Math.PI) / 180;
const yawQuat = (deg) => ({ x: 0, y: 0, z: Math.sin(rad(deg) / 2), w: Math.cos(rad(deg) / 2) });
const rotZ = (deg, [x, y, z]) => { const c = Math.cos(rad(deg)), s = Math.sin(rad(deg)); return [x * c - y * s, x * s + y * c, z]; };

/** Position along the piece: s along the centre line, y across it. Returns [x, y] and heading (degrees). */
function frame(def) {
  if (def.shape === "straight") {
    return { length: def.length, at: (s, y) => ({ p: [s, y], yaw: 0 }) };
  }
  const R = def.radius, sgn = def.dir === "left" ? -1 : 1, phiMax = rad(def.angle);
  return {
    length: R * phiMax,
    at: (s, y) => {
      const phi = s / R, r = R - sgn * y;
      return { p: [Math.sin(phi) * r, sgn * R - sgn * Math.cos(phi) * r], yaw: (sgn * phi * 180) / Math.PI };
    },
    radius: (y) => R - sgn * y,
    sgn,
  };
}

/** Hermite spline points for a line at offset y over the whole piece (two points; arcs use the circle tangent). */
function splineAt(def, f, y, z) {
  const a = f.at(0, y), b = f.at(f.length, y);
  if (def.shape === "straight") {
    const L = f.length;
    return [{ loc: [a.p[0], a.p[1], z], tan: [L, 0, 0] }, { loc: [b.p[0], b.p[1], z], tan: [L, 0, 0] }];
  }
  const r = f.radius(y), th = rad(def.angle);
  const T = 4 * Math.tan(th / 4) * r;
  const t0 = rotZ(a.yaw, [T, 0, 0]), t1 = rotZ(b.yaw, [T, 0, 0]);
  return [{ loc: [a.p[0], a.p[1], z], tan: t0 }, { loc: [b.p[0], b.p[1], z], tan: t1 }];
}

/** Sample a Hermite spline (for pictures). */
function sampleSpline(pts, n = 16) {
  const [A, B] = pts, out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, t2 = t * t, t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
    out.push([0, 1, 2].map((k) => h00 * A.loc[k] + h10 * A.tan[k] + h01 * B.loc[k] + h11 * B.tan[k]));
  }
  return out;
}

/**
 * Lay out one piece: the parts list used for both the picture and the blueprint.
 * Returns { prims, counts, extent, length } with prims in centimetres.
 */
export function layoutPiece(def, opts = {}) {
  const o = { ...KIT_DEFAULTS, ...opts };
  if (def.shape === "station") return layoutStation(def, o);
  const f = frame(def);
  const L = f.length;
  const thick = def.bridge ? 100 : 400;                    // foundation thickness
  const top = thick;                                        // deck top (foundations sit on the floor)
  const fTrack = def.bridge ? "Build_Foundation_8x1_01_C" : "Build_Foundation_Concrete_8x4_C";
  const fService = def.bridge ? "Build_Foundation_8x1_01_C" : "Build_Foundation_ConcretePolished_8x4_C";
  const prims = [];
  const counts = {};
  const count = (c, n = 1) => { counts[c] = (counts[c] || 0) + n; };

  // foundations: 8 m tiles along each lane. On a curve every lane gets its own count, so the
  // outer lanes get more tiles and no gap opens under a track (tiles overlap a little instead).
  const laneTiles = (y) => {
    const arc = def.shape === "curve" ? (f.radius(y) * Math.PI * def.angle) / 180 : L;
    const n = Math.max(1, def.shape === "curve" ? Math.ceil(arc / KIT.lane - 1e-9) : Math.round(arc / KIT.lane));
    return Array.from({ length: n }, (_, k) => ((k + 0.5) / n) * L);
  };
  const steps = Math.max(1, Math.round(L / KIT.lane));
  const step = L / steps;
  for (const y of [KIT.serviceLane, ...KIT.trackLanes]) {
    for (const s0 of laneTiles(y)) {
      const at = f.at(s0, y);
      const cls = y === KIT.serviceLane ? fService : fTrack;
      prims.push({ k: "slab", cls, x: at.p[0], y: at.p[1], z: thick / 2, len: def.shape === "curve" ? KIT.lane : step, wid: KIT.lane, h: thick, yaw: at.yaw, mat: y === KIT.serviceLane ? "service" : "track" });
      count(cls);
    }
  }
  // tracks
  for (const y of KIT.trackLanes) {
    const sp = splineAt(def, f, y, top);
    prims.push({ k: "track", cls: "Build_RailroadTrack_C", spline: sp, pts: sampleSpline(sp), lane: y });
    count("Build_RailroadTrack_C");
  }
  // hypertube on supports, or an entrance and a rising tube
  if (o.tube) {
    const tz = top + KIT.tubeHeight;
    let startS = 0;
    let port = null;
    if (def.entrance) {
      // the entrance faces the start of the piece; its tube leaves towards +X (measured: port 1.9 m behind it, 1 m up)
      const at = f.at(250, KIT.tubeY);
      const yaw = at.yaw + 180;
      prims.push({ k: "entrance", cls: "Build_PipeHyperStart_C", x: at.p[0], y: at.p[1], z: top, yaw });
      count("Build_PipeHyperStart_C");
      const r = rotZ(yaw, [-190, 0, 100]);
      port = [at.p[0] + r[0], at.p[1] + r[1], top + r[2]];
      startS = 250;
    }
    const sp = port
      ? (() => { const b = f.at(L, KIT.tubeY); const d = b.p[0] - port[0]; return [{ loc: port, tan: [d, 0, 0] }, { loc: [b.p[0], b.p[1], tz], tan: [d, 0, 0] }]; })()
      : splineAt(def, f, KIT.tubeY, tz);
    prims.push({ k: "tube", cls: "Build_PipeHyper_C", spline: sp, pts: sampleSpline(sp) });
    count("Build_PipeHyper_C");
    for (let s = KIT.supportEvery / 2; s < L; s += KIT.supportEvery) {
      if (def.entrance && s < 700) continue;
      const at = f.at(s, KIT.tubeY);
      prims.push({ k: "support", cls: "Build_PipeHyperSupport_C", x: at.p[0], y: at.p[1], z: top, h: KIT.tubeHeight, yaw: at.yaw });
      count("Build_PipeHyperSupport_C");
    }
  }
  // street lights and the power pole that feeds them
  const lights = [];
  if (o.lights) {
    for (let s = KIT.lightEvery / 2; s < L && lights.length < 3; s += KIT.lightEvery) {
      const at = f.at(s, KIT.lightY);
      const p = { k: "light", cls: "Build_StreetLight_C", x: at.p[0], y: at.p[1], z: top, yaw: at.yaw + 180 };
      prims.push(p); lights.push(p);
      count("Build_StreetLight_C");
    }
  }
  if (o.power) {
    const at = f.at(L / 2, KIT.poleY);
    const pole = { k: "pole", cls: "Build_PowerPoleMk2_C", x: at.p[0], y: at.p[1], z: top, yaw: at.yaw };
    prims.push(pole);
    count("Build_PowerPoleMk2_C");
    for (const l of lights) { prims.push({ k: "wire", from: pole, to: l }); count("Build_PowerLine_C"); }
    const ent = prims.find((p) => p.k === "entrance");
    if (ent) { prims.push({ k: "wire", from: pole, to: ent }); count("Build_PowerLine_C"); }
  }
  // a street on top: asphalt deck over all three lanes
  if (o.street && !def.bridge) {
    const z = top + KIT.roadClearance + 50;
    for (const y of [KIT.serviceLane, ...KIT.trackLanes]) {
      for (const s0 of laneTiles(y)) {
        const at = f.at(s0, y);
        prims.push({ k: "slab", cls: "Build_Foundation_Asphalt_8x1_C", x: at.p[0], y: at.p[1], z, len: def.shape === "curve" ? KIT.lane : step, wid: KIT.lane, h: 100, yaw: at.yaw, mat: "road" });
        count("Build_Foundation_Asphalt_8x1_C");
      }
    }
  }
  return { def, opts: o, prims, counts, extent: extentOf(prims), length: L, top };
}

/** Extent of the parts (for the designer check and to centre the blueprint). */
function extentOf(prims) {
  const ext = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, maxZ: 0 };
  const grow = (x, y, z = 0) => { ext.minX = Math.min(ext.minX, x); ext.maxX = Math.max(ext.maxX, x); ext.minY = Math.min(ext.minY, y); ext.maxY = Math.max(ext.maxY, y); ext.maxZ = Math.max(ext.maxZ, z); };
  for (const p of prims) {
    if (p.k === "slab" || p.k === "block") for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const c = rotZ(p.yaw || 0, [(dx * p.len) / 2, (dy * p.wid) / 2, 0]); grow(p.x + c[0], p.y + c[1], p.z + p.h / 2); }
    if (p.k === "light") grow(p.x, p.y, p.z + 1000);
    if (p.k === "pole") grow(p.x, p.y, p.z + 1000);
  }
  return ext;
}

/** Hermite spline through several points (pictures and blueprint). */
function sampleMulti(pts, n = 12) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = sampleSpline([pts[i], pts[i + 1]], n);
    out.push(...(i ? seg.slice(1) : seg));
  }
  return out;
}

/**
 * A station beside the corridor: the corridor's two main tracks run straight through
 * (the bypass), the station track lies 24 m further out, with a Train Station and
 * 1 to 8 freight platforms on it, an Industrial Storage Container (or a fluid buffer)
 * behind each platform, and a hypertube from the platform side over the tracks to the
 * service lane (or to the street on top). The switches and signals at both ends are
 * built by hand: the pictures show where they go.
 */
function layoutStation(def, o) {
  const ST = STATION;
  const n = def.platforms;
  const U = n + 1;
  const A = ST.approach;
  const L = 2 * A + U * ST.unit;
  const top = 400;
  const prims = [];
  const counts = {};
  const count = (c, k = 1) => { counts[c] = (counts[c] || 0) + k; };
  const fTrack = "Build_Foundation_Concrete_8x4_C", fService = "Build_Foundation_ConcretePolished_8x4_C";
  const tiles = Math.round(L / KIT.lane);
  const sx0 = A, sx1 = A + U * ST.unit;            // the station's ends
  const tileX = (i) => (i + 0.5) * KIT.lane;
  // foundations: the corridor's three lanes all along; beside them the station's lanes
  for (const y of [KIT.serviceLane, ...KIT.trackLanes]) {
    for (let i = 0; i < tiles; i++) { const cls = y === KIT.serviceLane ? fService : fTrack; prims.push({ k: "slab", cls, x: tileX(i), y, z: top / 2, len: KIT.lane, wid: KIT.lane, h: top, yaw: 0, mat: y === KIT.serviceLane ? "service" : "track" }); count(cls); }
  }
  for (const y of ST.sideLanes) {
    for (let i = 0; i < tiles; i++) {
      const x = tileX(i);
      const inStation = x > sx0 && x < sx1;
      if (!inStation && y > ST.trackY) continue;     // the switches only need the inner lanes
      prims.push({ k: "slab", cls: fTrack, x, y, z: top / 2, len: KIT.lane, wid: KIT.lane, h: top, yaw: 0, mat: inStation ? "station" : "track" });
      count(fTrack);
    }
  }
  // the bypass: both main tracks straight through
  for (const y of KIT.trackLanes) {
    const sp = [{ loc: [0, y, top], tan: [L, 0, 0] }, { loc: [L, y, top], tan: [L, 0, 0] }];
    prims.push({ k: "track", cls: "Build_RailroadTrack_C", spline: sp, pts: sampleSpline(sp), lane: y });
    count("Build_RailroadTrack_C");
  }
  // the station itself (built by placeStation), and its parts for the pictures
  const platforms = Array.from({ length: n }, () => ({ load: def.load, fluid: def.fluid, rate: 1200 }));
  prims.push({ k: "station", platforms, origin: [sx0 + ST.unit / 2, ST.trackY, top], containers: true });
  const stTrack = [{ loc: [sx0, ST.trackY, top], tan: [U * ST.unit, 0, 0] }, { loc: [sx1, ST.trackY, top], tan: [U * ST.unit, 0, 0] }];
  prims.push({ k: "track", integrated: true, pts: sampleSpline(stTrack, 4).map(([x, y, z]) => [x, y, z + 100]), lane: ST.trackY });
  count("Build_TrainStation_C");
  count(def.fluid ? "Build_TrainDockingStationLiquid_C" : "Build_TrainDockingStation_C", n);
  const Y = ST.trackY;
  for (let i = 0; i < U; i++) {
    const x = sx0 + ST.unit / 2 + i * ST.unit;
    // a thin deck under the whole unit, then the building on the outer side
    prims.push({ k: "block", x, y: Y, z: top + 50, len: ST.unit - 20, wid: 2 * ST.halfWidth, h: 100, look: "deck" });
    if (i === 0) {
      prims.push({ k: "block", x, y: Y + 1050, z: top + 650, len: ST.unit - 200, wid: 1000, h: 1100, look: "station" });
      prims.push({ k: "block", x, y: Y, z: top + 1350, len: ST.unit - 100, wid: 1500, h: 100, look: "roof" });
      prims.push({ k: "label", x, y: Y + 1050, z: top + 1300, text: "S" });
    } else {
      prims.push({ k: "block", x, y: Y + 900, z: top + 350, len: ST.unit - 300, wid: 700, h: 500, look: def.fluid ? "fluidmodule" : "module" });
      prims.push({ k: "gantry", x, y: Y, z: top, span: [-750, 1350], h: 1500, len: ST.unit - 200 });
    }
  }
  // buffers behind the platforms: containers belted in (load) or out (unload); fluid buffers to pipe by hand
  for (let i = 1; i <= n; i++) {
    const x = sx0 + ST.unit / 2 + i * ST.unit;
    if (def.fluid) {
      prims.push({ k: "tank", cls: "Build_IndustrialTank_C", x, y: ST.containerY + 300, z: top, r: 600, h: 1300 });
      count("Build_IndustrialTank_C");
      prims.push({ k: "pipe", pts: [[x, Y + 1600, top + 175], [x, ST.containerY + 300 - 600, top + 175]] });
    } else {
      const cx = def.load ? x - 300 : x + 300;
      prims.push({ k: "block", x: cx, y: ST.containerY, z: top + 400, len: 600, wid: 1000, h: 800, look: "container" });
      prims.push({ k: "belt", pts: [[cx, Y + 1600, top + 100], [cx, Y + 3000, top + 100]], dir: def.load ? -1 : 1 });
      count("Build_StorageContainerMk2_C");
    }
  }
  // switches (hand-built) at both ends: trains on the outer main track run towards -X, so they
  // leave the main track at the far end, stop with the locomotive at the Train Station and rejoin.
  const turn = (x0, y0, x1, y1) => { const d = x1 - x0; const sp = [{ loc: [x0, y0, top], tan: [d, 0, 0] }, { loc: [x1, y1, top], tan: [d, 0, 0] }]; return sampleSpline(sp, 14); };
  prims.push({ k: "guide", pts: turn(L - 400, 800, sx1, Y) });
  prims.push({ k: "guide", pts: turn(sx0, Y, 400, 800) });
  for (const [x, y, t] of [[L - 150, 800, "P"], [L - 1400, 800, "B"], [sx1 - 200, Y, "B"], [sx0 - 300, Y - 20, "P"], [1400, 800, "P"], [150, 800, "B"]]) prims.push({ k: "signal", x, y, z: y === Y ? top + 100 : top, t });
  prims.push({ k: "arrow", x: L - 2400, y: 800, dir: -1 });
  prims.push({ k: "arrow", x: 2400, y: 0, dir: 1 });
  // hypertube: the corridor's tube runs straight through; a second tube links the platform side to the service lane
  const lights = [];
  const xc = sx0 - 800, xq = xc - 2400;
  const qz = o.street ? top + KIT.roadClearance + 100 : top;
  const H = o.street ? top + 1500 : top + 1100;
  if (o.tube) {
    const tz = top + KIT.tubeHeight;
    const sp = [{ loc: [0, KIT.tubeY, tz], tan: [L, 0, 0] }, { loc: [L, KIT.tubeY, tz], tan: [L, 0, 0] }];
    prims.push({ k: "tube", cls: "Build_PipeHyper_C", spline: sp, pts: sampleSpline(sp) });
    count("Build_PipeHyper_C");
    for (let s = KIT.supportEvery / 2; s < L; s += KIT.supportEvery) {
      prims.push({ k: "support", cls: "Build_PipeHyperSupport_C", x: s, y: KIT.tubeY, z: top, h: KIT.tubeHeight, yaw: 0 });
      count("Build_PipeHyperSupport_C");
    }
    // entrance on the platform side, beside the Train Station; its tube leaves towards -X
    const P = { k: "entrance", cls: "Build_PipeHyperStart_C", x: sx0 + 1200, y: ST.containerY + 400, z: top, yaw: 0, where: "platform" };
    // entrance on the service lane (or the street); its tube leaves towards +X
    const Q = { k: "entrance", cls: "Build_PipeHyperStart_C", x: xq, y: -650, z: qz, yaw: 180, where: o.street ? "street" : "service lane" };
    prims.push(P, Q);
    count("Build_PipeHyperStart_C", 2);
    const pPort = [P.x - 190, P.y, P.z + 100], qPort = [Q.x + 190, Q.y, Q.z + 100];
    const link = [
      { loc: pPort, tan: [-2400, 0, 0] },
      { loc: [xc, P.y - 1200, H], tan: [0, -3000, 0] },
      { loc: [xc, -300, H], tan: [0, -3000, 0] },
      { loc: qPort, tan: [-2400, 0, 0] },
    ];
    prims.push({ k: "tube", cls: "Build_PipeHyper_C", spline: link, pts: sampleMulti(link), link: true });
    count("Build_PipeHyper_C");
    prims.push({ k: "support", cls: "Build_PipeHyperSupport_C", x: xc, y: 1900, z: top, h: H - top, yaw: 90 });
    count("Build_PipeHyperSupport_C");
  }
  if (o.lights) {
    for (let s = KIT.lightEvery / 2; s < L; s += KIT.lightEvery) {
      if (o.tube && s > xq - 1000 && s < xc + 800) continue;   // room for the entrance and the link tube
      const p = { k: "light", cls: "Build_StreetLight_C", x: s, y: KIT.lightY, z: top, yaw: 180 };
      prims.push(p); lights.push(p);
      count("Build_StreetLight_C");
    }
  }
  if (o.power) {
    // one Power Pole Mk.2 every 48 m, chained; each feeds the lights and entrances nearest to it
    const poles = [];
    for (let s = 2400; s < L; s += 4800) poles.push({ k: "pole", cls: "Build_PowerPoleMk2_C", x: Math.min(s, L - 800), y: KIT.poleY, z: top, yaw: 0 });
    for (const p of poles) { prims.push(p); count("Build_PowerPoleMk2_C"); }
    for (let i = 1; i < poles.length; i++) { prims.push({ k: "wire", from: poles[i - 1], to: poles[i] }); count("Build_PowerLine_C"); }
    const near = (x) => poles.reduce((b, p) => (Math.abs(p.x - x) < Math.abs(b.x - x) ? p : b));
    for (const l of [...lights, ...prims.filter((p) => p.k === "entrance")]) { prims.push({ k: "wire", from: near(l.x), to: l }); count("Build_PowerLine_C"); }
  }
  // the street on top covers the corridor only (the station is 20 m tall)
  if (o.street) {
    const z = top + KIT.roadClearance + 50;
    for (const y of [KIT.serviceLane, ...KIT.trackLanes]) {
      for (let i = 0; i < tiles; i++) { prims.push({ k: "slab", cls: "Build_Foundation_Asphalt_8x1_C", x: tileX(i), y, z, len: KIT.lane, wid: KIT.lane, h: 100, yaw: 0, mat: "road" }); count("Build_Foundation_Asphalt_8x1_C"); }
    }
  }
  const ext = extentOf(prims);
  ext.maxZ = Math.max(ext.maxZ, top + 2000);
  return { def, opts: o, prims, counts, extent: ext, length: L, top, station: { n, A, sx0, sx1, trackY: Y } };
}

/** The smallest blueprint designer that holds the piece, or null if none does. */
export function designerFor(lay) {
  const e = lay.extent;
  const w = e.maxX - e.minX, d = e.maxY - e.minY;
  for (const k of ["mk1", "mk2", "mk3"]) {
    const size = DESIGNERS[k].size;
    if (w <= size + 1 && d <= size + 1 && e.maxZ <= size) return k;
  }
  return null;
}

/** Build the blueprint objects for a laid-out piece. */
export function buildPiece(T, lay) {
  const b = new Builder(T, 2147300000);
  const spline = (cls, sp) => {
    const t = T.classes[cls];
    const arr = JSON.parse(JSON.stringify(t.splineArrayTemplate));
    const o0 = sp[0].loc;
    arr.values = sp.map((pt) => {
      const p = JSON.parse(JSON.stringify(t.splineTemplate));
      p.properties.Location.value = { x: pt.loc[0] - o0[0], y: pt.loc[1] - o0[1], z: pt.loc[2] - o0[2] };
      p.properties.ArriveTangent.value = { x: pt.tan[0], y: pt.tan[1], z: pt.tan[2] };
      p.properties.LeaveTangent.value = { x: pt.tan[0], y: pt.tan[1], z: pt.tan[2] };
      return p;
    });
    const e = b.entity(cls, o0, { mSplineData: arr });
    b.grow(sp[sp.length - 1].loc);
    let len = 0;
    for (let i = 1; i < sp.length; i++) len += Math.hypot(sp[i].loc[0] - sp[i - 1].loc[0], sp[i].loc[1] - sp[i - 1].loc[1], sp[i].loc[2] - sp[i - 1].loc[2]);
    b.cost(cls, cls === "Build_RailroadTrack_C" ? Math.max(1, Math.ceil(len / 1200)) : Math.max(1, Math.ceil(len / 100)));
    return e;
  };
  const made = new Map();
  const notes = [];
  for (const p of lay.prims) {
    if (p.k === "slab") { b.entity(p.cls, [p.x, p.y, p.z], {}, null, yawQuat(p.yaw)); b.cost(p.cls); }
    else if ((p.k === "track" && !p.integrated) || p.k === "tube") spline(p.cls, p.spline);
    else if (p.k === "station") notes.push(...placeStation(b, T, p.platforms, { origin: p.origin, containers: p.containers }));
    else if (p.k === "tank") { b.entity(p.cls, [p.x, p.y, p.z]); b.cost(p.cls); }
    else if (p.k === "support") {
      const t = T.classes[p.cls];
      const lenProp = JSON.parse(JSON.stringify(t.properties.mLength));
      lenProp.value = p.h;
      b.entity(p.cls, [p.x, p.y, p.z], { mLength: lenProp }, null, yawQuat(p.yaw));
      b.cost(p.cls);
    } else if (p.k === "light" || p.k === "pole" || p.k === "entrance") {
      made.set(p, b.entity(p.cls, [p.x, p.y, p.z], {}, null, yawQuat(p.yaw)));
      b.cost(p.cls);
    }
  }
  // power lines from the pole to each light and the entrance
  const conn = (p) => {
    const e = made.get(p);
    const pw = T.classes[p.cls].power;
    const local = pw.local;
    const r = rotZ(p.yaw, local);
    return { world: [p.x + r[0], p.y + r[1], p.z + r[2]], comp: e.comp(pw.name) };
  };
  for (const p of lay.prims) if (p.k === "wire") b.wire(conn(p.from), conn(p.to));
  const { size } = b.centre();
  const fit = designerFor(lay);
  const designer = fit || "mk3";
  // too big for any designer: the blueprint keeps its own size (it can be built, not opened in a designer)
  const dims = fit ? null : { x: Math.ceil(size.x / 800), y: Math.ceil(size.y / 800), z: Math.max(1, Math.ceil(Math.max(size.z, lay.extent.maxZ, 800) / 800)) };
  return {
    objects: b.objects,
    designer,
    dims,
    notes,
    size,
    buildRecipes: [...b.recipes],
    costs: [...b.costs.entries()],
  };
}

/** File name for a piece with its options, e.g. "Rail Curve 45 left +street". */
export function pieceFileName(def, opts) {
  const o = { ...KIT_DEFAULTS, ...opts };
  if (def.shape === "station") {
    const extras = [o.street ? "street" : "", !o.tube ? "no tube" : ""].filter(Boolean).join(" ");
    return `Rail Station ${def.load ? "load" : "unload"} ${def.platforms}${def.fluid ? " fluid" : ""}${extras ? ` (${extras})` : ""}`.slice(0, 60);
  }
  const extras = [o.street && !def.bridge ? "street" : "", !o.tube ? "no tube" : "", !o.lights ? "no lights" : ""].filter(Boolean).join(" ");
  return `Rail ${def.name.replace("°", "")}${extras ? ` (${extras})` : ""}`.slice(0, 60);
}
