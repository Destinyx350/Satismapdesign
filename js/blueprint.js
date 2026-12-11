// Satisfactory blueprint generator. Builds manifold modules (machines with
// their recipe and clock, splitter/merger and pipe-junction manifolds, belts,
// pipes, power poles and wires) and train stations (station, platforms, their
// tracks and buffer containers) as real .sbp/.sbpcfg files using port
// positions measured from real saves. Units are centimetres; items flow along
// +Y into each machine and the manifolds run along +X.

export const DESIGNERS = {
  mk1: { name: "Blueprint Designer Mk.1", size: 3200, dim: 4 },
  mk2: { name: "Blueprint Designer Mk.2", size: 4000, dim: 5 },
  mk3: { name: "Blueprint Designer Mk.3", size: 4800, dim: 6 },
};
const BELTS = [[60, 1], [120, 2], [270, 3], [480, 4], [780, 5], [1200, 6]];
const MACHINE_CLASS = {
  Desc_ConstructorMk1_C: "Build_ConstructorMk1_C",
  Desc_SmelterMk1_C: "Build_SmelterMk1_C",
  Desc_AssemblerMk1_C: "Build_AssemblerMk1_C",
  Desc_ManufacturerMk1_C: "Build_ManufacturerMk1_C",
  Desc_FoundryMk1_C: "Build_FoundryMk1_C",
  Desc_OilRefinery_C: "Build_OilRefinery_C",
  Desc_Blender_C: "Build_Blender_C",
  Desc_Packager_C: "Build_Packager_C",
};
const EDGE = 300;            // space at each end for belt and pipe stubs
const GAP = 200;             // space between machines
const MANIFOLD_OFFSET = 400; // first manifold distance from the ports
const MANIFOLD_STEP_Y = 550; // extra distance per further manifold
const MANIFOLD_STEP_Z = 350; // extra height per further manifold (feeds pass over lower manifolds)
const STUB_INSET = 50;       // open ends stop this far inside the edge
const LEVEL = "Persistent_Level";
const SUB = { levelName: LEVEL, pathName: "Persistent_Level:PersistentLevel.BuildableSubsystem" };
const YAW180 = { x: 0, y: 0, z: 1, w: 0 };
const IDENT = { x: 0, y: 0, z: 0, w: 1 };

const clone = (o) => JSON.parse(JSON.stringify(o));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const vec = (v) => ({ x: v[0], y: v[1], z: v[2] });
export function qrot(q, [vx, vy, vz]) {
  const { x, y, z, w } = q;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

export function beltMark(rate) {
  for (const [cap, mk] of BELTS) if (rate <= cap + 1e-9) return mk;
  return 6;
}
export function pipeMark(rate) {
  return rate <= 300 + 1e-9 ? 1 : 2;
}
const BELT_CLASS = (mk) => `Build_ConveyorBeltMk${mk}_C`;
const PIPE_CLASS = (mk) => (mk === 1 ? "Build_Pipeline_C" : "Build_PipelineMK2_C");

/** Which machine ports carry which ingredient or product. */
function assignPorts(data, t, rec) {
  const names = Object.keys(t.ports);
  const pick = (prefix) => names.filter((p) => p.startsWith(prefix)).sort();
  const belts = { in: pick("Input"), out: pick("Output") };
  const pipes = { in: pick("PipeInputFactory"), out: pick("PipeOutputFactory") };
  const take = (list, kind) => {
    const used = { belt: 0, pipe: 0 };
    return list.map(([item, amount], idx) => {
      const fluid = !!data.items[item]?.liquid;
      const pool = fluid ? pipes[kind] : belts[kind];
      const port = pool[used[fluid ? "pipe" : "belt"]++];
      return { item, amount, fluid, port, idx };
    });
  };
  const ins = take(rec.in, "in"), outs = take(rec.out, "out");
  return { ins, outs, ok: [...ins, ...outs].every((x) => x.port) };
}

/** Can this recipe be blueprinted, and how many machines fit per module? */
export function moduleSpec(data, T, recipeId, designer = "mk3") {
  const rec = data.recipes[recipeId];
  const D = DESIGNERS[designer];
  const cls = MACHINE_CLASS[rec?.machine];
  if (!rec || !cls || !T.classes[cls]) return { ok: false, reason: "This machine type isn't supported in blueprints yet. Build it by hand from the Factory belts view." };
  const t = T.classes[cls];
  const ports = assignPorts(data, t, rec);
  if (!ports.ok) return { ok: false, reason: "Port data missing for this machine and recipe." };
  if (!T.recipes[recipeId]) return { ok: false, reason: "The in-game path of this recipe is unknown." };
  // Turn the machine so its inputs face -Y (the Refinery is built the other way round).
  const avgInY = ports.ins.reduce((s, p) => s + t.ports[p.port].local[1], 0) / Math.max(1, ports.ins.length);
  const rotation = avgInY > 0 ? YAW180 : IDENT;
  const [w] = data.machines[rec.machine].footprint;
  const pitch = Math.ceil((w * 100 + GAP) / 100) * 100;
  const perModule = Math.floor((D.size - 2 * EDGE) / pitch);
  if (perModule < 1) return { ok: false, reason: `Too wide for the ${D.name}; choose a bigger designer.` };
  return { ok: true, cls, pitch, perModule, ports, rotation };
}

/** Split a plan step into modules of at most `perModule` machines. */
export function splitModules(count, perModule) {
  const n = Math.ceil(count / perModule);
  const base = Math.floor(count / n), extra = count % n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

class Builder {
  constructor(T, startId = 2147400000) {
    this.T = T;
    this.objects = [];
    this.id = startId;
    this.costs = new Map();
    this.recipes = new Set();
    this.extent = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  }
  grow(p) {
    for (let i = 0; i < 3; i++) {
      this.extent.min[i] = Math.min(this.extent.min[i], p[i]);
      this.extent.max[i] = Math.max(this.extent.max[i], p[i]);
    }
  }
  cost(cls, times = 1) {
    for (const [item, amount] of this.T.buildCost[cls] || []) this.costs.set(item, (this.costs.get(item) || 0) + amount * times);
    const r = this.T.classes[cls]?.buildRecipe;
    if (r) this.recipes.add(r);
  }
  entity(cls, pos, extraProps = {}, special = null, rotation = IDENT) {
    const t = this.T.classes[cls];
    if (!t) throw new Error(`No template for ${cls}`);
    const inst = `Persistent_Level:PersistentLevel.${cls}_${this.id++}`;
    const oldPrefix = /Persistent_Level:PersistentLevel\.[A-Za-z0-9_]+_C_\d+/g;
    const fix = (o) => JSON.parse(JSON.stringify(o).replace(oldPrefix, (m) => (m.startsWith(`Persistent_Level:PersistentLevel.${cls}_`) ? inst : m)));
    const comps = t.components.map((c) => ({
      typePath: c.typePath,
      rootObject: LEVEL,
      instanceName: `${inst}.${c.name}`,
      properties: fix(clone(c.properties)),
      specialProperties: { type: "EmptySpecialProperties" },
      trailingData: c.trailingData || [0, 0, 0, 0],
      saveCustomVersion: 0,
      shouldMigrateObjectRefsToPersistent: false,
      parentEntityName: inst,
      type: "SaveComponent",
    }));
    const ent = {
      typePath: t.typePath,
      rootObject: LEVEL,
      instanceName: inst,
      properties: fix({ ...clone(t.properties), ...extraProps }),
      specialProperties: special || clone(t.specialProperties || { type: "EmptySpecialProperties" }),
      trailingData: [],
      saveCustomVersion: 0,
      shouldMigrateObjectRefsToPersistent: false,
      parentEntityName: "",
      type: "SaveEntity",
      needTransform: true,
      wasPlacedInLevel: false,
      parentObject: SUB,
      transform: { rotation: { ...rotation }, translation: vec(pos), scale3d: { x: 1, y: 1, z: 1 } },
      components: comps.map((c) => ({ levelName: LEVEL, pathName: c.instanceName })),
    };
    this.objects.push(ent, ...comps);
    this.grow(pos);
    return { ent, comps, inst, pos, rotation, cls, comp: (n) => comps.find((c) => c.instanceName.endsWith(`.${n}`)) };
  }
  port(e, name) {
    const p = this.T.classes[e.cls].ports?.[name];
    if (!p) throw new Error(`${e.cls} has no port ${name}`);
    return { world: add(e.pos, qrot(e.rotation, p.local)), dir: qrot(e.rotation, p.dir), comp: e.comp(name) };
  }
  connect(a, b) {
    const ta = clone(this.T.propTemplates.connected);
    ta.value = { levelName: LEVEL, pathName: b.instanceName };
    a.properties.mConnectedComponent = ta;
    const tb = clone(this.T.propTemplates.connected);
    tb.value = { levelName: LEVEL, pathName: a.instanceName };
    b.properties.mConnectedComponent = tb;
  }
  /** A belt or pipe from port A to port B (straight, or an S-curve between differently placed ends). */
  spline(cls, endNames, a, b) {
    const t = this.T.classes[cls];
    const d = sub(b.world, a.world);
    const L = len(d);
    const half = L / 2;
    const unit = (dir) => { const n = len(dir) || 1; return [dir[0] / n, dir[1] / n, dir[2] / n]; };
    const da = a.dir ? unit(a.dir) : unit(d);
    const db = b.dir ? unit(b.dir) : unit(d);
    const point = (loc, arrive, leave) => {
      const p = clone(t.splineTemplate);
      p.properties.Location.value = vec(loc);
      p.properties.ArriveTangent.value = vec(arrive);
      p.properties.LeaveTangent.value = vec(leave);
      return p;
    };
    const spline = clone(t.splineArrayTemplate);
    spline.values = [point([0, 0, 0], da, da.map((v) => v * half)), point(d, db.map((v) => v * half), db)];
    const e = this.entity(cls, a.world, { mSplineData: spline });
    this.grow(b.world);
    if (a.comp) this.connect(e.comp(endNames[0]), a.comp);
    if (b.comp) this.connect(e.comp(endNames[1]), b.comp);
    this.cost(cls, Math.max(1, Math.ceil(L / 100)));
    return { length: L, e };
  }
  belt(mk, a, b) { return this.spline(BELT_CLASS(mk), ["ConveyorAny0", "ConveyorAny1"], a, b); }
  pipe(mk, a, b) { return this.spline(PIPE_CLASS(mk), ["PipelineConnection0", "PipelineConnection1"], a, b); }
  wire(a, b) {
    const t = this.T.classes.Build_PowerLine_C;
    const wires = clone(t.wireTemplate);
    const inst = wires.values[0];
    const rel = sub(a.world, b.world);
    inst.properties.Locations[0].value = vec(a.world);
    inst.properties.Locations[1].value = vec(b.world);
    inst.properties.CachedRelativeLocations[0].value = vec(rel);
    inst.properties.CachedRelativeLocations[1].value = vec([0, 0, 0]);
    wires.values = [inst];
    const length = clone(t.lengthTemplate);
    length.value = len(rel);
    const special = {
      type: "PowerLineSpecialProperties",
      source: { levelName: LEVEL, pathName: a.comp.instanceName },
      target: { levelName: LEVEL, pathName: b.comp.instanceName },
    };
    const e = this.entity("Build_PowerLine_C", b.world, { mWireInstances: wires, mCachedLength: length }, special);
    for (const end of [a, b]) {
      const p = end.comp.properties.mWires || clone(this.T.propTemplates.wires);
      p.values = [...p.values, { levelName: LEVEL, pathName: e.inst }];
      end.comp.properties.mWires = p;
    }
    this.cost("Build_PowerLine_C");
    return e;
  }
  /** Move everything so the blueprint is centred on X and Y. */
  centre(extraX = []) {
    const ext = this.extent;
    const minX = Math.min(ext.min[0], ...extraX), maxX = Math.max(ext.max[0], ...extraX);
    const cx = (minX + maxX) / 2, cy = (ext.min[1] + ext.max[1]) / 2;
    const shift = (p) => ({ x: p.x - cx, y: p.y - cy, z: p.z });
    for (const o of this.objects) {
      if (o.transform) o.transform.translation = shift(o.transform.translation);
      if (o.typePath.endsWith("Build_PowerLine_C")) for (const l of o.properties.mWireInstances.values[0].properties.Locations) l.value = shift(l.value);
    }
    return { cx, cy, size: { x: maxX - minX, y: ext.max[1] - ext.min[1], z: ext.max[2] - ext.min[2] } };
  }
}

/**
 * Build one manifold module.
 * @param machines number of machines in this module
 * @param opts.rowRates { in: [...], out: [...] } rates for the whole row (sizes the manifolds)
 */
export function buildModule(data, T, recipeId, machines, opts = {}) {
  const designer = opts.designer || "mk3";
  const spec = moduleSpec(data, T, recipeId, designer);
  if (!spec.ok) throw new Error(spec.reason);
  const rec = data.recipes[recipeId];
  const clock = Math.min(1, Math.max(0.01, opts.clock ?? 1));
  const perMin = (60 / rec.time) * clock;
  const B = new Builder(T, opts.startId);
  const t = T.classes[spec.cls];
  const W = machines * spec.pitch + 2 * EDGE;
  const xLeft = -W / 2, xRight = W / 2;
  const xs = Array.from({ length: machines }, (_, i) => xLeft + EDGE + spec.pitch / 2 + i * spec.pitch);
  const rot = spec.rotation;
  const at = (portName) => qrot(rot, t.ports[portName].local);

  const extra = { mCurrentRecipe: { ...clone(T.propTemplates.recipe), value: { levelName: "", pathName: T.recipes[recipeId] } } };
  if (clock < 0.9999 && T.potentialTemplate) {
    extra.mCurrentPotential = { ...clone(T.potentialTemplate), name: "mCurrentPotential", value: clock };
    extra.mPendingPotential = { ...clone(T.potentialTemplate), name: "mPendingPotential", value: clock };
  }
  const ms = xs.map((x) => { const m = B.entity(spec.cls, [x, 0, 0], extra, null, rot); B.cost(spec.cls); return m; });
  const [fw, fl] = data.machines[rec.machine].footprint;
  for (const x of xs) { B.grow([x - fw * 50, -fl * 50, 0]); B.grow([x + fw * 50, fl * 50, 0]); }

  const lines = [];
  const minInY = Math.min(...spec.ports.ins.map((p) => at(p.port)[1]));
  const maxOutY = Math.max(...spec.ports.outs.map((p) => at(p.port)[1]));
  // Inputs: solids first (lowest), fluids after; outputs: fluids first (no climbing), solids after.
  const inOrder = [...spec.ports.ins].sort((a, b) => a.fluid - b.fluid);
  const outOrder = [...spec.ports.outs].sort((a, b) => b.fluid - a.fluid);

  const manifold = (p, j, side) => {
    const pl = at(p.port);
    const y = side === "in" ? minInY - MANIFOLD_OFFSET - MANIFOLD_STEP_Y * j : maxOutY + MANIFOLD_OFFSET + MANIFOLD_STEP_Y * j;
    const z = pl[2] + MANIFOLD_STEP_Z * j;
    const rowRate = (side === "in" ? opts.rowRates?.in?.[p.idx] : opts.rowRates?.out?.[p.idx]) ?? p.amount * perMin * machines;
    const perMachine = p.amount * perMin;
    if (p.fluid) {
      const feedMk = pipeMark(perMachine), mainMk = pipeMark(Math.min(rowRate, 600));
      const js = ms.map((m) => { const j2 = B.entity("Build_PipelineJunction_Cross_C", [m.pos[0] + pl[0], y, z]); B.cost("Build_PipelineJunction_Cross_C"); return j2; });
      js.forEach((jn, i) => side === "in"
        ? B.pipe(feedMk, B.port(jn, "Connection2"), B.port(ms[i], p.port))
        : B.pipe(feedMk, B.port(ms[i], p.port), B.port(jn, "Connection3")));
      for (let i = 0; i + 1 < js.length; i++) B.pipe(mainMk, B.port(js[i], "Connection1"), B.port(js[i + 1], "Connection0"));
      B.pipe(mainMk, { world: [xLeft + STUB_INSET, y, z], dir: [1, 0, 0] }, B.port(js[0], "Connection0"));
      B.pipe(mainMk, B.port(js[js.length - 1], "Connection1"), { world: [xRight - STUB_INSET, y, z], dir: [1, 0, 0] });
      lines.push({ kind: side, fluid: true, item: p.item, y, z, mk: mainMk, feedMk, rate: rowRate });
    } else {
      const feedMk = beltMark(perMachine), mainMk = beltMark(Math.min(rowRate, 1200));
      const node = side === "in" ? "Build_ConveyorAttachmentSplitter_C" : "Build_ConveyorAttachmentMerger_C";
      const ns = ms.map((m) => { const n = B.entity(node, [m.pos[0] + pl[0], y, z]); B.cost(node); return n; });
      ns.forEach((n, i) => side === "in"
        ? B.belt(feedMk, B.port(n, "Output2"), B.port(ms[i], p.port))
        : B.belt(feedMk, B.port(ms[i], p.port), B.port(n, "Input3")));
      for (let i = 0; i + 1 < ns.length; i++) B.belt(mainMk, B.port(ns[i], "Output1"), B.port(ns[i + 1], "Input1"));
      B.belt(mainMk, { world: [xLeft + STUB_INSET, y, z], dir: [1, 0, 0] }, B.port(ns[0], "Input1"));
      B.belt(mainMk, B.port(ns[ns.length - 1], "Output1"), { world: [xRight - STUB_INSET, y, z], dir: [1, 0, 0] });
      lines.push({ kind: side, fluid: false, item: p.item, y, z, mk: mainMk, feedMk, rate: rowRate });
    }
    return y;
  };
  inOrder.forEach((p, j) => manifold(p, j, "in"));
  let farY = Math.max(maxOutY, fl * 50);
  outOrder.forEach((p, k) => { farY = Math.max(farY, manifold(p, k, "out")); });

  // Power: a Mk.2 pole per two machines beyond the output side, chained.
  const poleCls = "Build_PowerPoleMk2_C";
  const poleY = farY + 300;
  const poles = [];
  for (let i = 0; i < ms.length; i += 2) {
    const x = i + 1 < ms.length ? (ms[i].pos[0] + ms[i + 1].pos[0]) / 2 : ms[i].pos[0];
    poles.push(B.entity(poleCls, [x, poleY, 0]));
    B.cost(poleCls);
  }
  const pconn = (e) => {
    const c = T.classes[e.cls].power;
    return { comp: e.comp(c.name), world: add(e.pos, qrot(e.rotation, c.local)) };
  };
  ms.forEach((m, i) => B.wire(pconn(m), pconn(poles[Math.floor(i / 2)])));
  for (let i = 0; i + 1 < poles.length; i++) B.wire(pconn(poles[i]), pconn(poles[i + 1]));

  const { cy, size } = B.centre([xLeft, xRight]);
  const D = DESIGNERS[designer];
  const fits = size.x <= D.size + 1 && size.y <= D.size + 1 && size.z <= D.size + 1;
  return {
    kind: "module",
    recipeId, machines, clock, designer, size, fits,
    lines: lines.map((l) => ({ ...l, y: l.y - cy })),
    objects: B.objects,
    costs: [...B.costs.entries()],
    buildRecipes: [...B.recipes],
    counts: countBy(B.objects),
  };
}

/**
 * A train station with its platforms, in a straight line, each with a
 * storage container belted to its lower port.
 * @param platforms [{ fluid: bool, load: bool, rate: per minute, item }]
 */
/**
 * Place a train station with its platforms into a builder.
 * opts.origin: where the station unit stands (cm); units follow along +X.
 * opts.flip: turn the whole station round, so the platforms lie on the -Y side of the track.
 * opts.containers: an Industrial Storage Container belted to each freight platform.
 * Returns notes for the player.
 */
export function placeStation(B, T, platforms, opts = {}) {
  const G = T.stationGeometry;
  const origin = opts.origin || [0, 0, 0];
  const flip = !!opts.flip;
  const rot = flip ? YAW180 : IDENT;
  const n = platforms.length + 1;
  // flipped units face -X, so their "next" unit lies at -X: place them from the far end back
  const unitX = (i) => origin[0] + (flip ? (n - 1 - i) : i) * G.unitLength;
  const off = (v) => (flip ? [-v[0], -v[1], v[2]] : v);
  const R = T.railTemplates;
  const units = [];
  const unitCls = ["Build_TrainStation_C", ...platforms.map((p) => (p.fluid ? "Build_TrainDockingStationLiquid_C" : "Build_TrainDockingStation_C"))];
  unitCls.forEach((cls, i) => {
    const x = unitX(i);
    // the unit's own 16 m track piece
    const tcls = "Build_RailroadTrackIntegrated_C";
    const tt = T.classes[tcls];
    const spline = clone(tt.splineArrayTemplate);
    const pt = (loc, tan) => { const p = clone(tt.splineTemplate); p.properties.Location.value = vec(loc); p.properties.ArriveTangent.value = vec(tan); p.properties.LeaveTangent.value = vec(tan); return p; };
    const tan = [-G.unitLength * 0.75, 0, 0];
    spline.values = [pt([0, 0, 0], tan), pt([-G.unitLength, 0, 0], tan)];
    const to = off(G.trackOffset);
    const track = B.entity(tcls, [x + to[0], origin[1] + to[1], origin[2] + to[2]], { mSplineData: spline }, null, rot);
    B.grow([x - G.unitLength / 2, origin[1] + (flip ? 500 : -500), origin[2]]);
    const props = { mRailroadTrack: { ...clone(R.railroadTrack), value: { levelName: LEVEL, pathName: track.inst } } };
    const p = platforms[i - 1];
    if (p && p.load && R.loadMode) props.mIsInLoadMode = { ...clone(R.loadMode), value: true };
    const unit = B.entity(cls, [x, origin[1], origin[2]], props, null, rot);
    B.cost(cls);
    units.push({ unit, track, platform: p });
  });
  // Links between neighbours: platform connections and track connections.
  const setRef = (comp, key, tmpl, path) => { comp.properties[key] = { ...clone(tmpl), value: { levelName: LEVEL, pathName: path } }; };
  units.forEach(({ unit, track }, i) => {
    const pc0 = unit.comp("PlatformConnection0"), pc1 = unit.comp("PlatformConnection1");
    setRef(pc0, "mRailroadTrackConnection", R.trackConnection, `${track.inst}.TrackConnection0`);
    setRef(pc1, "mRailroadTrackConnection", R.trackConnection, `${track.inst}.TrackConnection1`);
    pc1.properties.mComponentDirection = { ...clone(R.componentDirection), value: true };
    if (i > 0) setRef(pc1, "platformOwner", R.platformOwner, unit.inst);
    const next = units[i + 1];
    if (next) {
      setRef(pc0, "mConnectedTo", R.connectedTo, `${next.unit.inst}.PlatformConnection1`);
      setRef(next.unit.comp("PlatformConnection1"), "mConnectedTo", R.connectedTo, `${unit.inst}.PlatformConnection0`);
      const a = track.comp("TrackConnection0"), b = next.track.comp("TrackConnection1");
      a.properties.mConnectedComponents = { ...clone(R.trackConnected), values: [{ levelName: LEVEL, pathName: b.instanceName }] };
      b.properties.mConnectedComponents = { ...clone(R.trackConnected), values: [{ levelName: LEVEL, pathName: a.instanceName }] };
    }
  });
  // Buffers: an Industrial Storage Container per freight platform.
  const notes = [];
  if (opts.containers === false) {
    if (platforms.length) notes.push("Belt your items into the platforms' ports on the outer side (or put an Industrial Storage Container there).");
    return notes;
  }
  units.forEach(({ unit, platform }, i) => {
    if (!platform) return;
    if (platform.fluid) { notes.push(`Platform ${i} carries fluid: pipe it to your fluid buffer by hand.`); return; }
    const mk = beltMark(Math.min(platform.rate || 1200, 1200));
    const x = unit.pos[0];
    const at = (dx, dy, dz) => { const v = off([dx, dy, dz]); return [x + v[0], origin[1] + v[1], origin[2] + v[2]]; };
    const yaw = (q) => (flip ? (q === YAW180 ? IDENT : YAW180) : q);
    const dirY = (d) => [0, flip ? -d : d, 0];
    if (platform.load) {
      const c = B.entity("Build_StorageContainerMk2_C", at(-300, 2200, 0), {}, null, yaw(YAW180));
      B.cost("Build_StorageContainerMk2_C");
      B.belt(mk, B.port(c, "Output1"), B.port(unit, "Input0"));
      B.belt(mk, { world: at(-300, 3000, 100), dir: dirY(-1) }, B.port(c, "Input0"));
    } else {
      const c = B.entity("Build_StorageContainerMk2_C", at(300, 2200, 0), {}, null, yaw(IDENT));
      B.cost("Build_StorageContainerMk2_C");
      B.belt(mk, B.port(unit, "Output0"), B.port(c, "Input0"));
      B.belt(mk, B.port(c, "Output1"), { world: at(300, 3000, 100), dir: dirY(1) });
    }
  });
  return notes;
}


export function buildStation(T, platforms, opts = {}) {
  const B = new Builder(T, opts.startId ?? 2147300000);
  const notes = placeStation(B, T, platforms, { containers: true });
  B.cost("Build_RailroadTrackIntegrated_C", 0);
  const { size } = B.centre();
  const dims = { x: Math.max(1, Math.ceil(size.x / 800)), y: Math.max(1, Math.ceil(size.y / 800)), z: Math.max(1, Math.ceil(Math.max(size.z, 800) / 800)) };
  const designer = Object.entries(DESIGNERS).find(([, d]) => size.x <= d.size + 1 && size.y <= d.size + 1)?.[0] || null;
  return {
    kind: "station",
    platforms: platforms.length,
    size, designer, oversized: !designer, dims: designer ? null : dims,
    notes,
    objects: B.objects,
    costs: [...B.costs.entries()],
    buildRecipes: [...B.recipes],
    counts: countBy(B.objects),
  };
}

function countBy(objects) {
  const c = {};
  for (const o of objects) if (o.type === "SaveEntity") { const k = o.typePath.split(".").pop(); c[k] = (c[k] || 0) + 1; }
  return c;
}

/** Turn a module or station into the parser's blueprint object. */
export function toBlueprint(T, mod, name, description) {
  const dim = mod.dims || (() => { const d = DESIGNERS[mod.designer].dim; return { x: d, y: d, z: d }; })();
  const config = clone(T.config);
  config.description = description.slice(0, 1000);
  return {
    name,
    compressionInfo: clone(T.compressionInfo),
    header: {
      ...T.header,
      designerDimension: dim,
      recipeReferences: mod.buildRecipes.map((p) => ({ levelName: "", pathName: p })),
      itemCosts: mod.costs.filter(([i, n]) => T.items[i] && n > 0).map(([i, n]) => [{ levelName: "", pathName: T.items[i] }, Math.ceil(n)]),
    },
    config,
    objects: mod.objects,
  };
}

/** Serialise to the two blueprint files. */
export function writeBlueprintFiles(Parser, blueprint) {
  let header = null;
  const chunks = [];
  const summary = Parser.WriteBlueprintFiles(blueprint, (h) => { header = h; }, (c) => { chunks.push(c); });
  const total = header.length + chunks.reduce((s, c) => s + c.length, 0);
  const sbp = new Uint8Array(total);
  let off = 0;
  for (const part of [header, ...chunks]) { sbp.set(part, off); off += part.length; }
  return { sbp, sbpcfg: new Uint8Array(summary.configFileBinary) };
}

/** File-safe blueprint name. */
export function blueprintName(prefix, recipeName, index, total) {
  const clean = (s) => s.replace(/[^A-Za-z0-9 _-]+/g, "").replace(/\s+/g, " ").trim();
  return clean(`${prefix} ${recipeName}${total > 1 ? ` ${index + 1} of ${total}` : ""}`).slice(0, 60);
}

/* ---------- a tiny store-only ZIP writer ---------- */
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zip(files) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true); local.setUint32(14, crc, true); local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true); local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * Blueprints for every plan step. Identical modules are generated once and
 * placed several times.
 */
export function planBlueprints(data, T, plan, designer = "mk3") {
  return plan.steps.map((step) => {
    const spec = moduleSpec(data, T, step.recipe, designer);
    if (!spec.ok) return { step, ok: false, reason: spec.reason };
    const counts = splitModules(step.count, spec.perModule);
    const rowRates = { in: step.inputs.map((i) => i.rate), out: step.outputs.map((o) => o.rate) };
    const variants = [...new Set(counts)].sort((a, b) => b - a).map((n) => ({
      n,
      times: counts.filter((c) => c === n).length,
      mod: buildModule(data, T, step.recipe, n, { designer, clock: step.clock, rowRates }),
    }));
    return { step, ok: true, spec, counts, variants };
  });
}

/**
 * Lay the modules out on square floors: one row per recipe (wrapping if
 * long), modules side by side with a 2 m gap for the joining belts.
 * Rows that can't be blueprinted get a footprint estimate.
 * All sizes in metres.
 */
export function placementPlan(data, bps, { maxSide = 160, moduleGap = 2, rowGap = 4 } = {}) {
  const rows = [];
  for (const b of bps) {
    let mods;
    if (b.ok) {
      mods = b.counts.map((n) => {
        const v = b.variants.find((x) => x.n === n);
        return { w: Math.ceil(v.mod.size.x / 100), d: Math.ceil(v.mod.size.y / 100), machines: n, bp: true, variant: n };
      });
    } else {
      const [fw, fl] = data.machines[b.step.machine]?.footprint || [10, 10];
      const perRow = Math.max(1, Math.floor((maxSide - 8) / (fw + 2)));
      mods = [];
      for (let left = b.step.count; left > 0; left -= perRow) {
        const n = Math.min(left, perRow);
        mods.push({ w: n * (fw + 2) + 4, d: fl + 14, machines: n, bp: false });
      }
    }
    // wrap long rows
    let cur = { step: b.step, ok: b.ok, mods: [], w: 0, d: 0 };
    for (const m of mods) {
      if (cur.mods.length && cur.w + moduleGap + m.w > maxSide - 8) { rows.push(cur); cur = { step: b.step, ok: b.ok, mods: [], w: 0, d: 0 }; }
      m.x = cur.w + (cur.mods.length ? moduleGap : 0);
      cur.w = m.x + m.w;
      cur.d = Math.max(cur.d, m.d);
      cur.mods.push(m);
    }
    if (cur.mods.length) rows.push(cur);
  }
  const floors = [{ rows: [], d: 0 }];
  for (const r of rows) {
    let f = floors[floors.length - 1];
    if (f.rows.length && f.d + rowGap + r.d > maxSide - 8) { f = { rows: [], d: 0 }; floors.push(f); }
    r.y = f.d + (f.rows.length ? rowGap : 0) + 4;
    r.x = 4;
    f.d = r.y + r.d - 4;
    f.rows.push(r);
  }
  const need = Math.max(40, ...rows.map((r) => r.w + 8), ...floors.map((f) => f.d + 8));
  const side = Math.ceil(need / 8) * 8;
  return { side, floors, foundations: (side / 8) ** 2 * floors.length };
}

/** The blueprint builder, for other generators (the rail kit). */
export { Builder };
