// Production planner: turns "I want X per minute" into machines, recipes,
// raw resources and power, using linear programming over every recipe.
import { solveLP } from "./simplex.js";

export const MAX_CLOCK = 2.5; // 250% with 3 power shards
export const SLOOP_SLOTS = {
  Desc_ConstructorMk1_C: 1, Desc_SmelterMk1_C: 1, Desc_AssemblerMk1_C: 2, Desc_FoundryMk1_C: 2,
  Desc_OilRefinery_C: 2, Desc_Packager_C: 0, Desc_ManufacturerMk1_C: 4, Desc_Blender_C: 4,
  Desc_HadronCollider_C: 4, Desc_Converter_C: 2, Desc_QuantumEncoder_C: 4,
};
export const BELTS = [
  { name: "Mk.1", rate: 60 }, { name: "Mk.2", rate: 120 }, { name: "Mk.3", rate: 270 },
  { name: "Mk.4", rate: 480 }, { name: "Mk.5", rate: 780 }, { name: "Mk.6", rate: 1200 },
];
export const PIPES = [{ name: "Mk.1", rate: 300 }, { name: "Mk.2", rate: 600 }];

/** Per-minute inputs/outputs of one machine running a recipe. */
export function machineRates(recipe, clock = 1, sloopFraction = 0) {
  const perMin = (60 / recipe.time) * clock;
  const outMult = 1 + sloopFraction; // full somersloops double output
  return {
    inputs: recipe.in.map(([item, a]) => ({ item, rate: a * perMin })),
    outputs: recipe.out.map(([item, a]) => ({ item, rate: a * perMin * outMult })),
  };
}

/** Average power (MW) of one machine running a recipe. */
export function machinePower(data, recipe, clock = 1, sloopFraction = 0) {
  const m = data.machines[recipe.machine];
  const base = recipe.power ? (recipe.power[0] + recipe.power[1]) / 2 : m.power;
  const exp = m.exp || 1.321929;
  return base * Math.pow(clock, exp) * Math.pow(1 + sloopFraction, 2);
}

export function beltFor(rate, liquid = false) {
  const tiers = liquid ? PIPES : BELTS;
  for (const t of tiers) if (rate <= t.rate + 1e-9) return { tier: t.name, lines: 1, cap: t.rate };
  const top = tiers[tiers.length - 1];
  return { tier: top.name, lines: Math.ceil(rate / top.rate - 1e-9), cap: top.rate };
}

export function isRaw(data, item) {
  return Object.prototype.hasOwnProperty.call(data.resources, item);
}

/** Resource weights: scarcer resources cost more. */
export function resourceWeights(data) {
  const w = {};
  const iron = data.resources.Desc_OreIron_C?.limit || 92100;
  for (const [r, v] of Object.entries(data.resources)) {
    if (r === "Desc_Water_C") w[r] = 0.02;
    else w[r] = v.limit > 0 ? iron / v.limit : 1;
  }
  return w;
}

/** Default recipe set: every standard recipe, no alternates, no converter recipes. */
export function defaultRecipeSet(data) {
  return new Set(Object.entries(data.recipes).filter(([, r]) => !r.alt && !r.converter).map(([k]) => k));
}

export function allRecipeSet(data, { converter = false } = {}) {
  return new Set(Object.entries(data.recipes).filter(([, r]) => converter || !r.converter).map(([k]) => k));
}

/**
 * Solve a production plan.
 * @param data game data
 * @param opts.targets {itemId: perMinute}
 * @param opts.recipes Set of enabled recipe ids
 * @param opts.mode "resources" | "power" | "balanced"
 * @param opts.limits {resourceId: maxPerMinute} (defaults to world limits)
 * @param opts.supplies {itemId: perMinute} items already available for free
 */
export function solvePlan(data, opts) {
  const targets = opts.targets || {};
  const enabled = opts.recipes || defaultRecipeSet(data);
  const mode = opts.mode || "resources";
  const limits = { ...Object.fromEntries(Object.entries(data.resources).map(([k, v]) => [k, v.limit])), ...(opts.limits || {}) };
  const supplies = opts.supplies || {};
  const weights = resourceWeights(data);

  // Which items can be made at all from raw resources + supplies with the enabled recipes?
  const available = new Set(Object.keys(data.resources).filter((r) => (limits[r] ?? 0) > 0));
  for (const [it, rate] of Object.entries(supplies)) if (rate > 0) available.add(it);
  let usable = [...enabled].filter((r) => data.recipes[r]);
  for (let changed = true; changed;) {
    changed = false;
    for (const r of usable) {
      const rec = data.recipes[r];
      if (rec.in.every(([i]) => available.has(i))) {
        for (const [o] of rec.out) if (!available.has(o)) { available.add(o); changed = true; }
      }
    }
  }
  const recipeIds = usable.filter((r) => data.recipes[r].in.every(([i]) => available.has(i)));
  const unreachable = Object.keys(targets).filter((t) => targets[t] > 0 && !available.has(t));
  if (unreachable.length) return { ok: false, status: "unreachable", unreachable };

  const itemIds = [...available];
  const itemIndex = new Map(itemIds.map((id, i) => [id, i]));

  // Variables: recipes, raw resources, free supplies.
  const vars = [];
  for (const r of recipeIds) vars.push({ kind: "recipe", id: r });
  for (const r of Object.keys(data.resources)) if (itemIndex.has(r)) vars.push({ kind: "raw", id: r });
  for (const [it, rate] of Object.entries(supplies)) if (rate > 0 && itemIndex.has(it) && !isRaw(data, it)) vars.push({ kind: "supply", id: it, cap: rate });

  const n = vars.length;
  const c = new Float64Array(n);
  const rows = itemIds.map(() => new Float64Array(n));
  const b = itemIds.map((id) => targets[id] || 0);
  const extraRows = [];
  const extraB = [];

  vars.forEach((v, j) => {
    if (v.kind === "recipe") {
      const rec = data.recipes[v.id];
      const { inputs, outputs } = machineRates(rec);
      for (const { item, rate } of inputs) rows[itemIndex.get(item)][j] -= rate;
      for (const { item, rate } of outputs) rows[itemIndex.get(item)][j] += rate;
      const p = machinePower(data, rec);
      const machineCost = 0.05;
      if (mode === "power") c[j] = p * 1 + machineCost;
      else if (mode === "balanced") c[j] = p * 0.2 + machineCost;
      else c[j] = p * 0.0005 + machineCost * 0.02;
    } else if (v.kind === "raw") {
      rows[itemIndex.get(v.id)][j] = 1;
      c[j] = mode === "power" ? weights[v.id] * 0.05 : weights[v.id];
      const lim = limits[v.id];
      if (Number.isFinite(lim) && lim < 1e12) {
        const row = new Float64Array(n);
        row[j] = -1;
        extraRows.push(row);
        extraB.push(-lim);
      }
    } else if (v.kind === "supply") {
      rows[itemIndex.get(v.id)][j] = 1;
      c[j] = 0;
      const row = new Float64Array(n);
      row[j] = -1;
      extraRows.push(row);
      extraB.push(-v.cap);
    }
  });

  const res = solveLP(c, [...rows, ...extraRows], [...b, ...extraB]);
  if (res.status !== "optimal") return { ok: false, status: res.status };

  const x = res.x;
  const plan = {
    ok: true,
    targets,
    steps: [],
    raw: {},
    supplies: {},
    missing: {},
    byproducts: {},
    power: 0,
    machinesByType: {},
    flows: {},
  };
  const produced = {};
  const consumed = {};
  vars.forEach((v, j) => {
    const val = x[j];
    if (val < 1e-5) return;
    if (v.kind === "recipe") {
      const rec = data.recipes[v.id];
      const count = Math.ceil(val - 1e-6);
      const clock = val / count;
      const { inputs, outputs } = machineRates(rec, val);
      const power = count * machinePower(data, rec, clock);
      plan.steps.push({ recipe: v.id, name: rec.name, alt: rec.alt, machine: rec.machine, exact: val, count, clock, inputs, outputs, power });
      plan.power += power;
      plan.machinesByType[rec.machine] = (plan.machinesByType[rec.machine] || 0) + count;
      for (const o of outputs) produced[o.item] = (produced[o.item] || 0) + o.rate;
      for (const i of inputs) consumed[i.item] = (consumed[i.item] || 0) + i.rate;
    } else if (v.kind === "raw") {
      plan.raw[v.id] = val;
    } else if (v.kind === "supply") {
      plan.supplies[v.id] = val;
    }
  });
  for (const item of new Set([...Object.keys(produced), ...Object.keys(plan.raw), ...Object.keys(plan.supplies)])) {
    const inflow = (produced[item] || 0) + (plan.raw[item] || 0) + (plan.supplies[item] || 0) + (plan.missing[item] || 0);
    const outflow = (consumed[item] || 0) + (targets[item] || 0);
    const surplus = inflow - outflow;
    plan.flows[item] = { produced: produced[item] || 0, consumed: consumed[item] || 0 };
    if (surplus > 1e-3 && !targets[item]) plan.byproducts[item] = surplus;
  }
  plan.steps.sort((a, b) => stepDepth(data, a) - stepDepth(data, b) || a.name.localeCompare(b.name));
  plan.objective = res.objective;
  return plan;
}

const MACHINE_ORDER = [
  "Desc_SmelterMk1_C", "Desc_FoundryMk1_C", "Desc_OilRefinery_C", "Desc_Packager_C", "Desc_ConstructorMk1_C",
  "Desc_AssemblerMk1_C", "Desc_Blender_C", "Desc_ManufacturerMk1_C", "Desc_Converter_C",
  "Desc_HadronCollider_C", "Desc_QuantumEncoder_C",
];
function stepDepth(data, step) {
  const i = MACHINE_ORDER.indexOf(step.machine);
  return i < 0 ? 99 : i;
}

/** Recipes that produce an item. */
export function recipesFor(data, item) {
  return Object.entries(data.recipes).filter(([, r]) => r.out.some(([i]) => i === item)).map(([id, r]) => ({ id, ...r }));
}

/** Recipes that consume an item. */
export function recipesUsing(data, item) {
  return Object.entries(data.recipes).filter(([, r]) => r.in.some(([i]) => i === item)).map(([id, r]) => ({ id, ...r }));
}

/** Miner output per minute. purity: 0.5 impure, 1 normal, 2 pure. */
export function extractorRate(data, extractorId, purity = 1, clock = 1) {
  const e = data.extractors[extractorId];
  const raw = e.rate * purity * clock;
  return raw;
}

/** Best extractor for a resource given the highest unlocked miner tier (1-3). */
export function extractorFor(resource, minerTier = 3, kind = "node") {
  if (kind === "well") return "Desc_FrackingExtractor_C";
  if (resource === "Desc_LiquidOil_C") return "Desc_OilPump_C";
  if (resource === "Desc_Water_C") return "Desc_WaterPump_C";
  if (resource === "Desc_NitrogenGas_C") return "Desc_FrackingExtractor_C";
  return ["Desc_MinerMk1_C", "Desc_MinerMk2_C", "Desc_MinerMk3_C"][Math.max(1, Math.min(3, minerTier)) - 1];
}
