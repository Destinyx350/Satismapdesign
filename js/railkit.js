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
import { Builder, DESIGNERS } from "./blueprint.js";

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

/** Every piece in the kit. */
export function kitPieces() {
  const list = [];
  for (const L of [8, 16, 32, 48]) list.push({ id: `straight-${L}`, group: "Straights", name: `Straight ${L} m`, shape: "straight", length: L * 100 });
  for (const [a, R] of [[15, 9600], [30, 6400], [45, 4800], [90, 2800]]) {
    for (const dir of ["left", "right"]) list.push({ id: `curve-${a}-${dir}`, group: "Curves", name: `Curve ${a}° ${dir}`, shape: "curve", angle: a, radius: R, dir });
  }
  list.push({ id: "entrance-16", group: "Stops and bridges", name: "Hypertube entrance", shape: "straight", length: 1600, entrance: true });
  list.push({ id: "bridge-32", group: "Stops and bridges", name: "Bridge deck 32 m", shape: "straight", length: 3200, bridge: true });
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
  // extent (for the designer check and to centre the blueprint)
  const ext = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, maxZ: 0 };
  const grow = (x, y, z = 0) => { ext.minX = Math.min(ext.minX, x); ext.maxX = Math.max(ext.maxX, x); ext.minY = Math.min(ext.minY, y); ext.maxY = Math.max(ext.maxY, y); ext.maxZ = Math.max(ext.maxZ, z); };
  for (const p of prims) {
    if (p.k === "slab") for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const c = rotZ(p.yaw, [(dx * p.len) / 2, (dy * p.wid) / 2, 0]); grow(p.x + c[0], p.y + c[1], p.z + p.h / 2); }
    if (p.k === "light") grow(p.x, p.y, p.z + 1000);
    if (p.k === "pole") grow(p.x, p.y, p.z + 1000);
  }
  return { def, opts: o, prims, counts, extent: ext, length: L, top };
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
    const len = Math.hypot(sp[1].loc[0] - o0[0], sp[1].loc[1] - o0[1], sp[1].loc[2] - o0[2]);
    b.cost(cls, cls === "Build_RailroadTrack_C" ? Math.max(1, Math.ceil(len / 1200)) : Math.max(1, Math.ceil(len / 100)));
    return e;
  };
  const made = new Map();
  for (const p of lay.prims) {
    if (p.k === "slab") { b.entity(p.cls, [p.x, p.y, p.z], {}, null, yawQuat(p.yaw)); b.cost(p.cls); }
    else if (p.k === "track" || p.k === "tube") spline(p.cls, p.spline);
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
  const designer = designerFor(lay) || "mk3";
  return {
    objects: b.objects,
    designer,
    size,
    buildRecipes: [...b.recipes],
    costs: [...b.costs.entries()],
  };
}

/** File name for a piece with its options, e.g. "Rail Curve 45 left +street". */
export function pieceFileName(def, opts) {
  const o = { ...KIT_DEFAULTS, ...opts };
  const extras = [o.street && !def.bridge ? "street" : "", !o.tube ? "no tube" : "", !o.lights ? "no lights" : ""].filter(Boolean).join(" ");
  return `Rail ${def.name.replace("°", "")}${extras ? ` (${extras})` : ""}`.slice(0, 60);
}
