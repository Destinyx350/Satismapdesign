#!/usr/bin/env node
// Build data/blueprint-templates.json from real Satisfactory 1.0 save and
// blueprint files: object templates for machines, belts, splitters, mergers,
// power poles and wires; the exact position of every belt port and power
// connection, measured from thousands of connected buildings; and the full
// in-game paths of recipes and items.
//
// Usage: node scripts/build_blueprint_templates.mjs <folder with sample files>
// The sample files are the test saves and blueprints of
// https://github.com/etothepii4/satisfactory-file-parser (src/test).
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Parser } from "../js/vendor/satisfactory-file-parser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.argv[2];
if (!DIR) { console.error("usage: build_blueprint_templates.mjs <sample folder>"); process.exit(1); }
const buf = (f) => new Uint8Array(readFileSync(join(DIR, f))).buffer;
const clone = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === "bigint" ? Number(v) : v)));

const MACHINES = ["Build_ConstructorMk1_C", "Build_SmelterMk1_C", "Build_AssemblerMk1_C", "Build_ManufacturerMk1_C", "Build_FoundryMk1_C",
  "Build_OilRefinery_C", "Build_Blender_C", "Build_Packager_C"];
const STATIONS = ["Build_TrainStation_C", "Build_TrainDockingStation_C", "Build_TrainDockingStationLiquid_C", "Build_RailroadTrackIntegrated_C",
  "Build_StorageContainerMk2_C", "Build_IndustrialTank_C"];
const PARTS = ["Build_ConveyorAttachmentSplitter_C", "Build_ConveyorAttachmentMerger_C",
  "Build_ConveyorBeltMk1_C", "Build_ConveyorBeltMk2_C", "Build_ConveyorBeltMk3_C", "Build_ConveyorBeltMk4_C", "Build_ConveyorBeltMk5_C", "Build_ConveyorBeltMk6_C",
  "Build_PowerPoleMk1_C", "Build_PowerPoleMk2_C", "Build_PowerPoleMk3_C", "Build_PowerLine_C",
  "Build_Pipeline_C", "Build_PipelineMK2_C", "Build_PipelineJunction_Cross_C"];
// Runtime state that must not go into a blueprint.
const DROP_ENTITY = new Set(["mCurrentManufacturingProgress", "mLastProductivityMeasurementProduceDuration", "mLastProductivityMeasurementDuration",
  "mCurrentProductivityMeasurementProduceDuration", "mCurrentProductivityMeasurementDuration", "mProductivityMonitorEnabled", "mIsProducing",
  "mCurrentRecipe", "mCurrentPotential", "mPendingPotential", "mConveyorChainActor", "mCurrentOutputIndex", "mCurrentInputIndex",
  "mWireInstances", "mCachedLength", "mSplineData", "mDidFirstTimeUse", "mManufacturingSpeed",
  "mSnappedPassthroughs", "mRailroadTrack", "mIsInLoadMode", "mTimeSinceLastLoadTransferUpdate", "mTimeSinceLastUnloadTransferUpdate",
  "mSmoothedUnloadRate", "mSmoothedLoadRate", "mInfo", "mBlueprintProxy", "mTimeSinceStartStopProducing"]);
const DROP_COMPONENT = new Set(["mConnectedComponent", "mWires", "mAllowedItemDescriptors", "mPipeNetworkID", "mHiddenConnections",
  "mConnectedTo", "mRailroadTrackConnection", "platformOwner", "mConnectedComponents"]);

// ---- 1. the 1.0 save with the most buildings ----
console.log("parsing 264_ohne_Mods.sav ...");
const save = Parser.ParseSave("s", buf("264_ohne_Mods.sav"));
const objs = Object.values(save.levels).flatMap((l) => l.objects);
const byName = new Map(objs.map((o) => [o.instanceName, o]));
const cls = (o) => o.typePath.split(".").pop();

// ---- 2. geometry helpers ----
const qrot = (q, [vx, vy, vz]) => {
  const { x, y, z, w } = q;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};
const inv = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
const tr = (o) => { const t = o.transform.translation; return [t.x, t.y, t.z]; };
const local = (ent, p) => { const t = tr(ent); return qrot(inv(ent.transform.rotation), [p[0] - t[0], p[1] - t[1], p[2] - t[2]]); };
function beltEnd(belt, which) {
  const pts = belt.properties.mSplineData?.values;
  if (!pts?.length) return null;
  const p = which === 0 ? pts[0] : pts[pts.length - 1];
  const l = p.properties.Location.value;
  const tan = (which === 0 ? p.properties.LeaveTangent : p.properties.ArriveTangent).value;
  const w = qrot(belt.transform.rotation, [l.x, l.y, l.z]);
  const t = tr(belt);
  return { pos: [w[0] + t[0], w[1] + t[1], w[2] + t[2]], dir: qrot(belt.transform.rotation, [tan.x, tan.y, tan.z]) };
}
const mode = (list) => {
  const f = new Map();
  for (const v of list) { const k = JSON.stringify(v); f.set(k, (f.get(k) || 0) + 1); }
  const [k, n] = [...f.entries()].sort((a, b) => b[1] - a[1])[0];
  return { value: JSON.parse(k), agree: n, of: list.length };
};

// ---- 3. measure belt ports and power connections ----
function measurePorts(className) {
  const acc = {};
  for (const e of objs.filter((o) => cls(o) === className)) {
    for (const c of objs.filter((o) => o.parentEntityName === e.instanceName && /FGFactoryConnectionComponent|FGPipeConnection/.test(o.typePath))) {
      const ref = c.properties.mConnectedComponent?.value?.pathName;
      const other = ref && byName.get(ref);
      const belt = other && byName.get(other.parentEntityName);
      if (!belt || !/^Build_(ConveyorBelt|Pipeline(MK2)?_C$)/.test(cls(belt))) continue;
      const end = beltEnd(belt, /ConveyorAny0$|PipelineConnection0$/.test(ref) ? 0 : 1);
      if (!end) continue;
      const lp = local(e, end.pos).map(Math.round);
      const ld = qrot(inv(e.transform.rotation), end.dir);
      const n = Math.hypot(...ld) || 1;
      (acc[c.instanceName.split(".").pop()] ||= []).push({ local: lp, dir: ld.map((v) => Math.round((v / n) * 100) / 100) });
    }
  }
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => {
    const m = mode(v);
    return [k, { ...m.value, agree: `${m.agree}/${m.of}` }];
  }));
}
function measurePower() {
  const acc = {};
  for (const w of objs.filter((o) => cls(o) === "Build_PowerLine_C")) {
    const inst = w.properties.mWireInstances?.values?.[0];
    if (!inst) continue;
    const locs = inst.properties.Locations.map((l) => l.value);
    for (const [i, ref] of [[0, w.specialProperties.source], [1, w.specialProperties.target]]) {
      const comp = byName.get(ref?.pathName);
      const ent = comp && byName.get(comp.parentEntityName);
      if (!ent?.transform) continue;
      const k = cls(ent);
      const L = locs[i];
      (acc[k] ||= []).push({ name: comp.instanceName.split(".").pop(), local: local(ent, [L.x, L.y, L.z]).map(Math.round) });
    }
  }
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => { const m = mode(v); return [k, { ...m.value, agree: `${m.agree}/${m.of}` }]; }));
}

// ---- 4. clean templates ----
function emptyInventory(prop) {
  if (!prop?.values) return prop;
  for (const st of prop.values) {
    const item = st.properties?.Item;
    if (item) item.value = { itemReference: { levelName: "", pathName: "" }, itemState: { hasValidStruct: false } };
    if (st.properties?.NumItems) st.properties.NumItems.value = 0;
  }
  return prop;
}
const SPLINE = /^Build_(ConveyorBelt|Pipeline(MK2)?_C$|RailroadTrack_C$|PipeHyper_C$)/;
function zeroFluid(props) {
  if (props?.mFluidBox?.value && typeof props.mFluidBox.value.value === "number") props.mFluidBox.value.value = 0;
}
function template(className) {
  const candidates = objs.filter((o) => cls(o) === className);
  if (!candidates.length) return null;
  // Prefer an instance with the most components (complete set of ports).
  const comps = (e) => objs.filter((o) => o.parentEntityName === e.instanceName);
  const e = candidates.map((x) => [x, comps(x).length]).sort((a, b) => b[1] - a[1])[0][0];
  const ent = clone(e);
  for (const k of Object.keys(ent.properties)) if (DROP_ENTITY.has(k)) delete ent.properties[k];
  zeroFluid(ent.properties);
  const components = comps(e).map((c) => {
    const cc = clone(c);
    for (const k of Object.keys(cc.properties)) if (DROP_COMPONENT.has(k)) delete cc.properties[k];
    if (cc.properties.mInventoryStacks) emptyInventory(cc.properties.mInventoryStacks);
    zeroFluid(cc.properties);
    if (cc.properties.mCachedFeetOffset) for (const f of cc.properties.mCachedFeetOffset.values || []) if (f.properties?.OffsetZ) f.properties.OffsetZ.value = 0;
    return { name: cc.instanceName.split(".").pop(), typePath: cc.typePath, properties: cc.properties, trailingData: cc.trailingData };
  });
  return {
    typePath: e.typePath,
    buildRecipe: e.properties.mBuiltWithRecipe?.value?.pathName || null,
    properties: ent.properties,
    specialProperties: ent.specialProperties?.type === "PowerLineSpecialProperties" ? { type: "PowerLineSpecialProperties" } : ent.specialProperties,
    components,
    splineTemplate: SPLINE.test(className) ? clone(e.properties.mSplineData.values[0]) : undefined,
    splineArrayTemplate: SPLINE.test(className) ? (() => { const p = clone(e.properties.mSplineData); p.values = []; return p; })() : undefined,
    wireTemplate: className === "Build_PowerLine_C" ? (() => { const p = clone(e.properties.mWireInstances); return p; })() : undefined,
    lengthTemplate: className === "Build_PowerLine_C" ? clone(e.properties.mCachedLength) : undefined,
    potentialTemplate: undefined,
  };
}

const classes = {};
const power = measurePower();
for (const c of [...MACHINES, ...PARTS]) {
  const t = template(c);
  if (!t) { console.log("no sample for", c); continue; }
  if (MACHINES.includes(c) || c.includes("Attachment")) t.ports = measurePorts(c);
  if (power[c]) t.power = power[c];
  classes[c] = t;
}
// Mk.6 belts are rare in older saves: derive from Mk.5 if needed.
if (!classes.Build_ConveyorBeltMk6_C && classes.Build_ConveyorBeltMk5_C) {
  const t = JSON.parse(JSON.stringify(classes.Build_ConveyorBeltMk5_C).replaceAll("ConveyorBeltMk5", "ConveyorBeltMk6"));
  classes.Build_ConveyorBeltMk6_C = t;
}
// A float property template for clock speeds.
const pot = objs.find((o) => o.properties?.mCurrentPotential);
const potentialTemplate = pot ? clone(pot.properties.mCurrentPotential) : null;

// Junctions are often dropped onto an existing pipe, which puts the pipe
// end at the centre; the true ports are one metre out on each axis.
if (classes.Build_PipelineJunction_Cross_C) classes.Build_PipelineJunction_Cross_C.ports = {
  Connection0: { local: [-100, 0, 0], dir: [1, 0, 0], agree: "measured 107" },
  Connection1: { local: [100, 0, 0], dir: [1, 0, 0], agree: "measured 107" },
  Connection2: { local: [0, 100, 0], dir: [0, 1, 0], agree: "measured 265" },
  Connection3: { local: [0, -100, 0], dir: [0, -1, 0], agree: "measured 270" },
};
// Stations, platforms, tracks and buffers.
for (const c of STATIONS) {
  const t = template(c);
  if (!t) { console.log("no sample for", c); continue; }
  t.ports = measurePorts(c);
  classes[c] = t;
}
if (classes.Build_RailroadTrackIntegrated_C) {
  const tr = objs.find((o) => cls(o) === "Build_RailroadTrackIntegrated_C");
  classes.Build_RailroadTrackIntegrated_C.splineTemplate = clone(tr.properties.mSplineData.values[0]);
  classes.Build_RailroadTrackIntegrated_C.splineArrayTemplate = (() => { const p = clone(tr.properties.mSplineData); p.values = []; return p; })();
}
// Station geometry measured from a real station with platforms (the unit's
// local X axis runs along the track; each unit is 16 m long).
const station0 = objs.find((o) => cls(o) === "Build_TrainStation_C");
const stTrack = byName.get(station0.properties.mRailroadTrack.value.pathName);
const stationGeometry = { unitLength: 1600, trackOffset: local(station0, tr(stTrack)).map(Math.round), trackRotation: stTrack.transform.rotation, unitRotation: station0.transform.rotation };
// Property shapes for platform and track links.
const pc = objs.find((o) => o.typePath.endsWith("FGTrainPlatformConnection") && o.properties.mConnectedTo && o.properties.mRailroadTrackConnection);
const pcDir = objs.find((o) => o.typePath.endsWith("FGTrainPlatformConnection") && o.properties.mComponentDirection);
const pcOwner = objs.find((o) => o.typePath.endsWith("FGTrainPlatformConnection") && o.properties.platformOwner);
const tc = objs.find((o) => o.typePath.endsWith("FGRailroadTrackConnectionComponent") && o.properties.mConnectedComponents?.values?.length);
const railTemplates = {
  connectedTo: clone(pc.properties.mConnectedTo),
  trackConnection: clone(pc.properties.mRailroadTrackConnection),
  componentDirection: clone(pcDir.properties.mComponentDirection),
  platformOwner: clone(pcOwner.properties.platformOwner),
  trackConnected: (() => { const p = clone(tc.properties.mConnectedComponents); p.values = []; return p; })(),
  railroadTrack: clone(station0.properties.mRailroadTrack),
  loadMode: (() => { const d = objs.find((o) => o.properties?.mIsInLoadMode); return d ? clone(d.properties.mIsInLoadMode) : null; })(),
};

// Exact property shapes for connections, wire lists and recipes.
const anyBeltComp = objs.find((o) => o.typePath.endsWith("FGFactoryConnectionComponent") && o.properties.mConnectedComponent);
const anyPowerComp = objs.find((o) => o.typePath.endsWith("FGPowerConnectionComponent") && o.properties.mWires?.values?.length);
const anyRecipe = objs.find((o) => o.properties?.mCurrentRecipe);
const propTemplates = {
  connected: clone(anyBeltComp.properties.mConnectedComponent),
  wires: (() => { const p = clone(anyPowerComp.properties.mWires); p.values = []; return p; })(),
  recipe: clone(anyRecipe.properties.mCurrentRecipe),
};

// ---- 4b. rail kit: track, hypertube, supports, lights, foundations, pillars ----
const KIT = ["Build_RailroadTrack_C", "Build_PipeHyper_C", "Build_PipeHyperSupport_C", "Build_StreetLight_C", "Build_PipeHyperStart_C"];
for (const c of KIT) {
  const t = template(c);
  if (!t) { console.log("no sample for", c); continue; }
  if (power[c]) t.power = power[c];
  classes[c] = t;
}
// where the tube sits on a hypertube support: tube centre height = mLength + offset
{
  const tubes = objs.filter((o) => cls(o) === "Build_PipeHyper_C");
  const samples = [];
  for (const sp of objs.filter((o) => cls(o) === "Build_PipeHyperSupport_C")) {
    const base = tr(sp);
    let best = null;
    for (const tb of tubes) {
      for (const pt of tb.properties.mSplineData?.values || []) {
        const l = pt.properties.Location.value;
        const w = qrot(tb.transform.rotation, [l.x, l.y, l.z]);
        const p = [w[0] + tr(tb)[0], w[1] + tr(tb)[1], w[2] + tr(tb)[2]];
        const d = Math.hypot(p[0] - base[0], p[1] - base[1]);
        if (d < 60 && (!best || d < best.d)) best = { d, dz: p[2] - base[2] };
      }
    }
    if (best) samples.push(Math.round(best.dz - (sp.properties.mLength?.value || 0)));
  }
  const m = samples.length ? mode(samples) : { value: 200, agree: 0, of: 0 };
  classes.Build_PipeHyperSupport_C.tubeOffset = { z: m.value, agree: `${m.agree}/${m.of}` };
  console.log("hypertube support: tube centre = mLength +", m.value, "cm", `(${m.agree}/${m.of})`);
}
// the hypertube entrance: where its tube connection is, measured from connected tubes
{
  const acc = [];
  for (const e of objs.filter((o) => cls(o) === "Build_PipeHyperStart_C")) {
    const c = objs.find((o) => o.parentEntityName === e.instanceName && /Hyper/.test(o.typePath));
    const ref = c?.properties.mConnectedComponent?.value?.pathName;
    const tube = ref && byName.get(byName.get(ref)?.parentEntityName);
    if (!tube) continue;
    const pts = tube.properties.mSplineData.values;
    const which = /Connection0$/.test(ref) ? 0 : 1;
    const pt = pts[which === 0 ? 0 : pts.length - 1];
    const l = pt.properties.Location.value;
    const w = qrot(tube.transform.rotation, [l.x, l.y, l.z]);
    const tan = (which === 0 ? pt.properties.LeaveTangent : pt.properties.ArriveTangent).value;
    const dir = qrot(inv(e.transform.rotation), qrot(tube.transform.rotation, [tan.x, tan.y, tan.z]));
    const n = Math.hypot(...dir) || 1;
    acc.push({ local: local(e, [w[0] + tr(tube)[0], w[1] + tr(tube)[1], w[2] + tr(tube)[2]]).map((v) => Math.round(v / 10) * 10), dir: dir.map((v) => Math.round((v / n) * 10) / 10) });
  }
  if (acc.length) { const m = mode(acc); classes.Build_PipeHyperStart_C.ports = { PipeHyperStartConnection: { ...m.value, agree: `${m.agree}/${m.of}` } }; }
}
// foundations and pillars are "lightweight" in saves; in blueprints they are plain objects like this one
{
  const fb = Parser.ParseBlueprintFiles("f", buf("release-two-foundations.sbp"), buf("release-two-foundations.sbpcfg"));
  const f0 = clone(fb.objects.find((o) => /Build_Foundation_8x1_01_C/.test(o.typePath)));
  const lw = objs.find((o) => /LightweightBuildableSubsystem/.test(o.typePath));
  const want = /Build_(Foundation_8x4_01|Foundation_8x2_01|Foundation_8x1_01|Foundation_Concrete_8x4|Foundation_ConcretePolished_8x4|Foundation_Asphalt_8x4|Foundation_Asphalt_8x1|PillarMiddle_Concrete|PillarBase)_C$/;
  for (const b of lw.specialProperties.buildables) {
    const typePath = b.typeReference.pathName;
    const c = typePath.split(".").pop();
    if (!want.test(c)) continue;
    const recipe = b.instances[0]?.usedRecipe?.pathName;
    const props = clone(f0.properties);
    props.mBuiltWithRecipe.value = { levelName: "", pathName: recipe };
    classes[c] = { typePath, buildRecipe: recipe, properties: props, specialProperties: { type: "EmptySpecialProperties" }, components: [] };
  }
}

// ---- 5. blueprint header and config from a real 1.0 blueprint ----
const sample = Parser.ParseBlueprintFiles("sample", buf("release-storage-mk2-blueprintmk2.sbp"), buf("release-storage-mk2-blueprintmk2.sbpcfg"));

// ---- 6. full paths of recipes and items from every sample save ----
const recipes = {}, items = {};
for (const f of readdirSync(DIR).filter((f) => f.endsWith(".sav"))) {
  try {
    const s = f === "264_ohne_Mods.sav" ? save : Parser.ParseSave(f, buf(f));
    const txt = JSON.stringify(Object.values(s.levels).flatMap((l) => l.objects), (k, v) => (typeof v === "bigint" ? v.toString() : v));
    for (const m of txt.match(/\/Game\/FactoryGame\/Recipes\/[A-Za-z0-9_\/\-]+\.Recipe_[A-Za-z0-9_]+_C/g) || []) recipes[m.split(".").pop()] = m;
    for (const m of txt.match(/\/Game\/FactoryGame\/[A-Za-z0-9_\/\-]*\/Desc_[A-Za-z0-9_]+\.Desc_[A-Za-z0-9_]+_C/g) || []) items[m.split(".").pop()] = m;
  } catch (e) { console.log("skipped", f, e.message.slice(0, 60)); }
}

// ---- 7. building costs (SatisfactoryTools data) ----
const st = JSON.parse(readFileSync(join(ROOT, "third_party", "satisfactorytools-data1.0.json"), "utf8"));
const buildCost = {};
for (const r of Object.values(st.recipes)) {
  if (!r.forBuilding) continue;
  for (const p of r.products) {
    const b = p.item.replace(/^Desc_/, "Build_");
    if (classes[b]) buildCost[b] = r.ingredients.map((i) => [i.item, i.amount]);
  }
}

const out = {
  source: "Measured from satisfactory-file-parser test saves (MIT). Game 1.0, save version 46.",
  header: { headerVersion: sample.header.headerVersion, saveVersion: sample.header.saveVersion, buildVersion: sample.header.buildVersion },
  compressionInfo: sample.compressionInfo,
  config: clone(sample.config),
  potentialTemplate,
  propTemplates,
  railTemplates,
  stationGeometry,
  classes,
  recipes,
  items,
  buildCost,
};
writeFileSync(join(ROOT, "data", "blueprint-templates.json"), JSON.stringify(out));
for (const [k, v] of Object.entries(classes)) console.log(k, v.ports ? Object.entries(v.ports).map(([n, p]) => `${n}${JSON.stringify(p.local)}(${p.agree})`).join(" ") : "", v.power ? `power ${v.power.name}${JSON.stringify(v.power.local)}` : "");
console.log("recipes", Object.keys(recipes).length, "items", Object.keys(items).length);
