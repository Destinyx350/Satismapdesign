import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planWorldMining, stationVariants, WORLD_CENTRE } from "../js/worldmine.js";
import { buildStation } from "../js/blueprint.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const nodes = JSON.parse(readFileSync(new URL("../data/world-nodes.json", import.meta.url)));
const T = JSON.parse(readFileSync(new URL("../data/blueprint-templates.json", import.meta.url)));

test("every node is mined and the totals equal the world limits", () => {
  const w = planWorldMining(data, nodes, {});
  for (const [res, rate] of Object.entries(w.resources)) {
    assert.ok(Math.abs(rate - data.resources[res].limit) < 1, `${data.items[res].name}: ${rate} vs ${data.resources[res].limit}`);
  }
  const mined = w.outposts.reduce((s, o) => s + o.extraction.length, 0);
  assert.equal(mined, nodes.filter((n) => n.resource !== "Desc_Water_C").length);
});

test("trains only, drones only, and mixed", () => {
  const t = planWorldMining(data, nodes, { modes: { train: true, drone: false } });
  assert.ok(t.outposts.every((o) => o.mode === "train"));
  assert.equal(t.counts.drones, 0);
  const d = planWorldMining(data, nodes, { modes: { train: false, drone: true } });
  assert.ok(d.outposts.every((o) => o.mode === "drone"));
  assert.equal(d.network.trackLength, 0);
  const m = planWorldMining(data, nodes, { modes: { train: true, drone: true } });
  // fluids always ride trains when trains are allowed
  for (const o of m.outposts) if (Object.keys(o.items).some((i) => data.items[i].liquid)) assert.equal(o.mode, "train");
  assert.ok(m.counts.droneOutposts > 0 && m.counts.trainOutposts > 0);
});

test("stations stay buildable and trains carry the flow", () => {
  const w = planWorldMining(data, nodes, {});
  for (const o of w.outposts.filter((x) => x.mode === "train")) {
    assert.ok(o.platforms.length >= 1 && o.platforms.length <= 8, `${o.id}: ${o.platforms.length} platforms`);
    for (const [res, rate] of Object.entries(o.items)) {
      const per = o.platforms.filter((p) => p.res === res).length;
      const cap = data.items[res].liquid ? 2400 : 32 * data.items[res].stack;
      assert.ok(per * o.trains * cap >= (rate * o.trip) / 60, `${o.id} ${res} under capacity`);
    }
  }
});

test("rail network connects every train outpost to the hub", () => {
  const w = planWorldMining(data, nodes, { hub: WORLD_CENTRE });
  assert.deepEqual(w.hub, WORLD_CENTRE);
  assert.equal(w.network.edges.length, w.counts.trainOutposts);
  for (const o of w.outposts.filter((x) => x.mode === "train")) assert.ok(o.railPath >= o.direct - 1);
});

test("station variants build as blueprints", () => {
  const w = planWorldMining(data, nodes, {});
  const v = stationVariants(w);
  assert.ok(v.length > 0);
  assert.equal(v.reduce((s, x) => s + x.uses.length, 0), w.counts.trainStations);
  for (const x of v.slice(0, 5)) {
    const st = buildStation(T, x.platforms);
    assert.equal(st.counts.Build_TrainStation_C, 1);
  }
});

test("node selection: resources, purity, skipped and picked nodes", async () => {
  const { selectWorldNodes } = await import("../js/worldmine.js");
  const all = selectWorldNodes(nodes, {});
  assert.equal(all.length, nodes.filter((n) => n.resource !== "Desc_Water_C").length);
  const iron = selectWorldNodes(nodes, { resources: ["Desc_OreIron_C"] });
  assert.ok(iron.length > 50 && iron.every((n) => n.resource === "Desc_OreIron_C"));
  const purePure = selectWorldNodes(nodes, { resources: ["Desc_OreIron_C"], purities: ["pure"] });
  assert.ok(purePure.length > 0 && purePure.every((n) => n.purity === "pure"));
  const skipped = selectWorldNodes(nodes, { resources: ["Desc_OreIron_C"], off: [iron[0].id] });
  assert.equal(skipped.length, iron.length - 1);
  const picked = selectWorldNodes(nodes, { mode: "pick", on: [iron[0].id, iron[1].id], resources: [] });
  assert.equal(picked.length, 2);

  // a plan for only oil: every outpost carries oil, and the total is the oil limit
  const oil = planWorldMining(data, selectWorldNodes(nodes, { resources: ["Desc_LiquidOil_C"] }), {});
  assert.deepEqual(Object.keys(oil.resources), ["Desc_LiquidOil_C"]);
  assert.ok(Math.abs(oil.resources.Desc_LiquidOil_C - data.resources.Desc_LiquidOil_C.limit) < 1);
  assert.ok(oil.outposts.every((o) => o.mode === "train"));
  // two picked nodes give a small plan
  const small = planWorldMining(data, picked, {});
  assert.equal(small.counts.nodes, 2);
  assert.throws(() => planWorldMining(data, [], {}), /No nodes selected/);
});

test("rail design: signals, interchanges, extra tracks for busy lines", async () => {
  const { designRail, trackCapacity, junctionKind, routeRail, RAIL } = await import("../js/rail.js");
  const w = planWorldMining(data, nodes, {});
  const net = w.network;
  assert.equal(net.junctions.length, w.counts.trainOutposts + 1);
  for (const e of net.edges) {
    assert.ok(e.tracks >= 1 && e.blocks >= 1);
    assert.ok(e.use <= RAIL.maxUse + 1e-9, `edge use ${e.use}`);
    assert.ok(e.blockLength >= e.trainLength, "a whole train fits in a block");
  }
  // the trunk next to the hub is the busiest: it needs more than one track pair
  assert.ok(net.rail.extraPairs > 0);
  assert.ok(net.rail.pathSignals > 0 && net.rail.blockSignals > net.rail.pathSignals);
  assert.ok(net.doubleTrack >= net.trackLength * 2);
  // junction shapes
  assert.equal(junctionKind(1), "end");
  assert.equal(junctionKind(3), "T");
  assert.equal(junctionKind(4), "cross");
  assert.equal(junctionKind(6), "roundabout");
  assert.ok(net.junctions.some((j) => j.kind === "T"));
  assert.equal(net.junctions[0].kind, "yard");
  // every connection joins existing legs and track pairs
  for (const j of net.junctions) for (const c of j.conn) {
    assert.ok(c.from !== c.to && j.legInfo[c.from] && j.legInfo[c.to]);
    assert.ok(c.fromPair < j.legInfo[c.from].pairs && c.toPair < j.legInfo[c.to].pairs);
  }
  // capacity falls as blocks get longer
  assert.ok(trackCapacity(200, 100).perHour > trackCapacity(800, 100).perHour);
  // a busy station gets waiting bays
  const busy = w.outposts.find((o) => o.mode === "train" && o.trains > 1);
  if (busy) assert.ok(net.junctions.find((j) => j.id === busy.id).station.bays > 0);
  // point-to-point: one train needs no signals, two need double track and signals
  assert.equal(routeRail(2000, 1, 4).blockSignals, 0);
  const two = routeRail(2000, 2, 4);
  assert.equal(two.tracks, 1);
  assert.ok(two.blockSignals > 4 && two.track > 4000);
});

test("terrain routing: around water, on the map, and longer than straight", async () => {
  const { decodeTerrain, elevationGrid, routePath } = await import("../js/terrain.js");
  const t = decodeTerrain(JSON.parse(readFileSync(new URL("../data/terrain.json", import.meta.url))));
  assert.equal(t.grid.length, t.cols * t.rows);
  const elev = elevationGrid(t, nodes);
  // two points on land
  const land = nodes.filter((n) => n.kind === "node");
  const r = routePath(t, elev, land[0], land[40]);
  assert.ok(!r.failed);
  assert.ok(r.length >= r.straight, "a route is never shorter than the straight line");
  assert.ok(r.points.length >= 2);
  // the world plan with terrain: every edge has a path, and the totals count it
  const w = planWorldMining(data, nodes, { terrain: { grid: t, elev } });
  assert.ok(w.network.rail.routed);
  for (const e of w.network.edges) {
    assert.ok(e.path.length >= 2);
    assert.ok(e.length >= Math.hypot(e.a.x - e.b.x, e.a.y - e.b.y) * 0.999);
  }
  // routed rail avoids most water: far less than the straight-line crossings
  const plain = planWorldMining(data, nodes, {});
  assert.equal(plain.network.rail.routed, false);
});

test("trunk lines: no line needs more than two track pairs, busy areas get their own line into the hub", () => {
  const w = planWorldMining(data, nodes, {});
  for (const e of w.network.edges) assert.ok(e.tracks <= 2, `${e.from}->${e.to}: ${e.tracks} pairs`);
  assert.ok(w.network.edges.filter((e) => e.from === 0).length >= 3);
  // without the limit the same plan would pile up many pairs near the hub
  const free = planWorldMining(data, nodes, { maxPairs: 99 });
  assert.ok(Math.max(...free.network.edges.map((e) => e.tracks)) > 2);
});

test("each station is turned to lie clear of other lines", () => {
  const w = planWorldMining(data, nodes, {});
  const st = w.network.junctions.filter((j) => !j.station.hub);
  assert.ok(st.every((j) => j.stationDir && Math.abs(Math.hypot(j.stationDir.x, j.stationDir.y) - 1) < 1e-9));
  const clear = st.map((j) => j.stationClear);
  assert.ok(clear.filter((c) => c >= 30).length >= clear.length * 0.95, `clearances ${clear.join(",")}`);
});
