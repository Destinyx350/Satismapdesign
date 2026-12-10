import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { solvePlan, defaultRecipeSet } from "../js/planner.js";
import { planLogistics } from "../js/logistics.js";
import { buildGuide, guideText, pumpsFor, siteHeight, billCost, LOGI } from "../js/buildplan.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const world = JSON.parse(readFileSync(new URL("../data/world-nodes.json", import.meta.url)));

function guideFor(targets, force = {}) {
  const plan = solvePlan(data, { targets, recipes: defaultRecipeSet(data) });
  const lg = planLogistics(data, plan, { nodes: world, autoSite: true });
  for (const r of lg.routes) if (force[r.from] || force.all) {
    const m = force[r.from] || force.all;
    if (r.options.some((o) => o.mode === m)) r.chosen = m;
  }
  return { plan, lg, guide: buildGuide(data, plan, lg, { name: "HQ", nodes: world }) };
}

const qty = (guide, name) => guide.bill.find((b) => b.name === name)?.qty || 0;

test("pump counts follow head lift", () => {
  assert.deepEqual(pumpsFor(0), { mk: 0, count: 0 });
  assert.deepEqual(pumpsFor(15), { mk: 1, count: 1 });
  assert.deepEqual(pumpsFor(60), { mk: 2, count: 2 });
  assert.deepEqual(pumpsFor(150), { mk: 2, count: 3 });
});

test("site height is the median of nearby nodes", () => {
  const z = siteHeight({ x: 0, y: 0 }, [{ x: 1, y: 0, z: 10 }, { x: 2, y: 0, z: 30 }, { x: 3, y: 0, z: 20 }]);
  assert.equal(z, 20);
});

test("every route gets steps, and every station is named once", () => {
  const { guide, lg } = guideFor({ Desc_ComputerSuper_C: 5, Desc_MotorLightweight_C: 5, Desc_Plastic_C: 60 });
  assert.equal(guide.routes.length, lg.outposts.length);
  for (const r of guide.routes) assert.ok(r.steps.length >= 2, r.id);
  const names = guide.names.map((n) => n.name);
  assert.equal(new Set(names).size, names.length);
  assert.ok(guide.bill.length > 5);
  assert.ok(guideText(data, guide).includes("Bill of materials"));
});

test("trains: two stations, matching platforms, locomotives at both ends", () => {
  const { guide } = guideFor({ Desc_ComputerSuper_C: 5, Desc_MotorLightweight_C: 5, Desc_Plastic_C: 60 }, { all: "train" });
  const trains = guide.routes.filter((r) => r.mode === "train");
  assert.ok(trains.length > 0);
  const platforms = trains.reduce((s, r) => s + r.platforms.length, 0);
  assert.equal(qty(guide, "Train Station"), trains.length * 2);
  assert.equal(qty(guide, "Freight Platform") + qty(guide, "Fluid Freight Platform"), platforms * 2);
  assert.equal(qty(guide, "Freight Car"), platforms);
  assert.ok(qty(guide, "Electric Locomotive") >= trains.length * 2);
  for (const r of trains) {
    assert.ok(r.names.some((n) => n.name.endsWith("Load")));
    assert.ok(r.names.some((n) => n.name.endsWith("Unload")));
  }
});

test("train cars carry the flow with headroom", () => {
  const { guide, lg } = guideFor({ Desc_ComputerSuper_C: 5, Desc_MotorLightweight_C: 5, Desc_Plastic_C: 60 }, { all: "train" });
  for (const r of guide.routes.filter((x) => x.mode === "train")) {
    for (const [res, rate] of Object.entries(r.items)) {
      const cars = r.platforms.filter((p) => p.res === res).length;
      const perTrip = (rate * r.trip) / 60;
      const cap = data.items[res].liquid ? LOGI.fluidCar : LOGI.freightCar * data.items[res].stack;
      assert.ok(cars * cap >= perTrip, `${r.id} ${res}`);
    }
  }
  assert.ok(lg.routes.length > 0);
});

test("drone and truck routes name both ends", () => {
  for (const mode of ["drone", "truck"]) {
    const { guide } = guideFor({ Desc_ComputerSuper_C: 2 }, { all: mode });
    for (const r of guide.routes.filter((x) => x.mode === mode)) {
      assert.ok(r.names.length >= 2, `${mode} ${r.id}`);
    }
  }
});

test("factory manifolds: splitters and mergers match machine counts", () => {
  const { guide, plan } = guideFor({ Desc_ModularFrameHeavy_C: 5 });
  assert.equal(guide.factory.rows.length, plan.steps.length);
  for (const row of guide.factory.rows) {
    for (const i of row.inputs) if (!i.fluid) assert.equal(i.splitters, Math.max(0, row.step.count - i.lines));
    for (const o of row.outputs) if (!o.fluid) assert.equal(o.mergers, Math.max(0, row.step.count - o.lines));
  }
});

test("outpost ids are letters", async () => {
  const { outpostId } = await import("../js/logistics.js");
  assert.deepEqual([0, 1, 25, 26, 27].map(outpostId), ["A", "B", "Z", "AA", "AB"]);
});

test("route details: chain, timetable, buffers, power and build cost", () => {
  for (const mode of ["train", "truck", "drone"]) {
    const { guide } = guideFor({ Desc_ModularFrameHeavy_C: 10 }, { all: mode });
    for (const r of guide.routes) {
      assert.ok(r.chain.length >= 3, `${r.id} chain`);
      assert.equal(r.chain[r.chain.length - 1].label, "Factory");
      assert.ok(r.power.total > 0 && r.power.miners > 0);
      assert.ok(r.timetable.rows.length === Object.keys(r.items).length);
      for (const row of r.timetable.rows) {
        assert.ok(row.bufferMin > 0);
        if (r.mode === mode && !r.onSite) assert.ok(row.fill > 0 && row.fill <= 1.0001, `${r.id} ${mode} fill ${row.fill}`);
      }
    }
  }
  const { guide } = guideFor({ Desc_ModularFrameHeavy_C: 10 });
  const cost = billCost(data, guide.bill);
  assert.ok(Object.keys(cost.items).length > 5);
  assert.ok(Object.keys(cost.items).every((i) => data.items[i]));
});

test("fluid trucks carry oil when trains are off (game 1.2)", () => {
  const plan = solvePlan(data, { targets: { Desc_Plastic_C: 60 }, recipes: defaultRecipeSet(data) });
  const lg = planLogistics(data, plan, { nodes: world, site: { x: 0, y: 0 }, autoSite: false, tech: { truck: true, train: false, drone: true, vehiclesOnly: true } });
  const g = buildGuide(data, plan, lg, { name: "HQ", nodes: world });
  const oil = g.routes.find((r) => r.items.Desc_LiquidOil_C && !r.onSite);
  if (oil) {
    assert.equal(oil.mode, "truck");
    assert.ok(qty(g, "Fluid Truck") > 0 && qty(g, "Fluid Truck Station") >= 2);
  }
});

test("train routes: one train single track, several trains double track with signals", async () => {
  const { guide } = guideFor({ Desc_ModularFrameHeavy_C: 60 }, { all: "train" });
  const trains = guide.routes.filter((r) => r.mode === "train" && !r.onSite);
  assert.ok(trains.length);
  for (const r of trains) {
    if (r.rail.tracks) assert.ok(r.parts.list().some((p) => p.name === "Block Signal"));
    else assert.ok(!r.parts.list().some((p) => p.name === "Block Signal"));
  }
});
