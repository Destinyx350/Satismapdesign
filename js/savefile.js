// Reads a Satisfactory save (already parsed by satisfactory-file-parser) into
// a small summary the planner can use: which resource nodes are already
// mined, what is unlocked, where the player's factories, railways and train
// stations are. Coordinates are converted from centimetres to metres.

const PRODUCTION = /^Build_(ConstructorMk1|SmelterMk1|AssemblerMk1|FoundryMk1|ManufacturerMk1|OilRefinery|Blender|Packager|HadronCollider|QuantumEncoder|Converter)_C$/;
const EXTRACTOR = /^Build_(MinerMk1|MinerMk2|MinerMk3|OilPump|FrackingExtractor|WaterPump)_C$/;
const POWER = /^Build_(GeneratorBiomass_Automated|GeneratorBiomass|GeneratorCoal|GeneratorFuel|GeneratorNuclear|GeneratorGeoThermal|AlienPowerBuilding)_C$/;
const LOGISTICS = /^Build_(TrainStation|TrainDockingStation|TrainDockingStationLiquid|TruckStation|DroneStation|StorageContainerMk1|StorageContainerMk2|PipeStorageTank|IndustrialTank|SpaceElevator|TradingPost)_C$/;
const VEHICLES = { BP_Locomotive_C: "locomotives", BP_FreightWagon_C: "freightCars", BP_Truck_C: "trucks", BP_Tractor_C: "tractors", BP_DroneTransport_C: "drones", BP_Explorer_C: "explorers" };

const short = (o) => (o.typePath || "").split(".").pop();
const m = (v) => Math.round(v / 100); // cm to m

/** Rotate a vector by a quaternion {x,y,z,w}. */
function rotate(q, v) {
  if (!q) return v;
  const { x: qx, y: qy, z: qz, w: qw } = q;
  const ix = qw * v.x + qy * v.z - qz * v.y, iy = qw * v.y + qz * v.x - qx * v.z;
  const iz = qw * v.z + qx * v.y - qy * v.x, iw = -qx * v.x - qy * v.y - qz * v.z;
  return { x: ix * qw + iw * -qx + iy * -qz - iz * -qy, y: iy * qw + iw * -qy + iz * -qx - ix * -qz, z: iz * qw + iw * -qz + ix * -qy - iy * -qx };
}

/** "Desc_" id for a building class, so the planner can show its picture and name. */
export function descId(cls) {
  return cls.replace(/^Build_/, "Desc_");
}

/**
 * Cluster buildings into factories: everything within `reach` metres of
 * another building of the same cluster (grid buckets, union-find).
 */
export function clusterFactories(buildings, reach = 120) {
  const parent = buildings.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const cell = (v) => Math.floor(v / reach);
  const grid = new Map();
  buildings.forEach((b, i) => {
    const k = `${cell(b.x)},${cell(b.y)}`;
    (grid.get(k) || grid.set(k, []).get(k)).push(i);
  });
  buildings.forEach((b, i) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(`${cell(b.x) + dx},${cell(b.y) + dy}`) || []) {
        if (j <= i) continue;
        const c = buildings[j];
        if (Math.hypot(b.x - c.x, b.y - c.y) <= reach) parent[find(i)] = find(j);
      }
    }
  });
  const groups = new Map();
  buildings.forEach((b, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(b); });
  return [...groups.values()].filter((g) => g.length >= 3).map((g, k) => {
    const xs = g.map((b) => b.x), ys = g.map((b) => b.y);
    const counts = {};
    for (const b of g) counts[b.t] = (counts[b.t] || 0) + 1;
    const recipes = {};
    for (const b of g) if (b.r) recipes[b.r] = (recipes[b.r] || 0) + 1;
    return {
      id: k + 1,
      x: Math.round(xs.reduce((a, v) => a + v, 0) / g.length), y: Math.round(ys.reduce((a, v) => a + v, 0) / g.length),
      minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys),
      size: g.length, counts, recipes,
    };
  }).sort((a, b) => b.size - a.size).map((f, i) => ({ ...f, id: i + 1 }));
}

/**
 * Summarise a parsed save.
 * @param save   result of Parser.ParseSave
 * @param nodes  the planner's world nodes [{id, x, y, resource, kind}]
 */
export function summariseSave(save, nodes) {
  const objs = Object.values(save.levels || {}).flatMap((l) => l.objects || []);
  const byPath = new Map(objs.map((o) => [o.instanceName, o]));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const out = {
    name: save.header?.sessionName || save.header?.saveName || "Save",
    saveVersion: save.header?.saveVersion, buildVersion: save.header?.buildVersion,
    playHours: Math.round((save.header?.playDurationSeconds || 0) / 360) / 10,
    savedAt: save.header?.saveDateTime ? String(save.header.saveDateTime) : null,
    used: [], buildings: [], rails: [], stations: [], schematics: [], vehicles: {}, counts: {},
  };
  const extractors = [];
  for (const o of objs) {
    const c = short(o);
    const t = o.transform?.translation;
    if (VEHICLES[c]) { out.vehicles[VEHICLES[c]] = (out.vehicles[VEHICLES[c]] || 0) + 1; continue; }
    if (c === "BP_SchematicManager_C") {
      for (const v of o.properties?.mPurchasedSchematics?.values || []) out.schematics.push(v.pathName.split(".").pop());
      continue;
    }
    if (c === "FGTrainStationIdentifier") {
      const st = byPath.get(o.properties?.mStation?.value?.pathName);
      const p = st?.transform?.translation;
      if (p) out.stations.push({ name: o.properties?.mStationName?.value?.value || "Train Station", x: m(p.x), y: m(p.y), z: m(p.z) });
      continue;
    }
    if (c === "Build_RailroadTrack_C" || c === "Build_RailroadTrackIntegrated_C") {
      const pts = o.properties?.mSplineData?.values || [];
      if (!t || pts.length < 2) continue;
      const line = [];
      for (const sp of pts) {
        const loc = sp.properties?.Location?.value;
        if (!loc) continue;
        const r = rotate(o.transform.rotation, loc);
        line.push(m(t.x + r.x), m(t.y + r.y));
      }
      if (line.length >= 4) out.rails.push(line);
      continue;
    }
    if (!t) continue;
    let kind = null;
    if (PRODUCTION.test(c)) kind = "production";
    else if (EXTRACTOR.test(c)) kind = "extractor";
    else if (POWER.test(c)) kind = "power";
    else if (LOGISTICS.test(c)) kind = "logistics";
    if (!kind) continue;
    out.counts[c] = (out.counts[c] || 0) + 1;
    const b = { t: descId(c), k: kind, x: m(t.x), y: m(t.y) };
    const rec = o.properties?.mCurrentRecipe?.value?.pathName;
    if (rec) b.r = rec.split(".").pop();
    out.buildings.push(b);
    if (kind === "extractor" && c !== "Build_WaterPump_C") {
      const ref = o.properties?.mExtractableResource?.value?.pathName || "";
      const id = ref.split("PersistentLevel.").pop();
      if (nodeIds.has(id)) out.used.push({ id, by: descId(c) });
      else extractors.push({ c, x: b.x, y: b.y }); // match by position below
    }
  }
  // extractors without a node reference (resource well extractors): the nearest node within 12 m
  const usedSet = new Set(out.used.map((u) => u.id));
  for (const e of extractors) {
    let best = null, bd = 12;
    for (const n of nodes) {
      const d = Math.hypot(n.x - e.x, n.y - e.y);
      if (d < bd && !usedSet.has(n.id)) { bd = d; best = n; }
    }
    if (best) { out.used.push({ id: best.id, by: descId(e.c) }); usedSet.add(best.id); }
  }
  out.factories = clusterFactories(out.buildings.filter((b) => b.k === "production" || b.k === "power"));
  return out;
}

/**
 * What a save has unlocked, from its purchased schematics.
 * @param table data/schematics.json
 */
export function unlocksFromSchematics(purchased, table, data) {
  const recipes = new Set();
  for (const s of purchased) for (const r of table.schematics[s]?.recipes || []) recipes.add(r);
  const has = (k) => Object.entries(table.keyBuildings).some(([r, v]) => v === k && recipes.has(r));
  const alts = [...recipes].filter((r) => data.recipes[r]?.alt);
  return {
    minerTier: has("miner3") ? 3 : has("miner2") ? 2 : 1,
    train: has("train"), truck: has("truck"), drone: has("drone"),
    oil: has("oil"), wells: has("wells"),
    alts,
    recipes: [...recipes].filter((r) => data.recipes[r]),
    schematics: purchased.length,
  };
}
