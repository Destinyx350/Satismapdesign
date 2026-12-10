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
