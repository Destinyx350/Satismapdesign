// Satisfactory blueprint generator. Builds manifold modules (machines with
// their recipe and clock, splitter and merger manifolds, belts, power poles
// and wires) as real .sbp/.sbpcfg files using measured port positions.
// Units inside blueprints are centimetres; items flow along +Y into each
// machine and the manifolds run along +X.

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
};
const EDGE = 300;          // space at each end for belt stubs
const GAP = 200;           // space between machines
const MANIFOLD_OFFSET = 400; // first manifold distance from the ports
const MANIFOLD_STEP_Y = 550; // extra distance per further manifold
const MANIFOLD_STEP_Z = 350; // extra height per further manifold (feed belts pass over lower manifolds)
const STUB_INSET = 50;     // open belt ends stop this far inside the edge
const LEVEL = "Persistent_Level";
const SUB = { levelName: LEVEL, pathName: "Persistent_Level:PersistentLevel.BuildableSubsystem" };

const clone = (o) => JSON.parse(JSON.stringify(o));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const len = (v) => Math.hypot(v[0], v[1], v[2]);
const vec = (v) => ({ x: v[0], y: v[1], z: v[2] });

export function beltMark(rate) {
  for (const [cap, mk] of BELTS) if (rate <= cap + 1e-9) return mk;
  return 6;
}

/** Can this recipe be blueprinted, and how many machines fit per module? */
export function moduleSpec(data, T, recipeId, designer = "mk3") {
  const rec = data.recipes[recipeId];
  const D = DESIGNERS[designer];
  const cls = MACHINE_CLASS[rec?.machine];
  if (!rec || !cls || !T.classes[cls]) return { ok: false, reason: "This machine type isn't supported in blueprints yet. Build it by hand from the Factory belts view." };
  const fluids = [...rec.in, ...rec.out].filter(([i]) => data.items[i]?.liquid);
  if (fluids.length) return { ok: false, reason: "Uses fluids: pipes aren't generated yet. Build this row by hand." };
  const t = T.classes[cls];
  const inPorts = Object.keys(t.ports).filter((p) => p.startsWith("Input")).sort();
  const outPorts = Object.keys(t.ports).filter((p) => p.startsWith("Output")).sort();
  if (inPorts.length < rec.in.length || outPorts.length < rec.out.length) return { ok: false, reason: "Port data missing for this machine." };
  if (!T.recipes[recipeId]) return { ok: false, reason: "The in-game path of this recipe is unknown." };
  const [w] = data.machines[rec.machine].footprint;
  const pitch = Math.ceil((w * 100 + GAP) / 100) * 100;
  const perModule = Math.floor((D.size - 2 * EDGE) / pitch);
  if (perModule < 1) return { ok: false, reason: `Too wide for the ${D.name}; choose a bigger designer.` };
  return { ok: true, cls, pitch, perModule, inPorts: inPorts.slice(0, rec.in.length), outPorts: outPorts.slice(0, rec.out.length) };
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
  grow(p, pad = 0) {
    for (let i = 0; i < 3; i++) {
      this.extent.min[i] = Math.min(this.extent.min[i], p[i] - (i < 2 ? pad : 0));
      this.extent.max[i] = Math.max(this.extent.max[i], p[i] + pad);
    }
  }
  cost(cls, times = 1) {
    for (const [item, amount] of this.T.buildCost[cls] || []) this.costs.set(item, (this.costs.get(item) || 0) + amount * times);
    const r = this.T.classes[cls]?.buildRecipe;
    if (r) this.recipes.add(r);
  }
  entity(cls, pos, extraProps = {}, special = null) {
    const t = this.T.classes[cls];
    const inst = `Persistent_Level:PersistentLevel.${cls}_${this.id++}`;
    const comps = t.components.map((c) => ({
      typePath: c.typePath,
      rootObject: LEVEL,
      instanceName: `${inst}.${c.name}`,
      properties: clone(c.properties),
      specialProperties: { type: "EmptySpecialProperties" },
      trailingData: c.trailingData || [0, 0, 0, 0],
      saveCustomVersion: 0,
      shouldMigrateObjectRefsToPersistent: false,
      parentEntityName: inst,
      type: "SaveComponent",
    }));
    // Components that point at their own parent's inventory need the new name.
    const oldPrefix = /Persistent_Level:PersistentLevel\.[A-Za-z0-9_]+_C_\d+/g;
    const fix = (o) => JSON.parse(JSON.stringify(o).replace(oldPrefix, (m) => (m.startsWith(`Persistent_Level:PersistentLevel.${cls}_`) ? inst : m)));
    const props = fix({ ...clone(t.properties), ...extraProps });
    const ent = {
      typePath: t.typePath,
      rootObject: LEVEL,
      instanceName: inst,
      properties: props,
      specialProperties: special || clone(t.specialProperties || { type: "EmptySpecialProperties" }),
      trailingData: [],
      saveCustomVersion: 0,
      shouldMigrateObjectRefsToPersistent: false,
      parentEntityName: "",
      type: "SaveEntity",
      needTransform: true,
      wasPlacedInLevel: false,
      parentObject: SUB,
      transform: { rotation: { x: 0, y: 0, z: 0, w: 1 }, translation: vec(pos), scale3d: { x: 1, y: 1, z: 1 } },
      components: comps.map((c) => ({ levelName: LEVEL, pathName: c.instanceName })),
    };
    for (const c of comps) c.properties = fix(c.properties);
    this.objects.push(ent, ...comps);
    this.grow(pos);
    return { ent, comps, inst, pos, comp: (n) => comps.find((c) => c.instanceName.endsWith(`.${n}`)) };
  }
  port(e, name) {
    const p = this.T.classes[e.ent.typePath.split(".").pop()].ports?.[name];
    return { world: add(e.pos, p.local), dir: p.dir, comp: e.comp(name) };
  }
  connect(a, b) {
    const ta = clone(this.T.propTemplates.connected);
    ta.value = { levelName: LEVEL, pathName: b.instanceName };
    a.properties.mConnectedComponent = ta;
    const tb = clone(this.T.propTemplates.connected);
    tb.value = { levelName: LEVEL, pathName: a.instanceName };
    b.properties.mConnectedComponent = tb;
  }
  /** A belt from port A (output side) to port B (input side). */
  belt(mk, a, b) {
    const cls = `Build_ConveyorBeltMk${mk}_C`;
    const t = this.T.classes[cls];
    const d = sub(b.world, a.world);
    const L = len(d);
    const half = L / 2;
    const tan = (dir) => { const n = len(dir) || 1; return [dir[0] / n, dir[1] / n, dir[2] / n]; };
    const da = a.dir ? tan(a.dir) : tan(d);
    const db = b.dir ? tan(b.dir) : tan(d);
    const point = (loc, arrive, leave) => {
      const p = clone(t.splineTemplate);
      p.properties.Location.value = vec(loc);
      p.properties.ArriveTangent.value = vec(arrive);
      p.properties.LeaveTangent.value = vec(leave);
      return p;
    };
    const spline = clone(t.splineArrayTemplate);
    spline.values = [
      point([0, 0, 0], da, da.map((v) => v * half)),
      point(d, db.map((v) => v * half), db),
    ];
    const e = this.entity(cls, a.world, { mSplineData: spline });
    this.grow(b.world);
    if (a.comp) this.connect(e.comp("ConveyorAny0"), a.comp);
    if (b.comp) this.connect(e.comp("ConveyorAny1"), b.comp);
    this.cost(cls, Math.max(1, Math.ceil(L / 100)));
    return { length: L, e };
  }
  wire(a, b) {
    // a and b: { comp, world }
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
}

/**
 * Build one manifold module.
 * @param machines number of machines in this module
 * @param rates { in: [rate per minute per ingredient for the whole row], out: [...] }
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

  // Machines with recipe and clock.
  const extra = { mCurrentRecipe: { ...clone(T.propTemplates.recipe), value: { levelName: "", pathName: T.recipes[recipeId] } } };
  if (clock < 0.9999 && T.potentialTemplate) {
    extra.mCurrentPotential = { ...clone(T.potentialTemplate), name: "mCurrentPotential", value: clock };
    extra.mPendingPotential = { ...clone(T.potentialTemplate), name: "mPendingPotential", value: clock };
  }
  const ms = xs.map((x) => { const m = B.entity(spec.cls, [x, 0, 0], extra); B.cost(spec.cls); return m; });
  const [fw, fl] = data.machines[rec.machine].footprint;
  for (const x of xs) { B.grow([x - fw * 50, -fl * 50, 0]); B.grow([x + fw * 50, fl * 50, 0]); }

  const lines = [];
  // Input manifolds: one per ingredient, further out and higher for each extra one.
  spec.inPorts.forEach((portName, j) => {
    const pl = t.ports[portName].local;
    const y = pl[1] - MANIFOLD_OFFSET - MANIFOLD_STEP_Y * j;
    const z = pl[2] + MANIFOLD_STEP_Z * j;
    const rowRate = (opts.rowRates?.in?.[j]) ?? rec.in[j][1] * perMin * machines;
    const feedMk = beltMark(rec.in[j][1] * perMin);
    const mainMk = beltMark(Math.min(rowRate, 1200));
    const sps = ms.map((m) => { const s = B.entity("Build_ConveyorAttachmentSplitter_C", [m.pos[0] + pl[0], y, z]); B.cost("Build_ConveyorAttachmentSplitter_C"); return s; });
    sps.forEach((s, i) => B.belt(feedMk, B.port(s, "Output2"), B.port(ms[i], portName)));
    for (let i = 0; i + 1 < sps.length; i++) B.belt(mainMk, B.port(sps[i], "Output1"), B.port(sps[i + 1], "Input1"));
    B.belt(mainMk, { world: [xLeft + STUB_INSET, y, z], dir: [1, 0, 0] }, B.port(sps[0], "Input1"));
    B.belt(mainMk, B.port(sps[sps.length - 1], "Output1"), { world: [xRight - STUB_INSET, y, z], dir: [1, 0, 0] });
    lines.push({ kind: "in", item: rec.in[j][0], y, z, mk: mainMk, feedMk, rate: rowRate });
  });

  // Output manifolds: merger chains.
  let farY = 0;
  spec.outPorts.forEach((portName, k) => {
    const pl = t.ports[portName].local;
    const y = pl[1] + MANIFOLD_OFFSET + MANIFOLD_STEP_Y * k;
    const z = pl[2] + MANIFOLD_STEP_Z * k;
    farY = Math.max(farY, y);
    const rowRate = (opts.rowRates?.out?.[k]) ?? rec.out[k][1] * perMin * machines;
    const feedMk = beltMark(rec.out[k][1] * perMin);
    const mainMk = beltMark(Math.min(rowRate, 1200));
    const mgs = ms.map((m) => { const g = B.entity("Build_ConveyorAttachmentMerger_C", [m.pos[0] + pl[0], y, z]); B.cost("Build_ConveyorAttachmentMerger_C"); return g; });
    mgs.forEach((g, i) => B.belt(feedMk, B.port(ms[i], portName), B.port(g, "Input3")));
    for (let i = 0; i + 1 < mgs.length; i++) B.belt(mainMk, B.port(mgs[i], "Output1"), B.port(mgs[i + 1], "Input1"));
    B.belt(mainMk, { world: [xLeft + STUB_INSET, y, z], dir: [1, 0, 0] }, B.port(mgs[0], "Input1"));
    B.belt(mainMk, B.port(mgs[mgs.length - 1], "Output1"), { world: [xRight - STUB_INSET, y, z], dir: [1, 0, 0] });
    lines.push({ kind: "out", item: rec.out[k][0], y, z, mk: mainMk, feedMk, rate: rowRate });
  });

  // Power: a Mk.2 pole per two machines beyond the output manifold, chained.
  const poleCls = "Build_PowerPoleMk2_C";
  const poleY = farY + 300;
  const poles = [];
  for (let i = 0; i < ms.length; i += 2) {
    const x = i + 1 < ms.length ? (ms[i].pos[0] + ms[i + 1].pos[0]) / 2 : ms[i].pos[0];
    const p = B.entity(poleCls, [x, poleY, 0]);
    B.cost(poleCls);
    poles.push(p);
  }
  const pconn = (e) => {
    const c = T.classes[e.ent.typePath.split(".").pop()].power;
    return { comp: e.comp(c.name), world: add(e.pos, c.local) };
  };
  ms.forEach((m, i) => B.wire(pconn(m), pconn(poles[Math.floor(i / 2)])));
  for (let i = 0; i + 1 < poles.length; i++) B.wire(pconn(poles[i]), pconn(poles[i + 1]));

  // Centre the module in the designer.
  const ext = B.extent;
  const cx = (Math.min(ext.min[0], xLeft) + Math.max(ext.max[0], xRight)) / 2;
  const cy = (ext.min[1] + ext.max[1]) / 2;
  const shift = (p) => ({ x: p.x - cx, y: p.y - cy, z: p.z });
  for (const o of B.objects) {
    if (o.transform) o.transform.translation = shift(o.transform.translation);
    if (o.typePath.endsWith("Build_PowerLine_C")) {
      const L = o.properties.mWireInstances.values[0].properties.Locations;
      for (const l of L) l.value = shift(l.value);
    }
  }
  const size = { x: Math.max(ext.max[0], xRight) - Math.min(ext.min[0], xLeft), y: ext.max[1] - ext.min[1], z: ext.max[2] - ext.min[2] };
  const D = DESIGNERS[designer];
  const fits = size.x <= D.size + 1 && size.y <= D.size + 1 && size.z <= D.size + 1;

  return {
    recipeId,
    machines,
    clock,
    designer,
    size,
    fits,
    lines: lines.map((l) => ({ ...l, y: l.y - cy })),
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

/** Turn a module into the parser's blueprint object. */
export function toBlueprint(T, mod, name, description) {
  const D = DESIGNERS[mod.designer];
  const config = clone(T.config);
  config.description = description.slice(0, 1000);
  return {
    name,
    compressionInfo: clone(T.compressionInfo),
    header: {
      ...T.header,
      designerDimension: { x: D.dim, y: D.dim, z: D.dim },
      recipeReferences: mod.buildRecipes.map((p) => ({ levelName: "", pathName: p })),
      itemCosts: mod.costs.filter(([i]) => T.items[i]).map(([i, n]) => [{ levelName: "", pathName: T.items[i] }, Math.ceil(n)]),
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
