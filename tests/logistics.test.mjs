import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { solvePlan, defaultRecipeSet } from "../js/planner.js";
import { assignNodes, bestSite, transportOptions, planLogistics, demoNodes, geometricMedian, layoutPlatform } from "../js/logistics.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));

test("nearest nodes are used first and clocks stay within 250%", () => {
  const nodes = [
    { id: "a", resource: "Desc_OreIron_C", purity: "normal", x: 100, y: 0 },
    { id: "b", resource: "Desc_OreIron_C", purity: "pure", x: 2000, y: 0 },
  ];
  const { extraction, shortages } = assignNodes(data, { Desc_OreIron_C: 700 }, nodes, { x: 0, y: 0 }, { minerTier: 3, maxClock: 2.5 });
  assert.equal(extraction[0].node.id, "a");
  assert.equal(extraction[0].rate, 600); // Mk.3 normal at 250%
  assert.equal(extraction[1].rate, 100);
  assert.ok(extraction.every((e) => e.clock <= 2.5));
  assert.deepEqual(shortages, {});
});

test("shortages are reported when nodes run out", () => {
  const nodes = [{ id: "a", resource: "Desc_OreIron_C", purity: "impure", x: 0, y: 0 }];
  const { shortages } = assignNodes(data, { Desc_OreIron_C: 500 }, nodes, { x: 0, y: 0 }, { minerTier: 1, maxClock: 1 });
  assert.equal(shortages.Desc_OreIron_C, 470);
});

test("geometric median sits between weighted points", () => {
  const p = geometricMedian([{ x: 0, y: 0, w: 1 }, { x: 100, y: 0, w: 1 }, { x: 50, y: 100, w: 3 }]);
  assert.ok(p.x > 30 && p.x < 70 && p.y > 20);
});

test("transport choice: belt short, train long and heavy, drone long and light", () => {
  const ore = (r) => ({ Desc_OreIron_C: r });
  assert.equal(transportOptions(data, 200, ore(480))[0].mode, "belt");
  assert.equal(transportOptions(data, 3000, ore(1200))[0].mode, "train");
  assert.equal(transportOptions(data, 3000, { Desc_Computer_C: 5 })[0].mode, "drone");
  assert.equal(transportOptions(data, 300, { Desc_LiquidOil_C: 300 })[0].mode, "pipe");
  const fluidLong = transportOptions(data, 4000, { Desc_LiquidOil_C: 600 });
  assert.ok(!fluidLong.some((o) => o.mode === "drone"));
  assert.equal(fluidLong[0].mode, "train");
  // game 1.2: Fluid Trucks carry fluids (3,200 m3 each)
  const ft = fluidLong.find((o) => o.mode === "truck");
  assert.match(ft.detail, /fluid truck/);
});

test("disabled tech is never chosen", () => {
  const opts = transportOptions(data, 3000, { Desc_OreIron_C: 1200 }, { truck: false, train: false, drone: false });
  assert.deepEqual(opts.map((o) => o.mode), ["belt"]);
});

test("full logistics plan on demo nodes", () => {
  const plan = solvePlan(data, { targets: { Desc_ModularFrameHeavy_C: 5, Desc_Plastic_C: 30 }, recipes: defaultRecipeSet(data) });
  const nodes = demoNodes();
  const lg = planLogistics(data, plan, { nodes, autoSite: true, tech: { truck: true, train: true, drone: true } });
  assert.ok(Number.isFinite(lg.site.x) && Number.isFinite(lg.site.y));
  assert.deepEqual(lg.shortages, {});
  assert.ok(lg.outposts.length >= 1);
  assert.ok(lg.platform.floors.length >= 1);
  assert.ok(lg.power.total > plan.power);
  const best = bestSite(data, plan.raw, nodes);
  assert.ok(Number.isFinite(best.x));
});

test("platform layout keeps every machine on a floor", () => {
  const plan = solvePlan(data, { targets: { Desc_Computer_C: 10 }, recipes: defaultRecipeSet(data) });
  const lay = layoutPlatform(data, plan);
  const placed = lay.floors.flatMap((f) => f.rows).reduce((s, r) => s + r.machines.length, 0);
  const needed = plan.steps.reduce((s, st) => s + st.count, 0);
  assert.equal(placed, needed);
  for (const f of lay.floors) for (const r of f.rows) assert.ok(r.y + r.h <= lay.side && r.x + r.w <= lay.side);
});

const world = JSON.parse(readFileSync(new URL("../data/world-nodes.json", import.meta.url)));

test("real world nodes: node counts and coordinates inside the map", () => {
  const miners = world.filter((n) => n.kind === "node");
  assert.equal(miners.length, 459);
  for (const n of world) {
    assert.ok(n.x > -3247 && n.x < 4254 && n.y > -3750 && n.y < 3750, n.id);
    assert.ok(data.resources[n.resource], n.resource);
  }
});

test("resource well satellites use the Resource Well Extractor", () => {
  const plan = solvePlan(data, { targets: { Desc_NitrogenGas_C: 200 }, recipes: defaultRecipeSet(data) });
  const lg = planLogistics(data, plan, { nodes: world, autoSite: true });
  assert.ok(lg.extraction.length > 0);
  assert.ok(lg.extraction.every((e) => e.extractor === "Desc_FrackingExtractor_C"));
});

test("multi-start site search is no worse than the single centroid start", async () => {
  const { haulCost, assignNodes } = await import("../js/logistics.js");
  const plan = solvePlan(data, { targets: { Desc_Computer_C: 10, Desc_ModularFrameHeavy_C: 5 }, recipes: defaultRecipeSet(data) });
  const many = bestSite(data, plan.raw, world);
  const one = bestSite(data, plan.raw, world, { starts: 0.0001 });
  const cost = (s) => { const a = assignNodes(data, plan.raw, world, s); return haulCost(a.extraction, a.shortages, s); };
  assert.ok(cost(many) <= cost(one) + 1e-6);
});

test("a large late-game plan on the real map has no shortages and runs fast", () => {
  const plan = solvePlan(data, { targets: { Desc_SpaceElevatorPart_9_C: 2, Desc_ModularFrameFused_C: 3 }, recipes: defaultRecipeSet(data) });
  const t = Date.now();
  const lg = planLogistics(data, plan, { nodes: world, autoSite: true });
  assert.ok(Date.now() - t < 5000, `took ${Date.now() - t} ms`);
  assert.deepEqual(lg.shortages, {});
});

test("vehicles only: no long belts or pipes, fluids by train, fluid truck or packaged", () => {
  const only = { truck: true, train: true, drone: true, vehiclesOnly: true };
  for (const [d, items] of [[400, { Desc_OreIron_C: 480 }], [700, { Desc_LiquidOil_C: 300 }], [2000, { Desc_Computer_C: 5 }], [1500, { Desc_OreCopper_C: 1200 }]]) {
    const best = transportOptions(data, d, items, only)[0];
    assert.ok(["train", "truck", "drone"].includes(best.mode), `${d} m: ${best.mode}`);
  }
  assert.equal(transportOptions(data, 700, { Desc_LiquidOil_C: 300 }, only)[0].mode, "train");
  const noTrain = transportOptions(data, 1500, { Desc_LiquidOil_C: 120 }, { truck: true, train: false, drone: true, vehiclesOnly: true })[0];
  assert.equal(noTrain.mode, "truck");
  assert.match(noTrain.detail, /fluid truck/);
  const dronesOnly = transportOptions(data, 1500, { Desc_LiquidOil_C: 120 }, { truck: false, train: false, drone: true, vehiclesOnly: true })[0];
  assert.equal(dronesOnly.mode, "drone");
  assert.match(dronesOnly.detail, /Packager/);
});

test("a factory fed by a world-mining hub takes raw resources from it first", async () => {
  const { solvePlan, defaultRecipeSet } = await import("../js/planner.js");
  const plan = solvePlan(data, { targets: { Desc_IronPlateReinforced_C: 30 }, recipes: defaultRecipeSet(data) });
  const iron = plan.raw.Desc_OreIron_C;
  // the hub has plenty of iron but no other ores
  const lg = planLogistics(data, plan, { nodes: world, autoSite: true, supply: { name: "HUB", at: { x: 0, y: 0 }, items: { Desc_OreIron_C: 100000 } } });
  assert.ok(Math.abs(lg.supply.items.Desc_OreIron_C - iron) < 1e-6);
  assert.ok(!lg.extraction.some((e) => e.resource === "Desc_OreIron_C"), "no iron node needed");
  assert.ok(lg.supply.distance < 400, "the factory stands beside the hub");
  // a small hub covers only part; nodes cover the rest
  const part = planLogistics(data, plan, { nodes: world, autoSite: true, supply: { name: "HUB", at: { x: 0, y: 0 }, items: { Desc_OreIron_C: iron / 2 } } });
  const mined = part.extraction.filter((e) => e.resource === "Desc_OreIron_C").reduce((a, e) => a + e.rate, 0);
  assert.ok(mined >= iron / 2 - 1e-6);
});
