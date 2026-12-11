// Power planner: a power plant for a factory. Picks the generators, works out
// the fuel and water, makes the fuel where it has to be made (Fuel from crude
// oil, Uranium Fuel Rods from uranium) with the planner's own solver, mines
// the nodes nearest a good plant site, and runs a power line to the factory.
import { solvePlan } from "./planner.js";
import { assignNodes, dist, geometricMedian } from "./logistics.js";

export const POWER_TYPES = {
  coal: { gen: "Desc_GeneratorCoal_C", fuel: "Desc_Coal_C", label: "Coal" },
  fuel: { gen: "Desc_GeneratorFuel_C", fuel: "Desc_LiquidFuel_C", label: "Fuel (from crude oil)" },
  turbofuel: { gen: "Desc_GeneratorFuel_C", fuel: "Desc_LiquidTurboFuel_C", label: "Turbofuel" },
  nuclear: { gen: "Desc_GeneratorNuclear_C", fuel: "Desc_NuclearFuelRod_C", label: "Nuclear (Uranium Fuel Rods)" },
};

export const POWER = {
  headroom: 1.1,        // build 10% more than the factory draws
  wireSpan: 100,        // m: the longest power line between two poles
  waterPump: { rate: 120, mw: 20 },
  clockExp: 1.321929,   // power use rises with clock speed to this power
};

/** Fuel use of one generator (items or m³ a minute) and its water (m³ a minute). */
export function generatorNeeds(data, type) {
  const t = POWER_TYPES[type];
  const g = data.generators[t.gen];
  const fuelRate = (g.mw * 60) / data.items[t.fuel].energy;
  const water = g.mw * g.waterPerMw * 0.06;
  return { mw: g.mw, fuelRate, water };
}

/**
 * Plan a power plant.
 * opts: { type, demand (MW), factory {x,y}, nodes (free nodes), recipes, minerTier, maxClock,
 *         waterAt(p) -> nearest water {x,y} or null }
 */
export function planPower(data, opts) {
  const type = opts.type in POWER_TYPES ? opts.type : "coal";
  const t = POWER_TYPES[type];
  const per = generatorNeeds(data, type);
  const factory = opts.factory;
  let extra = 0;            // power the plant itself uses (refineries, miners, pumps)
  let result = null;
  for (let round = 0; round < 4; round++) {
    const need = (opts.demand + extra) * POWER.headroom;
    const count = Math.max(1, Math.ceil(need / per.mw));
    const fuelRate = count * per.fuelRate;
    const water = count * per.water;
    // the fuel's production chain (none for coal: it is mined)
    let chain = null, raw = { [t.fuel]: fuelRate };
    if (!data.resources[t.fuel]) {
      chain = solvePlan(data, { targets: { [t.fuel]: fuelRate }, recipes: opts.recipes, mode: "resources" });
      if (!chain.ok) return { ok: false, type, reason: chain.status === "unreachable" ? `${data.items[t.fuel].name} can't be made with the recipes you allowed.` : "The solver found no way to make the fuel." };
      raw = { ...chain.raw };
    }
    const rawWater = (raw.Desc_Water_C || 0) + water;
    delete raw.Desc_Water_C;
    const site = chooseSite(data, raw, opts, rawWater > 0);
    const { extraction, shortages } = assignNodes(data, raw, opts.nodes, site, { minerTier: opts.minerTier, maxClock: opts.maxClock });
    const pumps = Math.ceil(rawWater / POWER.waterPump.rate);
    const minePower = extraction.reduce((s, e) => s + data.extractors[e.extractor].power * Math.pow(e.clock, POWER.clockExp), 0);
    const chainPower = chain ? chain.power || 0 : 0;
    const used = minePower + chainPower + pumps * POWER.waterPump.mw;
    const waterSite = rawWater > 0 && opts.waterAt ? opts.waterAt(site) : null;
    const lineLength = Math.round(dist(site, factory) * 1.05);
    const poles = lineLength > 0 ? Math.ceil(lineLength / POWER.wireSpan) + 1 : 0;
    result = {
      ok: true, type, label: t.label,
      generator: t.gen, count, mwEach: per.mw, capacity: count * per.mw,
      demand: opts.demand, ownUse: used,
      fuel: { item: t.fuel, rate: fuelRate, perGenerator: per.fuelRate },
      water: { rate: rawWater, pumps, at: waterSite, pipe: waterSite ? Math.round(dist(waterSite, site) * 1.1) : 0 },
      chain, raw, extraction, shortages,
      site,
      line: { from: site, to: factory, length: lineLength, poles, wires: Math.max(0, poles - 1) },
    };
    if (Math.abs(used - extra) < 1) break;
    extra = used;
  }
  result.bill = powerBill(data, result);
  result.steps = powerSteps(data, result);
  return result;
}

/**
 * Where to put the plant: next to the fuel. Tries the nodes of the main raw
 * resource nearest the factory and keeps the site with the least hauling,
 * the shortest power line and (for generators that need it) water close by.
 */
function chooseSite(data, raw, opts, needsWater) {
  const main = Object.entries(raw).sort(([, a], [, b]) => b - a)[0]?.[0];
  const factory = opts.factory;
  const cands = opts.nodes.filter((n) => n.resource === main).sort((a, b) => dist(a, factory) - dist(b, factory)).slice(0, 12);
  if (!cands.length) return { ...factory };
  let best = null;
  for (const c of cands) {
    const { extraction } = assignNodes(data, raw, opts.nodes, c, { minerTier: opts.minerTier, maxClock: opts.maxClock });
    const pts = extraction.map((e) => ({ x: e.node.x, y: e.node.y, w: e.rate }));
    const m = pts.length ? geometricMedian(pts) : c;
    const site = { x: Math.round(m.x), y: Math.round(m.y) };
    const haul = extraction.reduce((s, e) => s + e.rate * dist(e.node, site), 0) / 60;
    const w = needsWater && opts.waterAt ? opts.waterAt(site) : null;
    const cost = haul + dist(site, factory) * 0.5 + (w ? dist(w, site) * 3 : 0);
    if (!best || cost < best.cost) best = { site, cost };
  }
  return best.site;
}

/** Buildings for the plant: generators, extractors, the fuel chain's machines, pumps and the power line. */
export function powerBill(data, p) {
  const bill = new Map();
  const add = (id, n) => { if (n > 0) bill.set(id, (bill.get(id) || 0) + n); };
  add(p.generator, p.count);
  for (const e of p.extraction) add(e.extractor, 1);
  if (p.chain) for (const s of p.chain.steps) add(s.machine, s.count);
  add("Desc_WaterPump_C", p.water.pumps);
  add("Desc_PowerPoleMk3_C", p.line.poles);
  add("Desc_PowerLine_C", p.line.wires);
  return [...bill.entries()].map(([id, n]) => ({ id, n, name: data.buildings[id]?.name || data.extractors[id]?.name || data.machines?.[id]?.name || id }));
}

function powerSteps(data, p) {
  const name = (i) => data.items[i]?.name || i;
  const g = data.buildings[p.generator]?.name || "generator";
  const steps = [];
  const nodes = p.extraction.length;
  if (p.chain) {
    steps.push(`Mine ${nodes} node${nodes === 1 ? "" : "s"} beside the plant (${Object.entries(p.raw).map(([r, v]) => `${Math.round(v)}/min ${name(r)}`).join(", ")}).`);
    steps.push(`Make ${Math.round(p.fuel.rate * 10) / 10}${data.items[p.fuel.item].liquid ? " m³" : ""}/min ${name(p.fuel.item)} with ${p.chain.steps.map((s) => `${s.count}× ${data.machines?.[s.machine]?.name || s.machine}`).join(", ")}.`);
  } else {
    steps.push(`Mine ${Math.round(p.fuel.rate)}/min ${name(p.fuel.item)} from ${nodes} node${nodes === 1 ? "" : "s"} and belt it along the row of generators.`);
  }
  if (p.water.pumps) steps.push(`${p.water.pumps} Water Extractor${p.water.pumps === 1 ? "" : "s"} (${Math.round(p.water.rate)} m³/min)${p.water.pipe ? `, ${p.water.pipe} m of pipe from the water to the plant` : ""}.`);
  steps.push(`Build ${p.count}× ${g} in a row, ${Math.round((p.fuel.perGenerator) * 100) / 100}${data.items[p.fuel.item].liquid ? " m³" : ""}/min of fuel each, and wire them to one Power Pole Mk.3.`);
  if (p.line.length > 0) steps.push(`Run a power line ${p.line.length} m to the factory: ${p.line.poles} Power Poles Mk.3 (or Power Towers), at most ${POWER.wireSpan} m apart.`);
  steps.push(`The plant makes ${Math.round(p.capacity)} MW: the factory's ${Math.round(p.demand)} MW, ${Math.round(p.ownUse)} MW for the plant itself and 10% spare.`);
  return steps;
}
