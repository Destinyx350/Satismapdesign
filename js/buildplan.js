// Logistics build guide: turns a plan into named stations, platforms,
// containers, belts, pipes, pumps, vehicles and step-by-step build notes.
import { beltFor, BELTS, PIPES } from "./planner.js";
import { TRANSPORT, PURITY, dist } from "./logistics.js";
import { routeRail } from "./rail.js";

// Satisfactory 1.2 logistics numbers.
export const LOGI = {
  beltSegment: 56,          // longest single belt or pipe segment (m)
  liftHeight: 48,           // tallest conveyor lift (m)
  terrain: 1.15,            // belt, pipe and road length vs straight distance
  railTerrain: 1.2,         // rail length vs straight distance
  freightCar: 32,           // slots
  fluidCar: 2400,           // m3 (game 1.2; was 1,600 in 1.0)
  freightPlatformSlots: 48,
  fluidPlatform: 2400,      // m3
  truckSlots: 48,
  fluidTruck: 3200,         // m3, Fluid Truck (game 1.2)
  droneStacks: 9,
  storage: 24,              // Storage Container slots
  industrialStorage: 48,    // Industrial Storage Container slots
  fluidBuffer: 400,         // m3
  industrialFluidBuffer: 2400,
  pumpMk1: 20,              // head lift (m)
  pumpMk2: 50,
  floorHeight: 16,
  bufferMinutes: 5,         // target buffer at each unload end
};

const SHORT = {
  Desc_OreIron_C: "Iron", Desc_OreCopper_C: "Copper", Desc_Stone_C: "Limestone", Desc_Coal_C: "Coal",
  Desc_OreGold_C: "Caterium", Desc_RawQuartz_C: "Quartz", Desc_Sulfur_C: "Sulfur", Desc_OreBauxite_C: "Bauxite",
  Desc_OreUranium_C: "Uranium", Desc_LiquidOil_C: "Oil", Desc_NitrogenGas_C: "Nitrogen", Desc_SAM_C: "SAM", Desc_Water_C: "Water",
};

export function shortName(data, item) {
  return SHORT[item] || data.items[item]?.name || item;
}

/** Bill of materials accumulator keyed by building name. */
class Bill {
  constructor() { this.rows = new Map(); }
  add(name, qty, unit = "", note = "") {
    if (!qty) return;
    const r = this.rows.get(name) || { name, qty: 0, unit, notes: new Set() };
    r.qty += qty;
    if (note) r.notes.add(note);
    this.rows.set(name, r);
  }
  list() { return [...this.rows.values()].map(({ notes, ...r }) => ({ ...r, note: [...notes].join("; ") })); }
}

/** Ground height at the site: median height of the nearest nodes. */
export function siteHeight(site, nodes) {
  const near = nodes.filter((n) => Number.isFinite(n.z)).map((n) => ({ z: n.z, d: dist(n, site) })).sort((a, b) => a.d - b.d).slice(0, 5);
  if (!near.length) return 0;
  const zs = near.map((n) => n.z).sort((a, b) => a - b);
  return zs[Math.floor(zs.length / 2)];
}

/** Pumps needed to lift a fluid `rise` metres. */
export function pumpsFor(rise) {
  if (rise <= 0) return { mk: 0, count: 0 };
  if (rise <= LOGI.pumpMk1) return { mk: 1, count: 1 };
  return { mk: 2, count: Math.ceil(rise / LOGI.pumpMk2) };
}

function beltRun(lengthM, lines) {
  const segs = Math.ceil(lengthM / LOGI.beltSegment);
  return { metres: Math.round(lengthM * lines), poles: (segs + 1) * lines };
}

function trip(distance, speed, dwell) {
  return (2 * distance) / speed + 2 * dwell;
}

/**
 * Build the full logistics guide.
 * @param cfg.name factory name used in all names (default "HQ")
 * @param cfg.nodes all nodes (for site height)
 */
export function buildGuide(data, plan, lg, cfg = {}) {
  const HQ = (cfg.name || "HQ").trim() || "HQ";
  const bill = new Bill();
  const names = [];
  const siteZ = siteHeight(lg.site, cfg.nodes || lg.extraction.map((e) => e.node));
  const item = (i) => data.items[i];

  const routes = lg.outposts.map((o) => {
    const r = lg.routes.find((x) => x.from === o.id);
    const mode = r ? r.chosen || r.best.mode : "belt";
    const distance = r ? r.distance : dist(o, lg.site);
    const outZ = o.extraction.reduce((s, e) => s + (e.node.z ?? siteZ), 0) / o.extraction.length;
    const rise = Math.round(siteZ - outZ);
    const label = Object.keys(o.items).map((i) => shortName(data, i)).join("+");
    const g = { id: o.id, mode, distance, rise, label, items: o.items, onSite: !!o.onSite, steps: [], names: [], parts: new Bill() };
    const part = (n, q, u, note) => { g.parts.add(n, q, u, note); bill.add(n, q, u, note); };
    const addName = (kind, name, where) => { g.names.push({ kind, name, where }); names.push({ kind, name, where, route: o.id }); };

    // 1. Extraction at the outpost.
    const byRes = {};
    for (const e of o.extraction) (byRes[e.resource] ||= []).push(e);
    const minerLines = [];
    for (const [res, list] of Object.entries(byRes)) {
      const fluid = item(res).liquid;
      const exName = data.extractors[list[0].extractor].name;
      part(exName, list.length);
      const shards = list.reduce((s, e) => s + Math.max(0, Math.ceil((e.clock - 1) / 0.5 - 1e-9)), 0);
      part("Power Shard", shards);
      for (const e of list) {
        const t = beltFor(e.rate, fluid);
        minerLines.push(`${exName} on the ${e.node.purity} ${item(res).name} node at (${e.node.x}, ${e.node.y}): clock ${Math.round(e.clock * 100)}%${e.clock > 1 ? ` (${Math.ceil((e.clock - 1) / 0.5 - 1e-9)} Power Shard${Math.ceil((e.clock - 1) / 0.5 - 1e-9) > 1 ? "s" : ""})` : ""}, ${fmtN(e.rate)}${fluid ? " m³" : ""}/min onto a ${fluid ? "Pipeline" : "Conveyor Belt"} ${t.tier}.`);
        part(fluid ? `Pipeline ${t.tier}` : `Conveyor Belt ${t.tier}`, 30, "m", "from each extractor to the outpost line");
      }
      if (list.length > 1) {
        if (fluid) g.steps.push(`Join the ${list.length} ${item(res).name} pipes into one line with pipe junctions (no merger needed for fluids).`);
        else { part("Conveyor Merger", list.length - 1); g.steps.push(`Merge the ${list.length} ${item(res).name} belts with ${list.length - 1} Conveyor Merger${list.length > 2 ? "s" : ""}.`); }
      }
    }
    g.steps.unshift(...minerLines.map((l) => `Build: ${l}`));
    g.nodes = o.extraction;

    if (o.onSite) {
      for (const [res, rate] of Object.entries(o.items)) {
        const fluid = item(res).liquid;
        const t = beltFor(rate, fluid);
        part(fluid ? `Pipeline ${t.tier}` : `Conveyor Belt ${t.tier}`, 80 * t.lines, "m", "outpost next to the factory");
        g.steps.push(`Run ${t.lines}× ${fluid ? "Pipeline" : "Conveyor Belt"} ${t.tier} (${fmtN(rate)}${fluid ? " m³" : ""}/min ${item(res).name}) straight into the ${HQ} ${fluid ? "fluid" : "input"} manifold on floor 1.`);
      }
      addDetails(data, g, o, "belt", distance);
      return g;
    }

    const length = distance * LOGI.terrain;
    // 2. Long-haul transport.
    if (mode === "belt" || mode === "pipe") {
      for (const [res, rate] of Object.entries(o.items)) {
        const fluid = item(res).liquid;
        const t = beltFor(rate, fluid);
        const run = beltRun(length, t.lines);
        part(fluid ? `Pipeline ${t.tier}` : `Conveyor Belt ${t.tier}`, run.metres, "m", `${o.id} to ${HQ}`);
        part(fluid ? "Pipeline Support" : "Conveyor Pole", run.poles);
        g.steps.push(`Lay ${t.lines}× ${fluid ? "Pipeline" : "Conveyor Belt"} ${t.tier} for ${item(res).name} (${fmtN(rate)}${fluid ? " m³" : ""}/min, cap ${t.cap} each), about ${fmtN(length)} m each, with a ${fluid ? "Pipeline Support" : "Conveyor Pole"} every ${LOGI.beltSegment} m (${run.poles} in total).`);
        if (fluid) {
          const p = pumpsFor(rise);
          if (p.count) {
            part(`Pipeline Pump Mk.${p.mk}`, p.count * t.lines);
            g.steps.push(`The pipe climbs about ${rise} m: add ${p.count * t.lines}× Pipeline Pump Mk.${p.mk} (${p.mk === 1 ? LOGI.pumpMk1 : LOGI.pumpMk2} m lift each), the first right after the extractors and the rest every ${p.mk === 1 ? LOGI.pumpMk1 : LOGI.pumpMk2} m of height, always before the climb.`);
          } else {
            g.steps.push(`The pipe runs ${rise < 0 ? `about ${-rise} m downhill` : "level"}: no pumps needed. Put a Valve before the factory to stop backflow.`);
            part("Valve", t.lines);
          }
        } else if (Math.abs(rise) > 8) {
          const lifts = Math.ceil(Math.abs(rise) / LOGI.liftHeight) * t.lines;
          part("Conveyor Lift Mk.1", lifts, "", "upgrade to the belt's tier");
          g.steps.push(`The route ${rise > 0 ? "climbs" : "drops"} about ${Math.abs(rise)} m: use ${lifts} Conveyor Lift${lifts > 1 ? "s" : ""} (same tier as the belt) where the ground is steep.`);
        }
        const bufName = `${HQ} ${shortName(data, res)} Buffer`;
        if (fluid) { part("Fluid Buffer", 1); addName("Fluid Buffer", bufName, HQ); g.steps.push(`End the pipe in a Fluid Buffer named "${bufName}" next to the factory, then pipe into the fluid manifold.`); }
        else { part("Industrial Storage Container", 1); addName("Storage", bufName, HQ); g.steps.push(`End the belt in an Industrial Storage Container named "${bufName}" next to the factory, then belt into the input manifold.`); }
      }
    } else if (mode === "train") {
      const T = TRANSPORT.train;
      const tt = trip(distance, T.speed, T.dwell);
      const loadName = `${o.id} ${label} Load`;
      const unloadName = `${HQ} ${o.id} ${label} Unload`;
      const trainName = `${o.id} ${label} Train`;
      addName("Train Station", loadName, o.id);
      addName("Train Station", unloadName, HQ);
      addName("Train", trainName, "");
      const platforms = [];
      for (const [res, rate] of Object.entries(o.items)) {
        const fluid = item(res).liquid;
        const per = (rate * tt) / 60 * 1.1;
        const cars = Math.max(1, Math.ceil(fluid ? per / LOGI.fluidCar : per / (LOGI.freightCar * item(res).stack)));
        for (let k = 0; k < cars; k++) platforms.push({ res, fluid, rate: rate / cars });
      }
      const freight = platforms.filter((p) => !p.fluid).length;
      const fluidCars = platforms.length - freight;
      const locos = Math.max(1, Math.ceil(platforms.length / T.carsPerTrain));
      part("Train Station", 2);
      part("Freight Platform", freight * 2);
      part("Fluid Freight Platform", fluidCars * 2);
      part("Freight Car", freight + fluidCars, "", fluidCars ? `${fluidCars} of them carry fluid` : "");
      part("Electric Locomotive", locos * 2, "", "one at each end, so no turnaround loops");
      // a route that follows the ground gives the real track length; otherwise straight distance plus 20%
      const rail = routeRail(distance, locos, Math.ceil(platforms.length / locos), r?.route ? r.route.length / Math.max(1, distance) : LOGI.railTerrain);
      g.rail = rail;
      part("Railway", Math.round(rail.track), "m", rail.tracks ? "double track" : "single track");
      part("Block Signal", rail.blockSignals);
      part("Path Signal", rail.pathSignals);
      g.platforms = platforms;
      g.steps.push(`At ${o.id}, build a Train Station named "${loadName}". Behind it, in this order: ${platforms.map((p, i) => `platform ${i + 1} ${p.fluid ? "Fluid Freight Platform" : "Freight Platform"} for ${item(p.res).name}`).join(", ")}. Set every platform to Load.`);
      for (const [i, p] of platforms.entries()) {
        const t = beltFor(p.rate, p.fluid);
        part(p.fluid ? `Pipeline ${t.tier}` : `Conveyor Belt ${t.tier}`, 40 * t.lines, "m", "outpost to platform");
        g.steps.push(`Feed platform ${i + 1} (${item(p.res).name}) with ${t.lines}× ${p.fluid ? "Pipeline" : "Conveyor Belt"} ${t.tier} carrying ${fmtN(p.rate)}${p.fluid ? " m³" : ""}/min.`);
      }
      if (rail.tracks) {
        g.steps.push(`${locos} trains share this route, so lay double track: about ${fmtN(rail.length)} m each way (${fmtN(rail.track)} m of Railway in all), trains keeping right. Put a locomotive at each end of every train.`);
        g.steps.push(`Signals: a block signal every ${fmtN(rail.blockLength)} m on both tracks (${rail.blockSignals - 4} along the line), so the next train can follow once the one ahead has left the block. At each station, join the two tracks to the platform track with a crossover: a path signal (P) on the arriving track before it and a block signal (B) on the leaving track after it.`);
      } else {
        g.steps.push(`Lay about ${fmtN(distance * LOGI.railTerrain)} m of Railway from "${loadName}" to the factory. One train runs here, so one track is enough and it needs no signals: put a locomotive at each end of the train, facing opposite ways.`);
      }
      g.steps.push(`At ${HQ}, build a Train Station named "${unloadName}" with the same ${platforms.length} platform${platforms.length > 1 ? "s" : ""} in the same order, all set to Unload.`);
      for (const [i, p] of platforms.entries()) {
        const bufName = `${HQ} ${shortName(data, p.res)} Buffer`;
        if (p.fluid) { part("Industrial Fluid Buffer", 1); g.steps.push(`Platform ${i + 1} outputs into an Industrial Fluid Buffer named "${bufName}", then pipe into the fluid manifold.`); }
        else { part("Industrial Storage Container", 1); g.steps.push(`Platform ${i + 1} outputs on both belt ports into an Industrial Storage Container named "${bufName}", then belt into the input manifold.`); }
        addName(p.fluid ? "Fluid Buffer" : "Storage", bufName, HQ);
      }
      g.steps.push(`Build the train "${trainName}": locomotive, ${platforms.length} Freight Car${platforms.length > 1 ? "s" : ""} (${platforms.map((p) => `${item(p.res).name}${p.fluid ? ", fluid" : ""}`).join("; ")}), locomotive. A Freight Car carries fluid when it stops at a Fluid Freight Platform.`);
      g.steps.push(`Timetable for "${trainName}": "${loadName}" then "${unloadName}". Round trip about ${Math.round(tt)} s.`);
      g.trip = tt;
    } else if (mode === "truck") {
      const T = TRANSPORT.truck;
      const tt = trip(distance, T.speed, T.dwell);
      const solids = Object.entries(o.items).filter(([res]) => !item(res).liquid);
      const fluids = Object.entries(o.items).filter(([res]) => item(res).liquid);
      const slots = solids.reduce((s, [res, rate]) => s + Math.ceil((rate * tt) / 60 / item(res).stack * 1.1), 0);
      const trucks = solids.length ? Math.max(1, Math.ceil(slots / LOGI.truckSlots)) : 0;
      const solidLabel = solids.map(([r]) => shortName(data, r)).join("+");
      if (trucks) {
        const loadName = `${o.id} ${solidLabel} Truck Load`;
        const unloadName = `${HQ} ${o.id} ${solidLabel} Truck Unload`;
        addName("Truck Station", loadName, o.id);
        addName("Truck Station", unloadName, HQ);
        part("Truck Station", 2);
        part("Truck", trucks);
        g.steps.push(`At ${o.id}, build a Truck Station named "${loadName}" and set it to Load. Belt the outpost's ${solidLabel} into it.`);
        g.steps.push(`At ${HQ}, build a Truck Station named "${unloadName}" and set it to Unload. Its output belts go into ${solids.map(([r]) => `"${HQ} ${shortName(data, r)} Buffer"`).join(" and ")} (Industrial Storage Containers), then into the input manifold.`);
        for (const [r] of solids) { part("Industrial Storage Container", 1); addName("Storage", `${HQ} ${shortName(data, r)} Buffer`, HQ); }
        g.steps.push(`Put fuel (Packaged Fuel, Solid Biofuel or Coal) in "${loadName}": trucks refuel there automatically.`);
      }
      let fluidTrucks = 0;
      for (const [res, rate] of fluids) {
        const n = Math.max(1, Math.ceil(((rate * tt) / 60) * 1.1 / LOGI.fluidTruck));
        fluidTrucks += n;
        const sn = shortName(data, res);
        const loadName = `${o.id} ${sn} Fluid Load`;
        const unloadName = `${HQ} ${o.id} ${sn} Fluid Unload`;
        addName("Fluid Truck Station", loadName, o.id);
        addName("Fluid Truck Station", unloadName, HQ);
        part("Fluid Truck Station", 2);
        part("Fluid Truck", n);
        part("Industrial Fluid Buffer", 1);
        addName("Fluid Buffer", `${HQ} ${sn} Buffer`, HQ);
        g.steps.push(`Fluids ride Fluid Trucks (${fmtN(LOGI.fluidTruck)} m³ each, new in game 1.2): build a Fluid Truck Station "${loadName}" at ${o.id} (Load) and "${unloadName}" at ${HQ} (Unload). Pipe the ${item(res).name} into the first; the second outputs into an Industrial Fluid Buffer "${HQ} ${sn} Buffer". ${n} Fluid Truck${n > 1 ? "s" : ""}.`);
      }
      part("Foundation 4m (FICSIT)", Math.round(distance * LOGI.terrain / 8), "", "road, optional but keeps trucks on track");
      const all = trucks + fluidTrucks;
      g.steps.push(`Drive ${all > 1 ? `each of the ${all} trucks` : "the truck"} along the route once to record it (about ${fmtN(distance * LOGI.terrain)} m, round trip about ${Math.round(tt)} s), then set ${all > 1 ? "them" : "it"} to self-driving. A road of foundations helps the trucks keep to the path.`);
      g.trip = tt;
      g.vehicles = { trucks, fluidTrucks };
    } else if (mode === "drone") {
      const T = TRANSPORT.drone;
      const tt = trip(distance, T.speed, T.dwell);
      const stacks = Object.entries(o.items).reduce((s, [res, rate]) => s + (rate * tt) / 60 / item(res).stack * 1.1, 0);
      const drones = Math.max(1, Math.ceil(stacks / LOGI.droneStacks));
      part("Drone Port", drones * 2);
      part("Drone", drones);
      for (let k = 1; k <= drones; k++) {
        const out = `${o.id} ${label} Drone ${k}`;
        const inn = `${HQ} ${o.id} ${label} Drone ${k}`;
        addName("Drone Port", out, o.id);
        addName("Drone Port", inn, HQ);
        g.steps.push(`Pair ${k}: build a Drone Port named "${out}" at ${o.id} and one named "${inn}" at ${HQ}. Put a Drone in "${out}" and set its destination to "${inn}".`);
      }
      g.steps.push(`Belt the outpost's ${label} into the ${o.id} port${drones > 1 ? "s" : ""}. Feed Batteries into the ${o.id} port${drones > 1 ? "s" : ""}: drones use them for every trip (the port shows the exact use).`);
      g.steps.push(`At ${HQ}, belt the port output${drones > 1 ? "s" : ""} into ${Object.keys(o.items).map((r) => `"${HQ} ${shortName(data, r)} Buffer"`).join(" and ")}, then into the input manifold. Round trip about ${Math.round(tt)} s.`);
      for (const r of Object.keys(o.items)) { part("Industrial Storage Container", 1); addName("Storage", `${HQ} ${shortName(data, r)} Buffer`, HQ); }
      g.trip = tt;
    }
    addDetails(data, g, o, mode, distance);
    return g;
  });

  // Water
  let water = null;
  if (lg.water.extractors) {
    const lines = Math.ceil(lg.water.rate / 600 - 1e-9);
    const p = pumpsFor(Math.max(0, siteZ - 0 + LOGI.floorHeight)); // lakes sit near sea level at worst
    water = { extractors: lg.water.extractors, rate: lg.water.rate, lines, pumps: p };
    bill.add("Water Extractor", lg.water.extractors);
    bill.add("Pipeline Mk.2", lines * 150, "m", "estimate from the nearest water");
    bill.add("Industrial Fluid Buffer", 1);
    names.push({ kind: "Fluid Buffer", name: `${HQ} Water Buffer`, where: HQ, route: "Water" });
  }

  // Inside the factory
  const factory = buildFactory(data, plan, lg, bill);
  for (const p of factory.products) {
    names.push({ kind: p.fluid ? "Fluid Buffer" : "Storage", name: `${HQ} ${data.items[p.item].name} Output`, where: HQ, route: "Products" });
  }

  // Dedupe names
  const seen = new Set();
  const uniqueNames = names.filter((n) => (seen.has(n.name) ? false : seen.add(n.name)));
  return { name: HQ, siteZ, routes, water, factory, bill: sortBill(bill.list()), names: uniqueNames };
}

const POWER = { "Train Station": 50, "Freight Platform": 50, "Fluid Freight Platform": 50, "Truck Station": 20, "Fluid Truck Station": 20, "Drone Port": 100, "Pipeline Pump Mk.1": 4, "Pipeline Pump Mk.2": 8 };

/**
 * Extra detail for one route: the chain of buildings from node to factory,
 * a timetable (what each trip carries, how full the vehicles are),
 * buffer time at the factory and the power the route draws.
 */
function addDetails(data, g, o, mode, distance) {
  const item = (i) => data.items[i];
  const count = (name) => g.parts.list().filter((p) => p.name === name).reduce((s, p) => s + p.qty, 0);
  const total = Object.values(g.items).reduce((s, v) => s + v, 0);
  // power
  const miners = o.extraction.reduce((s, e) => s + data.extractors[e.extractor].power * Math.pow(e.clock, 1.321929), 0);
  let stations = 0;
  for (const [n, mw] of Object.entries(POWER)) stations += count(n) * mw;
  g.power = { miners, stations, total: miners + stations, locomotivePeak: mode === "train" ? count("Electric Locomotive") * 110 : 0 };

  // the chain, outpost to factory
  const ex = [...new Set(o.extraction.map((e) => data.extractors[e.extractor].name))];
  const chain = [{ name: ex[0], label: `${o.extraction.length}× ${ex.join(" / ")}`, sub: `${o.extraction.length} node${o.extraction.length > 1 ? "s" : ""}` }];
  const lineOf = (res, rate) => { const t = beltFor(rate, item(res).liquid); return { name: item(res).liquid ? `Pipeline ${t.tier}` : `Conveyor Belt ${t.tier}`, t }; };
  const main = Object.entries(g.items).sort(([, a], [, b]) => b - a)[0];
  if (g.onSite || mode === "belt" || mode === "pipe") {
    const l = lineOf(main[0], main[1]);
    chain.push({ name: l.name, label: `${l.t.lines}× ${l.name}`, sub: g.onSite ? "into the factory" : `${(distance * LOGI.terrain / 1000).toFixed(2)} km` });
    if (!g.onSite) chain.push({ name: item(main[0]).liquid ? "Fluid Buffer" : "Industrial Storage Container", label: "Buffer", sub: "at the factory" });
  } else if (mode === "train") {
    const p = g.platforms || [];
    chain.push({ name: "Conveyor Belt Mk.5", label: "Belts to platforms", sub: `${p.length} platform${p.length > 1 ? "s" : ""}` });
    chain.push({ name: "Train Station", label: "Load station", sub: g.names.find((n) => n.kind === "Train Station")?.name });
    chain.push({ name: "Electric Locomotive", label: `${count("Electric Locomotive")} locomotives, ${count("Freight Car")} cars`, sub: `${(distance * LOGI.railTerrain / 1000).toFixed(2)} km of rail` });
    chain.push({ name: "Train Station", label: "Unload station", sub: g.names.filter((n) => n.kind === "Train Station")[1]?.name });
    chain.push({ name: p.some((x) => x.fluid) ? "Industrial Fluid Buffer" : "Industrial Storage Container", label: "Buffers", sub: `${p.length}, one per platform` });
  } else if (mode === "truck") {
    chain.push({ name: g.vehicles?.trucks ? "Truck Station" : "Fluid Truck Station", label: "Load station", sub: o.id });
    if (g.vehicles?.trucks) chain.push({ name: "Truck", label: `${g.vehicles.trucks} Truck${g.vehicles.trucks > 1 ? "s" : ""}`, sub: "48 slots each" });
    if (g.vehicles?.fluidTrucks) chain.push({ name: "Fluid Truck", label: `${g.vehicles.fluidTrucks} Fluid Truck${g.vehicles.fluidTrucks > 1 ? "s" : ""}`, sub: "3,200 m³ each" });
    chain.push({ name: g.vehicles?.trucks ? "Truck Station" : "Fluid Truck Station", label: "Unload station", sub: "at the factory" });
    chain.push({ name: "Industrial Storage Container", label: "Buffers", sub: "then the manifold" });
  } else if (mode === "drone") {
    chain.push({ name: "Drone Port", label: `${count("Drone Port") / 2} port${count("Drone Port") > 2 ? "s" : ""} here`, sub: "with Batteries" });
    chain.push({ name: "Drone", label: `${count("Drone")} Drone${count("Drone") > 1 ? "s" : ""}`, sub: `${(distance / 1000).toFixed(2)} km flight` });
    chain.push({ name: "Drone Port", label: "Ports at the factory", sub: "unload" });
    chain.push({ name: "Industrial Storage Container", label: "Buffers", sub: "then the manifold" });
  }
  chain.push({ name: "Foundation 4m (FICSIT)", label: "Factory", sub: "input manifold" });
  g.chain = chain;

  // timetable
  const tt = g.trip;
  const rows = Object.entries(g.items).map(([res, rate]) => {
    const fluid = !!item(res).liquid;
    return { item: res, fluid, rate, perTrip: tt ? (rate * tt) / 60 : 0 };
  });
  let cap = 0, vehicles = 0, fill = null;
  if (mode === "train" && g.platforms) {
    vehicles = Math.max(1, Math.ceil(g.platforms.length / TRANSPORT.train.carsPerTrain));
    for (const r of rows) {
      const cars = g.platforms.filter((p) => p.res === r.item).length;
      r.capacity = cars * (r.fluid ? LOGI.fluidCar : LOGI.freightCar * item(r.item).stack) * vehicles;
      r.fill = r.perTrip / r.capacity;
      r.unit = r.fluid ? "m³" : "items";
      r.holder = `${cars} car${cars > 1 ? "s" : ""}`;
    }
  } else if (mode === "truck") {
    vehicles = (g.vehicles?.trucks || 0) + (g.vehicles?.fluidTrucks || 0);
    const slotCap = (g.vehicles?.trucks || 0) * LOGI.truckSlots;
    const slotUse = rows.filter((r) => !r.fluid).reduce((s, r) => s + r.perTrip / item(r.item).stack, 0);
    for (const r of rows) {
      if (r.fluid) { const n = Math.max(1, Math.ceil(r.perTrip * 1.1 / LOGI.fluidTruck)); r.capacity = n * LOGI.fluidTruck; r.fill = r.perTrip / r.capacity; r.holder = `${n} fluid truck${n > 1 ? "s" : ""}`; }
      else { r.capacity = slotCap * item(r.item).stack; r.fill = slotUse / slotCap; r.holder = `${g.vehicles.trucks} truck${g.vehicles.trucks > 1 ? "s" : ""}`; }
      r.unit = r.fluid ? "m³" : "items";
    }
  } else if (mode === "drone") {
    vehicles = count("Drone");
    const use = rows.reduce((s, r) => s + r.perTrip / (r.fluid ? 100 : item(r.item).stack), 0);
    for (const r of rows) { r.capacity = vehicles * LOGI.droneStacks * (r.fluid ? 100 : item(r.item).stack); r.fill = use / (vehicles * LOGI.droneStacks); r.unit = "items"; r.holder = `${vehicles} drone${vehicles > 1 ? "s" : ""}`; }
  } else {
    for (const r of rows) { const t = beltFor(r.rate, r.fluid); r.capacity = t.cap * t.lines; r.fill = r.rate / r.capacity; r.unit = r.fluid ? "m³/min" : "/min"; r.holder = `${t.lines}× ${r.fluid ? "Pipe" : "Belt"} ${t.tier}`; }
  }
  if (rows.length && rows[0].fill != null) fill = Math.max(...rows.map((r) => r.fill));
  // buffer at the factory: how long it keeps the factory running if deliveries stop
  for (const r of rows) {
    const store = r.fluid ? (mode === "belt" || mode === "pipe" ? LOGI.fluidBuffer : LOGI.industrialFluidBuffer) : LOGI.industrialStorage * item(r.item).stack;
    const boxes = mode === "train" && g.platforms ? Math.max(1, g.platforms.filter((p) => p.res === r.item).length) : 1;
    r.bufferMin = (store * boxes) / r.rate;
  }
  g.timetable = {
    trip: tt || 0,
    vehicles,
    tripsPerHour: tt ? (3600 / tt) * Math.max(1, vehicles) : 0,
    rows,
    fill,
    total,
  };
}

/** Building costs of a bill: { item: amount } using game data build recipes. Lengths per metre are estimates. */
export function billCost(data, bill) {
  const byName = {};
  for (const b of Object.values(data.buildings || {})) byName[b.name] = b;
  const perUnit = (name, unit) => {
    if (unit !== "m") return 1;
    if (name === "Railway") return 1 / 12;            // one Steel Pipe + Steel Beam per 12 m
    if (/^Conveyor Belt|^Pipeline Mk/.test(name)) return 0.5; // about 0.5 parts per metre
    return 1;
  };
  const out = {};
  const missing = [];
  for (const row of bill) {
    const b = byName[row.name];
    if (!b || !b.cost?.length) { if (!Object.values(data.items).some((i) => i.name === row.name)) missing.push(row.name); continue; }
    const n = Math.ceil(row.qty * perUnit(row.name, row.unit));
    for (const [it, q] of b.cost) out[it] = (out[it] || 0) + q * n;
  }
  return { items: out, missing };
}

/** Belts, splitters, mergers, pipes and lifts inside the main factory. */
function buildFactory(data, plan, lg, bill) {
  const floorOf = new Map();
  const rowsOf = new Map();
  lg.platform.floors.forEach((f, fi) => f.rows.forEach((row) => {
    const k = row.step.recipe;
    if (!floorOf.has(k)) floorOf.set(k, fi);
    (rowsOf.get(k) || rowsOf.set(k, []).get(k)).push(row);
  }));
  const producerFloor = {};
  for (const s of plan.steps) for (const o of s.outputs) (producerFloor[o.item] ||= new Set()).add(floorOf.get(s.recipe) ?? 0);

  const rows = plan.steps.map((s) => {
    const fl = floorOf.get(s.recipe) ?? 0;
    const rowLen = (rowsOf.get(s.recipe) || []).reduce((m, r) => Math.max(m, r.w), 0) || 20;
    const inputs = s.inputs.map((inp) => {
      const fluid = !!data.items[inp.item]?.liquid;
      const t = beltFor(inp.rate, fluid);
      // Each belt line feeds its share of the machines; the last machine on a line needs no splitter.
      const splitters = fluid ? 0 : Math.max(0, s.count - t.lines);
      const from = producerFloor[inp.item] ? [...producerFloor[inp.item]] : [0];
      const lifts = fluid ? 0 : from.reduce((n, f) => n + Math.ceil((Math.abs(fl - f) * LOGI.floorHeight) / LOGI.liftHeight) * (f === fl ? 0 : t.lines), 0);
      const pumps = fluid && fl > 0 ? pumpsFor(fl * LOGI.floorHeight) : { mk: 0, count: 0 };
      bill.add(fluid ? `Pipeline ${t.tier}` : `Conveyor Belt ${t.tier}`, Math.round((rowLen + 16) * t.lines), "m", "factory manifolds");
      bill.add("Conveyor Splitter", splitters);
      bill.add("Conveyor Lift Mk.1", lifts, "", "upgrade to the belt's tier");
      if (pumps.count) bill.add(`Pipeline Pump Mk.${pumps.mk}`, pumps.count);
      return { item: inp.item, rate: inp.rate, fluid, tier: t.tier, lines: t.lines, splitters, lifts, pumps, fromFloors: from.map((f) => f + 1) };
    });
    const outputs = s.outputs.map((o) => {
      const fluid = !!data.items[o.item]?.liquid;
      const t = beltFor(o.rate, fluid);
      const mergers = fluid ? 0 : Math.max(0, s.count - t.lines);
      bill.add(fluid ? `Pipeline ${t.tier}` : `Conveyor Belt ${t.tier}`, Math.round((rowLen + 16) * t.lines), "m", "factory manifolds");
      bill.add("Conveyor Merger", mergers);
      return { item: o.item, rate: o.rate, fluid, tier: t.tier, lines: t.lines, mergers };
    });
    return { step: s, floor: fl + 1, inputs, outputs };
  });
  const outputsOut = Object.entries(plan.targets).map(([i, r]) => {
    const fluid = !!data.items[i]?.liquid;
    const t = beltFor(r, fluid);
    bill.add(fluid ? "Industrial Fluid Buffer" : "Industrial Storage Container", 1, "", "product storage");
    return { item: i, rate: r, fluid, tier: t.tier, lines: t.lines };
  });
  return { rows, products: outputsOut, floors: lg.platform.floors.length };
}

const ORDER = ["Train Station", "Freight Platform", "Fluid Freight Platform", "Electric Locomotive", "Freight Car", "Railway",
  "Block Signal", "Path Signal", "Truck Station", "Truck", "Fluid Truck Station", "Fluid Truck", "Foundation 4m (FICSIT)", "Drone Port", "Drone", "Industrial Storage Container", "Storage Container",
  "Industrial Fluid Buffer", "Fluid Buffer", ...BELTS.map((b) => `Conveyor Belt ${b.name}`), "Conveyor Splitter", "Conveyor Merger",
  "Conveyor Lift Mk.1", "Conveyor Pole", ...PIPES.map((p) => `Pipeline ${p.name}`), "Pipeline Pump Mk.1", "Pipeline Pump Mk.2",
  "Valve", "Pipeline Support"];
function sortBill(list) {
  const idx = (n) => { const i = ORDER.indexOf(n); return i < 0 ? 999 : i; };
  return list.sort((a, b) => idx(a.name) - idx(b.name) || a.name.localeCompare(b.name));
}

function fmtN(v) {
  if (v >= 100) return Math.round(v).toLocaleString("en-US");
  if (v >= 10) return (Math.round(v * 10) / 10).toString();
  return (Math.round(v * 100) / 100).toString();
}

/** Plain-text version of the guide, for copying into notes. */
export function guideText(data, guide) {
  const L = [];
  L.push(`${guide.name}: logistics build guide`, "");
  L.push("Names", ...guide.names.map((n) => `- ${n.kind}: ${n.name}`), "");
  for (const r of guide.routes) {
    L.push(`${r.id} (${r.label}): ${r.onSite ? "next to the factory" : `${r.mode}, ${Math.round(r.distance)} m, ${r.rise >= 0 ? "+" : ""}${r.rise} m height`}`);
    r.steps.forEach((s, i) => L.push(`  ${i + 1}. ${s}`));
    L.push("");
  }
  L.push("Bill of materials", ...guide.bill.map((b) => `- ${b.name}: ${Math.round(b.qty).toLocaleString("en-US")}${b.unit ? " " + b.unit : ""}`));
  return L.join("\n");
}
