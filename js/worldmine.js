// World mining: extract every ore and oil node on the map and bring it all to
// one hub, using only trains and/or drones. Builds outposts, a shared rail
// network (a minimum spanning tree from the hub, laid as double track), a
// vehicle plan per outpost, and the station list for blueprints.
import { nodeCapacity, buildOutposts, geometricMedian, dist, TRANSPORT, WORLD } from "./logistics.js";
import { MAX_CLOCK } from "./planner.js";
import { shortName } from "./buildplan.js";
import { designRail } from "./rail.js";
import { routePath } from "./terrain.js";

export const WORLD_CENTRE = { x: Math.round((WORLD.minX + WORLD.maxX) / 2), y: Math.round((WORLD.minY + WORLD.maxY) / 2) };
const RAIL_TERRAIN = 1.2;
const DRONE_LIMIT = 4; // more drones than this for one outpost: a train is simpler

/** Prim's minimum spanning tree over points (index 0 is the hub). */
function spanningTree(points) {
  const n = points.length;
  const inTree = new Array(n).fill(false);
  const best = new Array(n).fill(Infinity);
  const parent = new Array(n).fill(-1);
  best[0] = 0;
  for (let k = 0; k < n; k++) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!inTree[i] && (u < 0 || best[i] < best[u])) u = i;
    inTree[u] = true;
    for (let v = 0; v < n; v++) {
      if (inTree[v]) continue;
      const d = dist(points[u], points[v]);
      if (d < best[v]) { best[v] = d; parent[v] = u; }
    }
  }
  return parent;
}

export const PURITIES = ["impure", "normal", "pure"];

/**
 * Which nodes to mine.
 * sel.mode "filter": every node of the chosen resources and purities, minus sel.off.
 * sel.mode "pick": only the nodes in sel.on.
 * sel.resources: list of resource ids, or null for all; sel.purities: list, or null for all.
 */
export function selectWorldNodes(nodes, sel = {}) {
  const mined = nodes.filter((n) => n.resource !== "Desc_Water_C");
  if (sel.mode === "pick") {
    const on = new Set(sel.on || []);
    return mined.filter((n) => on.has(n.id));
  }
  const res = sel.resources ? new Set(sel.resources) : null;
  const pur = sel.purities ? new Set(sel.purities) : null;
  const off = new Set(sel.off || []);
  return mined.filter((n) => (!res || res.has(n.resource)) && (!pur || pur.has(n.purity)) && !off.has(n.id));
}

/**
 * @param nodes every node on the map
 * @param opts.hub {x,y} or null for the best centre
 * @param opts.modes { train: bool, drone: bool }
 */
export function planWorldMining(data, nodes, opts = {}) {
  const modes = { train: true, drone: true, ...(opts.modes || {}) };
  if (!modes.train && !modes.drone) modes.train = true;
  const minerTier = opts.minerTier ?? 3;
  const maxClock = opts.maxClock ?? MAX_CLOCK;
  const prefix = (opts.hubName || "HUB").trim() || "HUB";

  // 1. Every node at full output (belt or pipe capped).
  const extraction = nodes.filter((n) => n.resource !== "Desc_Water_C").map((node) => {
    const liquid = !!data.items[node.resource]?.liquid;
    const { extractor, base, cap } = nodeCapacity(data, node, minerTier, maxClock, liquid);
    return { node, resource: node.resource, extractor, rate: cap, clock: Math.min(maxClock, cap / base) };
  });

  if (!extraction.length) throw new Error("No nodes selected: choose at least one resource or node to mine.");

  // 2. The hub: the weighted centre of all output (shortest total haul), or a chosen point.
  const hub = opts.hub || (() => {
    const g = geometricMedian(extraction.map((e) => ({ x: e.node.x, y: e.node.y, w: e.rate })));
    return { x: Math.round(g.x), y: Math.round(g.y) };
  })();

  // 3. Outposts.
  const outposts = buildOutposts(extraction, opts.outpostRadius ?? 350, hub);

  // 4. Mode per outpost.
  const T = TRANSPORT;
  for (const o of outposts) {
    o.label = Object.keys(o.items).map((i) => shortName(data, i)).join("+");
    o.direct = dist(o, hub);
    const fluids = Object.keys(o.items).filter((i) => data.items[i]?.liquid);
    const droneTrip = (2 * o.direct) / T.drone.speed + 2 * T.drone.dwell;
    const stacks = Object.entries(o.items).reduce((s, [i, r]) => s + ((r * droneTrip) / 60 / (data.items[i].liquid ? 100 : data.items[i].stack)) * 1.1, 0);
    o.dronesNeeded = Math.max(1, Math.ceil(stacks / T.drone.stacks));
    o.packaged = fluids.length > 0 && !modes.train;
    if (!modes.train) o.mode = "drone";
    else if (!modes.drone) o.mode = "train";
    else o.mode = !fluids.length && o.dronesNeeded <= DRONE_LIMIT ? "drone" : "train";
    o.reason = o.mode === "drone"
      ? (modes.train ? `Light enough for ${o.dronesNeeded} drone${o.dronesNeeded > 1 ? "s" : ""}: no track needed.` : "Drones only.")
      : (!modes.drone ? "Trains only." : fluids.length ? "Carries fluid: freight cars at Fluid Freight Platforms." : `Too heavy for drones (${o.dronesNeeded} needed): a train.`);
  }

  // 5. Rail network: spanning tree over the hub and every train outpost.
  const railOutposts = outposts.filter((o) => o.mode === "train");
  const pts = [hub, ...railOutposts];
  const parent = spanningTree(pts);
  // with terrain data, every stretch follows the ground: around lakes, along gentle slopes
  const routes = [];
  if (opts.terrain) for (let i = 1; i < pts.length; i++) routes[i] = routePath(opts.terrain.grid, opts.terrain.elev, pts[parent[i]], pts[i]);
  const segLen = (i) => routes[i]?.length ?? dist(pts[i], pts[parent[i]]) * RAIL_TERRAIN;
  const edges = [];
  for (let i = 1; i < pts.length; i++) edges.push({ a: pts[parent[i]], b: pts[i], length: segLen(i) });
  const pathLen = (i) => { let L = 0; for (let k = i; k > 0; k = parent[k]) L += segLen(k); return L; };
  railOutposts.forEach((o, i) => { o.railPath = pathLen(i + 1); });
  const trackLength = edges.reduce((s, e) => s + e.length, 0);

  // 6. Vehicles per outpost.
  let trains = 0, locos = 0, cars = 0, fluidCars = 0, drones = 0;
  for (const o of outposts) {
    if (o.mode === "train") {
      const trip = (2 * o.railPath) / T.train.speed + 2 * T.train.dwell;
      o.trip = trip;
      // Cars needed per item for one round trip (+10%), then one train
      // composition (up to 8 cars) that every train on this route shares;
      // trains take turns at a station with one platform per car.
      const need = Object.entries(o.items).map(([res, rate]) => {
        const fluid = !!data.items[res].liquid;
        const per = (rate * trip) / 60 * 1.1;
        const n = Math.max(1, Math.ceil(fluid ? per / T.train.fluidCar : per / (T.train.carSlots * data.items[res].stack)));
        // a freight platform loads from two belts: at most 2,400/min each
        const byBelt = fluid ? Math.ceil(rate / 1200) : Math.ceil(rate / 2400);
        return { res, fluid, rate, n, byBelt };
      });
      let trainsN = Math.max(1, Math.ceil(need.reduce((s, x) => s + x.n, 0) / T.train.carsPerTrain));
      let comp;
      for (;;) {
        comp = need.map((x) => ({ ...x, c: Math.max(Math.ceil(x.n / trainsN), Math.min(x.byBelt, T.train.carsPerTrain)) }));
        if (comp.reduce((s, x) => s + x.c, 0) <= T.train.carsPerTrain || trainsN > 50) break;
        trainsN++;
      }
      o.platforms = comp.flatMap((x) => Array.from({ length: x.c }, () => ({ res: x.res, fluid: x.fluid, rate: x.rate / x.c })));
      o.trainsNeeded = trainsN;
      o.trains = o.trainsNeeded;
      trains += o.trains;
      locos += o.trains * 2;
      cars += o.platforms.length * o.trains;
      fluidCars += o.platforms.filter((p) => p.fluid).length * o.trains;
      o.names = { load: `${o.id} ${o.label} Load`, unload: `${prefix} ${o.id} ${o.label} Unload`, train: `${o.id} ${o.label} Train` };
    } else {
      o.trip = (2 * o.direct) / T.drone.speed + 2 * T.drone.dwell;
      o.drones = o.dronesNeeded;
      drones += o.drones;
      o.names = { load: `${o.id} ${o.label} Drone`, unload: `${prefix} ${o.id} ${o.label} Drone` };
    }
  }

  // 7. Rail design: interchanges, signals, extra track pairs, waiting bays.
  const rail = designRail(pts, parent, RAIL_TERRAIN, routes);

  // 8. Totals.
  const resources = {};
  for (const e of extraction) resources[e.resource] = (resources[e.resource] || 0) + e.rate;
  const hubStations = railOutposts.length;
  const hubPlatforms = railOutposts.reduce((s, o) => s + o.platforms.length, 0);
  return {
    hub,
    hubName: prefix,
    extraction,
    outposts,
    network: { edges: rail.edges, junctions: rail.junctions, rail: rail.totals, trackLength, doubleTrack: rail.totals.track },
    resources,
    counts: {
      nodes: extraction.length,
      outposts: outposts.length,
      trainOutposts: railOutposts.length,
      droneOutposts: outposts.length - railOutposts.length,
      trains, locomotives: locos, freightCars: cars - fluidCars, fluidCars,
      trainStations: railOutposts.length * 2,
      platforms: hubPlatforms * 2,
      fluidPlatforms: railOutposts.reduce((s, o) => s + o.platforms.filter((p) => p.fluid).length, 0) * 2,
      drones, dronePorts: drones * 2,
      hubStations, hubPlatforms,
    },
  };
}

/** The distinct station blueprints needed: identical layouts are shared. */
export function stationVariants(world) {
  const map = new Map();
  for (const o of world.outposts.filter((x) => x.mode === "train")) {
    for (const load of [true, false]) {
      const platforms = o.platforms.map((p) => ({ fluid: p.fluid, load, rate: Math.min(1200, Math.round(p.rate)) }));
      const mk = platforms.map((p) => (p.fluid ? "F" : p.rate > 780 ? "6" : p.rate > 480 ? "5" : p.rate > 270 ? "4" : p.rate > 120 ? "3" : "2"));
      const key = `${load ? "L" : "U"}-${mk.join("")}`;
      if (!map.has(key)) map.set(key, { key, load, platforms, uses: [] });
      map.get(key).uses.push({ outpost: o.id, where: load ? o.id : world.hubName, name: load ? o.names.load : o.names.unload });
    }
  }
  return [...map.values()].sort((a, b) => b.uses.length - a.uses.length);
}
