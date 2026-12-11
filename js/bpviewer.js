// Blueprint viewer: reads any Satisfactory blueprint (.sbp + .sbpcfg) and turns
// it into the parts the rail kit pictures draw (js/kitview.js): a box for every
// building at its real place and turn, curves for belts, pipes, tracks and
// hypertubes, plus a parts list, the item cost and the size.

/** Rough footprints in metres [along x, along y, height] for common buildings. */
const SIZES = [
  [/^Build_Foundation.*_8x(\d)/, (m) => [8, 8, +m[1]]],
  [/^Build_Ramp.*_8x(\d)/, (m) => [8, 8, +m[1]]],
  [/^Build_(Wall|.*Wall).*_8x(\d)/, (m) => [8, 0.5, +m[2]]],
  [/^Build_ConstructorMk1_C/, [8, 10, 8]], [/^Build_SmelterMk1_C/, [6, 9, 9]], [/^Build_AssemblerMk1_C/, [10, 15, 11]],
  [/^Build_ManufacturerMk1_C/, [18, 20, 12]], [/^Build_FoundryMk1_C/, [10, 9, 9]], [/^Build_OilRefinery_C/, [10, 20, 31]],
  [/^Build_Blender_C/, [18, 16, 15]], [/^Build_Packager_C/, [8, 8, 12]], [/^Build_HadronCollider_C/, [24, 38, 32]],
  [/^Build_Converter_C/, [16, 16, 17]], [/^Build_QuantumEncoder_C/, [22, 48, 27]],
  [/^Build_MinerMk\d_C/, [6, 14, 18]], [/^Build_OilPump_C/, [8, 14, 20]], [/^Build_WaterPump_C/, [20, 19.5, 26]],
  [/^Build_GeneratorCoal_C/, [10, 26, 36]], [/^Build_GeneratorFuel_C/, [20, 20, 27]], [/^Build_GeneratorNuclear_C/, [36, 43, 49]],
  [/^Build_GeneratorBiomass/, [8, 8, 7]], [/^Build_GeneratorGeoThermal_C/, [20, 20, 34]],
  [/^Build_StorageContainerMk1_C/, [5, 10, 4]], [/^Build_StorageContainerMk2_C/, [6, 12, 8]],
  [/^Build_PipeStorageTank_C/, [8, 8, 11]], [/^Build_IndustrialTank_C/, [12, 12, 20]],
  [/^Build_Train(Station|DockingStation|DockingStationLiquid|PlatformEmpty)/, [16, 34, 8]],
  [/^Build_TruckStation_C/, [17, 26, 12]], [/^Build_DroneStation_C/, [24, 24, 14]],
  [/^Build_ConveyorAttachment/, [4, 4, 2]], [/^Build_ConveyorLift/, [2, 2, 4]], [/^Build_ConveyorPole/, [1, 1, 2]],
  [/^Build_Pipeline(Junction|Pump|Valve)/, [2, 2, 2]], [/^Build_PipeSupport|^Build_PipelineSupport/, [1, 1, 2]],
  [/^Build_PowerPole/, [1, 1, 8]], [/^Build_PowerTower/, [3, 3, 30]], [/^Build_PowerSwitch|^Build_PriorityPowerSwitch/, [1, 1, 2]],
  [/^Build_PowerStorage/, [6, 6, 8]], [/^Build_PipeHyperStart_C/, [4, 6, 5]], [/^Build_PipeHyperSupport_C/, [1, 1, 3]],
  [/^Build_Pillar/, [2, 2, 4]], [/^Build_Beam/, [1, 1, 4]],
];
const SPLINE = { belt: /^Build_ConveyorBelt/, pipe: /^Build_Pipeline(Mk2)?(NoIndicator)?_C|^Build_Pipeline_C/, track: /^Build_RailroadTrack/, tube: /^Build_PipeHyper_C/ };

/** Class name from a type path: ".../Build_X.Build_X_C" -> "Build_X_C". */
export function className(typePath) {
  return String(typePath || "").split(".").pop();
}
/** The game data id for a building class: Build_X_C -> Desc_X_C. */
export function descOf(cls) {
  return cls.startsWith("Build_") ? `Desc_${cls.slice(6)}` : cls;
}

function sizeOf(cls) {
  for (const [re, v] of SIZES) {
    const m = cls.match(re);
    if (m) return typeof v === "function" ? v(m) : v;
  }
  return [4, 4, 4];
}

function look(cls) {
  if (/Foundation|Ramp|Pillar|Beam/.test(cls)) return null;            // a ground slab
  if (/Wall|Fence|Railing|Window|Frame/.test(cls)) return "wall";
  if (/Generator|PowerPole|PowerTower|PowerStorage|PowerSwitch/.test(cls)) return "power";
  if (/Storage|Tank|Container/.test(cls)) return "container";
  if (/Train|Truck|Drone|Station|Conveyor|Pipeline|Pipe/.test(cls)) return "logistic";
  if (/Miner|Pump|Extractor/.test(cls)) return "extractor";
  return "machine";
}

const yawOf = (q) => (Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z)) * 180) / Math.PI;
const rot = (deg, x, y) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };

/** Sample an entity's spline into world points (cm). */
function splinePoints(e, yaw) {
  const vals = e.properties?.mSplineData?.values || [];
  const P = vals.map((v) => {
    const g = (k) => v.properties?.[k]?.value || { x: 0, y: 0, z: 0 };
    return { loc: g("Location"), arrive: g("ArriveTangent"), leave: g("LeaveTangent") };
  });
  const t0 = e.transform.translation;
  const toWorld = (p) => { const [x, y] = rot(yaw, p.x, p.y); return [t0.x + x, t0.y + y, t0.z + p.z]; };
  const out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const A = P[i], B = P[i + 1];
    const n = 10;
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      const f = (c) => h00 * A.loc[c] + h10 * A.leave[c] + h01 * B.loc[c] + h11 * B.arrive[c];
      out.push(toWorld({ x: f("x"), y: f("y"), z: f("z") }));
    }
  }
  return out;
}

/**
 * The picture parts and the facts of a parsed blueprint.
 * Returns { prims, extent, top, counts: [{ cls, desc, name, n }], costs: [{ id, n }], recipes, size (m), power (MW) }.
 */
export function viewBlueprint(bp, data) {
  const prims = [];
  const counts = new Map();
  let power = 0;
  const ents = (bp.objects || []).filter((o) => o.type === "SaveEntity" && o.transform);
  for (const e of ents) {
    const cls = className(e.typePath);
    if (!cls.startsWith("Build_")) continue;
    counts.set(cls, (counts.get(cls) || 0) + 1);
    const d = data?.buildings?.[descOf(cls)];
    if (d?.power > 0 && !/Generator/.test(cls)) power += d.power;
    const t = e.transform.translation, yaw = yawOf(e.transform.rotation);
    const kind = Object.entries(SPLINE).find(([, re]) => re.test(cls))?.[0];
    if (kind) {
      const pts = splinePoints(e, yaw);
      if (pts.length < 2) continue;
      const p = { k: kind === "track" ? "track" : kind, cls, pts, x: pts[0][0], y: pts[0][1], z: pts[0][2] };
      if (kind === "belt" || kind === "pipe") p.pts = pts.map(([x, y, z]) => [x, y, z + 100]);
      prims.push(p);
      continue;
    }
    if (/^Build_PowerLine|^Build_Wire/.test(cls)) continue;   // counted, not drawn
    if (/^Build_StreetLight/.test(cls)) { prims.push({ k: "light", cls, x: t.x, y: t.y, z: t.z, yaw }); continue; }
    if (/^Build_PowerPole(Mk\d)?_C/.test(cls)) { prims.push({ k: "pole", cls, x: t.x, y: t.y, z: t.z, yaw }); continue; }
    if (/^Build_PipeHyperStart/.test(cls)) { prims.push({ k: "entrance", cls, x: t.x, y: t.y, z: t.z, yaw }); continue; }
    let [L, W, H] = sizeOf(cls).map((v) => v * 100);
    let y0 = yaw;
    // the top view draws boxes square to the axes: turn quarter turns into swapped sides
    const q = ((Math.round(yaw / 90) % 4) + 4) % 4;
    if (Math.abs(yaw - Math.round(yaw / 90) * 90) < 1) { if (q % 2) [L, W] = [W, L]; y0 = 0; }
    const lk = look(cls);
    if (!lk) prims.push({ k: "slab", cls, x: t.x, y: t.y, z: t.z, len: L, wid: W, h: H, yaw: y0, mat: /Asphalt/.test(cls) ? "road" : /Polished/.test(cls) ? "service" : "track" });
    else prims.push({ k: "block", cls, x: t.x, y: t.y, z: t.z + H / 2, len: L, wid: W, h: H, yaw: y0, look: lk });
  }
  // extent
  const ext = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity };
  const grow = (x, y, z) => { ext.minX = Math.min(ext.minX, x); ext.maxX = Math.max(ext.maxX, x); ext.minY = Math.min(ext.minY, y); ext.maxY = Math.max(ext.maxY, y); ext.minZ = Math.min(ext.minZ, z); ext.maxZ = Math.max(ext.maxZ, z); };
  for (const p of prims) {
    if (p.pts) for (const q of p.pts) grow(...q);
    else if (p.len) for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const [a, b] = rot(p.yaw || 0, (dx * p.len) / 2, (dy * p.wid) / 2); grow(p.x + a, p.y + b, p.z + p.h / 2); grow(p.x + a, p.y + b, p.z - p.h / 2); }
    else grow(p.x, p.y, p.z + 1000);
  }
  if (!prims.length) Object.assign(ext, { minX: -400, maxX: 400, minY: -400, maxY: 400, minZ: 0, maxZ: 400 });
  // never thinner than one foundation, so the pictures have something to scale to
  for (const [a, b] of [["minX", "maxX"], ["minY", "maxY"]]) if (ext[b] - ext[a] < 800) { const c = (ext[a] + ext[b]) / 2; ext[a] = c - 400; ext[b] = c + 400; }
  const pathId = (ref) => className(ref?.pathName || "");
  const costs = (bp.header?.itemCosts || []).map(([ref, n]) => ({ id: pathId(ref), n })).filter((c) => c.id);
  const recipes = (bp.header?.recipeReferences || []).map((r) => pathId(r)).filter(Boolean);
  const list = [...counts.entries()].map(([cls, n]) => {
    const desc = descOf(cls);
    return { cls, desc, n, name: data?.buildings?.[desc]?.name || cls.replace(/^Build_|_C$/g, "").replace(/_/g, " ") };
  }).sort((a, b) => b.n - a.n);
  return {
    name: bp.name,
    description: bp.config?.description || "",
    designer: bp.header?.designerDimension || null,
    prims,
    extent: ext,
    top: Number.isFinite(ext.minZ) ? ext.minZ : 0,
    counts: list,
    costs,
    recipes,
    entities: ents.length,
    size: { x: (ext.maxX - ext.minX) / 100, y: (ext.maxY - ext.minY) / 100, z: (ext.maxZ - ext.minZ) / 100 },
    power,
  };
}

/** Read the blueprint files (ArrayBuffers). Without a .sbpcfg, a plain one stands in. */
export function readBlueprint(Parser, name, sbp, sbpcfg, fallbackCfg) {
  const cfg = sbpcfg || fallbackCfg;
  if (!cfg) throw new Error("Add the .sbpcfg file that belongs to this blueprint.");
  return Parser.ParseBlueprintFiles(name, sbp, cfg);
}
