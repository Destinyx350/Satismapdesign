// Logistics planner: picks resource nodes, the factory site, outposts,
// transport between them, and a machine layout for the main platform.
// All distances are in metres, in-game map coordinates.
import { extractorFor, extractorRate, beltFor, MAX_CLOCK } from "./planner.js";

export const WORLD = { minX: -3246.99, maxX: 4253.01, minY: -3750, maxY: 3750 };
export const PURITY = { impure: 0.5, normal: 1, pure: 2 };

// Transport assumptions. Shown in the UI and documented in the wiki.
export const TRANSPORT = {
  belt: { effortPerMetre: 1.2 },
  pipe: { effortPerMetre: 1.2 },
  truck: { speed: 14, dwell: 30, slots: 48, fluidTank: 3200, fixed: 500, perUnit: 60, perMetre: 0.15, minDistance: 300 },
  train: { speed: 25, dwell: 30, carSlots: 32, fluidCar: 2400, carsPerTrain: 8, fixed: 600, perMetre: 0.3, perCar: 150, perTrain: 250, minDistance: 600 },
  drone: { speed: 70, dwell: 30, stacks: 9, fixed: 150, perUnit: 500, minDistance: 300 },
};

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Capacity of one node at a given miner tier and max clock (belt/pipe-capped). */
export function nodeCapacity(data, node, minerTier, maxClock, liquid) {
  const ex = extractorFor(node.resource, minerTier, node.kind);
  const purity = PURITY[node.purity] ?? 1;
  const raw = extractorRate(data, ex, purity, maxClock);
  return { extractor: ex, base: data.extractors[ex].rate * purity, cap: Math.min(raw, liquid ? 600 : 1200) };
}

/** Greedy nearest-first assignment of nodes to the raw resource needs. */
export function assignNodes(data, needs, nodes, site, { minerTier = 3, maxClock = MAX_CLOCK } = {}) {
  const extraction = [];
  const shortages = {};
  for (const [res, need] of Object.entries(needs)) {
    if (res === "Desc_Water_C") continue;
    let remaining = need;
    const liquid = data.items[res]?.liquid;
    // Nearest first, with a small bonus for purer nodes (fewer miners to build).
    const score = (n) => dist(n, site) + 200 / (PURITY[n.purity] ?? 1);
    const candidates = nodes.filter((n) => n.resource === res).sort((a, b) => score(a) - score(b));
    for (const node of candidates) {
      if (remaining <= 1e-6) break;
      const { extractor, base, cap } = nodeCapacity(data, node, minerTier, maxClock, liquid);
      const take = Math.min(remaining, cap);
      const clock = Math.min(maxClock, Math.ceil((take / base) * 10000) / 10000);
      extraction.push({ node, resource: res, extractor, rate: take, clock });
      remaining -= take;
    }
    if (remaining > 1e-6) shortages[res] = remaining;
  }
  return { extraction, shortages };
}

/** Weighted geometric median (Weiszfeld) of points {x,y,w}. */
export function geometricMedian(points, start) {
  if (!points.length) return start || { x: 0, y: 0 };
  let p = start || {
    x: points.reduce((s, q) => s + q.x * q.w, 0) / points.reduce((s, q) => s + q.w, 0),
    y: points.reduce((s, q) => s + q.y * q.w, 0) / points.reduce((s, q) => s + q.w, 0),
  };
  for (let it = 0; it < 200; it++) {
    let nx = 0, ny = 0, den = 0;
    for (const q of points) {
      const d = Math.max(dist(p, q), 1);
      nx += (q.w * q.x) / d;
      ny += (q.w * q.y) / d;
      den += q.w / d;
    }
    const np = { x: nx / den, y: ny / den };
    if (dist(np, p) < 0.01) return np;
    p = np;
  }
  return p;
}

/** Total haulage (rate x distance) of an assignment, plus a heavy penalty for shortages. */
export function haulCost(extraction, shortages, site) {
  let c = 0;
  for (const e of extraction) c += e.rate * dist(e.node, site);
  for (const v of Object.values(shortages)) c += v * 20000;
  return c;
}

/**
 * Find the factory site that minimises total (rate x distance) haulage.
 * Runs "assign nearest nodes, then move to their weighted geometric median"
 * from many starting points and keeps the best result, so it does not get
 * stuck next to one cluster when a better one exists elsewhere.
 */
export function bestSite(data, needs, nodes, opts = {}) {
  const relevant = nodes.filter((n) => needs[n.resource] > 0);
  if (!relevant.length) return { x: 0, y: 0 };
  const starts = [geometricMedian(relevant.map((n) => ({ x: n.x, y: n.y, w: 1 })))];
  const stride = Math.max(1, Math.floor(relevant.length / (opts.starts ?? 36)));
  for (let i = 0; i < relevant.length; i += stride) starts.push({ x: relevant[i].x, y: relevant[i].y });
  let best = null;
  for (const start of starts) {
    let site = start;
    for (let i = 0; i < 8; i++) {
      const { extraction } = assignNodes(data, needs, nodes, site, opts);
      if (!extraction.length) break;
      const next = geometricMedian(extraction.map((e) => ({ x: e.node.x, y: e.node.y, w: e.rate })), site);
      const moved = dist(next, site);
      site = next;
      if (moved < 1) break;
    }
    const { extraction, shortages } = assignNodes(data, needs, nodes, site, opts);
    const cost = haulCost(extraction, shortages, site);
    if (!best || cost < best.cost) best = { site, cost };
  }
  const x = Math.min(WORLD.maxX, Math.max(WORLD.minX, best.site.x));
  const y = Math.min(WORLD.maxY, Math.max(WORLD.minY, best.site.y));
  return { x: Math.round(x), y: Math.round(y) };
}

/** Outpost names: A, B, ... Z, AA, AB, ... (letters read clearly in game and on the map). */
export function outpostId(i) {
  let s = "";
  for (let n = i; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

/**
 * Group extraction points into compact outposts: each node joins the nearest
 * outpost whose centre is within `radius` metres, otherwise it starts a new one.
 * (Chaining by pairwise distance would merge whole regions on the real map.)
 */
export function buildOutposts(extraction, radius = 250, site = null) {
  const order = site ? [...extraction].sort((a, b) => dist(a.node, site) - dist(b.node, site)) : extraction;
  const groups = [];
  for (const e of order) {
    let best = null;
    let bd = radius;
    for (const g of groups) {
      const d = dist(e.node, g);
      if (d <= bd) { bd = d; best = g; }
    }
    if (!best) {
      best = { x: e.node.x, y: e.node.y, list: [] };
      groups.push(best);
    }
    best.list.push(e);
    best.x = best.list.reduce((s, q) => s + q.node.x, 0) / best.list.length;
    best.y = best.list.reduce((s, q) => s + q.node.y, 0) / best.list.length;
  }
  return groups.map((g, i) => {
    const items = {};
    for (const e of g.list) items[e.resource] = (items[e.resource] || 0) + e.rate;
    return { id: outpostId(i), x: g.x, y: g.y, extraction: g.list, items };
  });
}

/**
 * Score every transport option for moving `items` ({item: rate}) over `distance` metres.
 * Returns options sorted best first. `tech` says which methods are unlocked.
 */
export function transportOptions(data, distance, items, tech = { truck: true, train: true, drone: true }) {
  const T = TRANSPORT;
  const list = Object.entries(items).map(([item, rate]) => ({ item, rate, liquid: !!data.items[item]?.liquid, stack: data.items[item]?.stack || 100 }));
  let solids = list.filter((i) => !i.liquid);
  let fluids = list.filter((i) => i.liquid);
  const opts = [];
  const vehiclesOnly = !!tech.vehiclesOnly;
  const minD = (d) => (vehiclesOnly ? 0 : d);
  // Vehicles only with neither trains nor (Fluid) Trucks: fluids travel packaged by drone
  // (1 package per m3, 100 per stack).
  let packaged = null;
  if (vehiclesOnly && fluids.length && !tech.train && !tech.truck) {
    packaged = fluids.map((f) => ({ ...f, liquid: false, stack: 100, packaged: true }));
    solids = [...solids, ...packaged];
    fluids = [];
  }
  const packNote = packaged ? `; packaged: ${packaged.map((f) => `${Math.ceil(f.rate / 30)} Packager${Math.ceil(f.rate / 30) > 1 ? "s" : ""} to fill and ${Math.ceil(f.rate / 60)} to empty ${data.items[f.item].name}`).join(", ")}` : "";

  // Belts and pipes: one line per item, split when above the top tier.
  if (!vehiclesOnly || !(tech.train || tech.truck || tech.drone)) {
    let lines = 0;
    const parts = [];
    for (const i of list) {
      const b = beltFor(i.rate, i.liquid);
      lines += b.lines;
      parts.push(`${b.lines}x ${i.liquid ? "Pipe" : "Belt"} ${b.tier} (${data.items[i.item].name})`);
    }
    opts.push({
      mode: fluids.length && !solids.length ? "pipe" : "belt",
      effort: distance * T.belt.effortPerMetre * lines,
      units: lines,
      detail: parts.join(", "),
    });
  }

  // Slot-based vehicles: per-minute slot demand = rate / stack * round trip.
  const slotDemand = (speed, dwell) => {
    const trip = (2 * distance) / speed + 2 * dwell; // seconds
    const slots = solids.reduce((s, i) => s + Math.ceil(((i.rate * trip) / 60 / i.stack) * 1.1), 0);
    return { trip, slots };
  };

  if (tech.train && distance >= minD(T.train.minDistance)) {
    const { trip, slots } = slotDemand(T.train.speed, T.train.dwell);
    const fluidM3 = fluids.reduce((s, i) => s + (i.rate * trip) / 60, 0);
    const freight = Math.ceil(slots / T.train.carSlots);
    const fluidCars = Math.ceil((fluidM3 * 1.1) / T.train.fluidCar);
    const cars = Math.max(1, freight + fluidCars);
    const trains = Math.ceil(cars / T.train.carsPerTrain);
    opts.push({
      mode: "train",
      effort: T.train.fixed + distance * T.train.perMetre + cars * T.train.perCar + (trains - 1) * T.train.perTrain,
      units: trains,
      detail: `${trains} train(s), ${freight} freight car(s)${fluidCars ? `, ${fluidCars} fluid car(s)` : ""}, round trip ${Math.round(trip)} s`,
    });
  }
  if (tech.truck && distance >= minD(T.truck.minDistance)) {
    // Solids ride Trucks (48 slots); fluids ride Fluid Trucks (3,200 m3, game 1.2).
    const { trip, slots } = slotDemand(T.truck.speed, T.truck.dwell);
    const trucks = solids.length ? Math.max(1, Math.ceil(slots / T.truck.slots)) : 0;
    const fluidTrucks = fluids.reduce((n, i) => n + Math.max(1, Math.ceil(((i.rate * trip) / 60) * 1.1 / T.truck.fluidTank)), 0);
    const all = trucks + fluidTrucks;
    opts.push({
      mode: "truck",
      effort: T.truck.fixed * (trucks && fluidTrucks ? 2 : 1) + all * T.truck.perUnit * (all > 2 ? 4 : 1) + distance * T.truck.perMetre,
      units: all,
      detail: `${trucks ? `${trucks} truck(s)` : ""}${trucks && fluidTrucks ? ", " : ""}${fluidTrucks ? `${fluidTrucks} fluid truck(s)` : ""}, round trip ${Math.round(trip)} s${packNote}`,
    });
  }
  if (tech.drone && !fluids.length && distance >= minD(T.drone.minDistance)) {
    const { trip, slots } = slotDemand(T.drone.speed, T.drone.dwell);
    const drones = Math.max(1, Math.ceil(slots / T.drone.stacks));
    // Each drone needs its own pair of drone ports, so cost scales per drone.
    opts.push({
      mode: "drone",
      effort: T.drone.fixed + drones * T.drone.perUnit,
      units: drones,
      detail: `${drones} drone(s), ${drones} port pair(s), round trip ${Math.round(trip)} s (needs batteries)${packNote}`,
    });
  }
  opts.sort((a, b) => a.effort - b.effort);
  const pick = vehiclesOnly ? chooseVehicle(solids, fluids, opts, !!packaged) : chooseMode(distance, solids, fluids, opts);
  pick.option.reason = pick.reason;
  return [pick.option, ...opts.filter((o) => o !== pick.option)];
}

/** Vehicles-only pick: trains for fluids and heavy flow, drones for light loads, trucks in between. */
function chooseVehicle(solids, fluids, opts, packaged) {
  const by = (m) => opts.find((o) => o.mode === m);
  const stacksPerMin = solids.reduce((s, i) => s + i.rate / i.stack, 0);
  const total = solids.reduce((s, i) => s + i.rate, 0);
  const pk = packaged ? " Fluids travel packaged." : "";
  if (fluids.length && by("train")) return { option: by("train"), reason: "Vehicles only: fluids ride in freight cars at Fluid Freight Platforms." };
  if (fluids.length && by("truck")) return { option: by("truck"), reason: "Vehicles only, no trains: fluids ride in Fluid Trucks (3,200 m³ each)." };
  if (stacksPerMin <= 2 && by("drone")) return { option: by("drone"), reason: `Vehicles only, light load: a drone needs no track or road.${pk}` };
  if (total >= 400 && by("train")) return { option: by("train"), reason: "Vehicles only, heavy load: trains carry the most per trip." };
  if (by("truck") && total <= 600) return { option: by("truck"), reason: `Vehicles only, medium load: one truck route.${pk}` };
  for (const m of ["train", "drone", "truck"]) if (by(m)) return { option: by(m), reason: `Vehicles only: ${m}s are the unlocked option that can carry this.${pk}` };
  return { option: opts[0], reason: "No vehicle can carry this load; a belt or pipe is the fallback." };
}

/**
 * Rule-based pick, matching how experienced players build:
 * belts/pipes for short hauls, drones for low volume over distance,
 * trains for high volume over distance, trucks in between.
 */
function chooseMode(distance, solids, fluids, opts) {
  const by = (m) => opts.find((o) => o.mode === m);
  const stacksPerMin = solids.reduce((s, i) => s + i.rate / i.stack, 0);
  const total = solids.reduce((s, i) => s + i.rate, 0);
  const line = by("belt") || by("pipe");
  if (fluids.length && !solids.length) {
    if (distance > 1500 && by("train")) return { option: by("train"), reason: "Long fluid haul: fluid cars beat a long pipeline and pump headlift." };
    return { option: line, reason: "Fluids over a short or medium distance: run pipes." };
  }
  if (distance <= 600) return { option: line, reason: "Short haul (600 m or less): belts are cheapest and most reliable." };
  if (stacksPerMin <= 2 && by("drone") && distance >= 800)
    return { option: by("drone"), reason: "Low volume over a long distance: a drone needs no track or belt." };
  if (total >= 400 && distance >= 1200 && by("train"))
    return { option: by("train"), reason: "High volume over a long distance: trains scale best." };
  if (distance <= 1000 && total > 600) return { option: line, reason: "Heavy flow under 1 km: a belt bundle is simpler than vehicles." };
  if (by("truck") && total <= 600 && distance <= 2500)
    return { option: by("truck"), reason: "Medium volume and distance: a truck route is quick to set up." };
  if (by("train")) return { option: by("train"), reason: "Long distance: trains are the dependable option." };
  if (by("drone") && stacksPerMin <= 6) return { option: by("drone"), reason: "No trains unlocked: drones cover the distance." };
  return { option: line, reason: "Nothing else unlocked: a long belt or pipe line works." };
}

/** Lay machines out in rows on square floors of foundations (8 m). */
export function layoutPlatform(data, plan, { maxFloorSide = 160 } = {}) {
  const blocks = plan.steps.map((s) => {
    const [w, l] = data.machines[s.machine]?.footprint || [10, 10];
    return { step: s, w: w + 2, l: l + 6, count: s.count };
  });
  const area = blocks.reduce((s, b) => s + b.w * b.l * b.count, 0) * 1.15;
  let side = Math.ceil(Math.sqrt(area) / 8) * 8;
  side = Math.max(40, Math.min(maxFloorSide, side));
  const widest = blocks.reduce((m, b) => Math.max(m, b.w), 0);
  side = Math.max(side, Math.ceil((widest + 4) / 8) * 8);

  const floors = [{ rows: [] }];
  let y = 4;
  for (const b of blocks) {
    let left = b.count;
    while (left > 0) {
      const perRow = Math.max(1, Math.floor((side - 8) / b.w));
      const n = Math.min(left, perRow);
      if (y + b.l > side - 4) {
        floors.push({ rows: [] });
        y = 4;
      }
      const row = { step: b.step, x: 4, y, w: n * b.w, h: b.l, machines: [] };
      for (let i = 0; i < n; i++) row.machines.push({ x: 4 + i * b.w + 1, y: y + 3, w: b.w - 2, l: b.l - 6 });
      floors[floors.length - 1].rows.push(row);
      y += b.l;
      left -= n;
    }
  }
  const foundations = (side / 8) * (side / 8) * floors.length;
  return { side, floors, foundations, floorHeight: 16 };
}

/** Full logistics plan for a production plan. */
export function planLogistics(data, plan, cfg) {
  const nodes = cfg.nodes || [];
  const tech = cfg.tech || { truck: true, train: true, drone: true };
  const opts = { minerTier: cfg.minerTier ?? 3, maxClock: cfg.maxClock ?? MAX_CLOCK };
  const needs = { ...plan.raw };
  // Raw resources delivered by a world-mining hub come first; nodes only cover the rest.
  const supplied = {};
  if (cfg.supply) {
    for (const [res, need] of Object.entries(needs)) {
      const take = Math.min(need, cfg.supply.items[res] || 0);
      if (take > 1e-9) {
        supplied[res] = take;
        needs[res] = need - take;
        if (needs[res] <= 1e-6) delete needs[res];
      }
    }
  }
  const site = cfg.site && !cfg.autoSite ? cfg.site
    : cfg.supply ? { x: Math.round(cfg.supply.at.x + 300), y: Math.round(cfg.supply.at.y) } // right beside the hub yard
    : bestSite(data, needs, nodes, opts);
  const { extraction, shortages } = assignNodes(data, needs, nodes, site, opts);
  const outposts = buildOutposts(extraction, cfg.outpostRadius ?? 250, site);

  const routes = [];
  for (const o of outposts) {
    const d = dist(o, site);
    if (d < (tech.vehiclesOnly ? 250 : 60)) { o.onSite = true; continue; }
    const options = transportOptions(data, d, o.items, tech);
    routes.push({ from: o.id, fromXY: { x: o.x, y: o.y }, toXY: site, distance: d, items: o.items, best: options[0], options });
  }

  const water = needs.Desc_Water_C || 0;
  const waterExtractors = water > 0 ? Math.ceil(water / 120 - 1e-9) : 0;
  const platform = layoutPlatform(data, plan);
  const minerPower = extraction.reduce((s, e) => s + data.extractors[e.extractor].power * Math.pow(e.clock, 1.321929), 0);

  return {
    site,
    supply: cfg.supply ? { name: cfg.supply.name, at: cfg.supply.at, items: supplied, distance: dist(cfg.supply.at, site) } : null,
    extraction,
    shortages,
    outposts,
    routes,
    water: { rate: water, extractors: waterExtractors },
    platform,
    power: { factory: plan.power, extraction: minerPower + waterExtractors * 20, total: plan.power + minerPower + waterExtractors * 20 },
  };
}

/** Demo nodes with made-up positions so the overlay can be tried immediately. */
export function demoNodes() {
  let seed = 42;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const res = [
    ["Desc_OreIron_C", 16], ["Desc_OreCopper_C", 10], ["Desc_Stone_C", 12], ["Desc_Coal_C", 10],
    ["Desc_OreGold_C", 5], ["Desc_RawQuartz_C", 5], ["Desc_Sulfur_C", 5], ["Desc_OreBauxite_C", 5],
    ["Desc_LiquidOil_C", 6], ["Desc_OreUranium_C", 2], ["Desc_NitrogenGas_C", 3], ["Desc_SAM_C", 4],
  ];
  const purities = ["impure", "normal", "normal", "pure"];
  const nodes = [];
  let id = 0;
  for (const [r, count] of res) {
    // Each resource gets 2-3 clusters, like the real map.
    const clusters = Array.from({ length: 2 + Math.floor(rnd() * 2) }, () => ({
      x: WORLD.minX + 400 + rnd() * (WORLD.maxX - WORLD.minX - 800),
      y: WORLD.minY + 400 + rnd() * (WORLD.maxY - WORLD.minY - 800),
    }));
    for (let i = 0; i < count; i++) {
      const c = clusters[i % clusters.length];
      nodes.push({
        id: `demo-${++id}`,
        resource: r,
        purity: purities[Math.floor(rnd() * purities.length)],
        x: Math.round(c.x + (rnd() - 0.5) * 300),
        y: Math.round(c.y + (rnd() - 0.5) * 300),
        demo: true,
      });
    }
  }
  return nodes;
}
