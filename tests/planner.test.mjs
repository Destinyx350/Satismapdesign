import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { solveLP } from "../js/simplex.js";
import {
  solvePlan, defaultRecipeSet, allRecipeSet, machineRates, machinePower, beltFor, extractorRate,
} from "../js/planner.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test("simplex solves a small LP", () => {
  // min x + y  s.t. x + 2y >= 4, 3x + y >= 6
  const r = solveLP([1, 1], [[1, 2], [3, 1]], [4, 6]);
  assert.equal(r.status, "optimal");
  near(r.objective, 2.8);
});

test("simplex reports infeasible", () => {
  // x >= 5 and x <= 2
  const r = solveLP([1], [[1], [-1]], [5, -2]);
  assert.equal(r.status, "infeasible");
});

test("data covers the full 1.2 item and recipe set", () => {
  assert.ok(Object.keys(data.items).length >= 170);
  assert.ok(Object.keys(data.recipes).length >= 270);
  assert.ok(data.items.Desc_FicsiteIngot_C);
  assert.ok(data.recipes.Recipe_IronPlate_C);
});

test("machine rates: iron plate constructor", () => {
  const r = machineRates(data.recipes.Recipe_IronPlate_C);
  near(r.inputs[0].rate, 30);
  near(r.outputs[0].rate, 20);
  const max = machineRates(data.recipes.Recipe_IronPlate_C, 2.5, 1);
  near(max.outputs[0].rate, 100); // 250% clock, full somersloops
  near(machinePower(data, data.recipes.Recipe_IronPlate_C), 4);
});

test("60 iron plates = 3 constructors, 3 smelters, 90 ore", () => {
  const p = solvePlan(data, { targets: { Desc_IronPlate_C: 60 }, recipes: defaultRecipeSet(data) });
  assert.ok(p.ok);
  near(p.raw.Desc_OreIron_C, 90, 1e-4);
  const plate = p.steps.find((s) => s.recipe === "Recipe_IronPlate_C");
  near(plate.exact, 3, 1e-6);
  const ingot = p.steps.find((s) => s.recipe === "Recipe_IngotIron_C");
  near(ingot.exact, 3, 1e-6);
  assert.deepEqual(Object.keys(p.missing), []);
});

test("plastic plan handles fluids and byproducts", () => {
  const p = solvePlan(data, { targets: { Desc_Plastic_C: 20 }, recipes: defaultRecipeSet(data) });
  assert.ok(p.ok);
  near(p.raw.Desc_LiquidOil_C, 30, 1e-4);
  assert.ok(p.byproducts.Desc_HeavyOilResidue_C > 0);
});

test("alternates reduce resource use for a complex item", () => {
  const targets = { Desc_ModularFrameHeavy_C: 10 };
  const std = solvePlan(data, { targets, recipes: defaultRecipeSet(data) });
  const alt = solvePlan(data, { targets, recipes: allRecipeSet(data) });
  assert.ok(std.ok && alt.ok);
  assert.ok(alt.objective <= std.objective + 1e-6);
  assert.deepEqual(Object.keys(std.missing), []);
});

test("late-game items solve without missing inputs", () => {
  for (const item of ["Desc_SpaceElevatorPart_9_C", "Desc_SpaceElevatorPart_12_C", "Desc_FicsiteIngot_C", "Desc_SingularityCell_C"]) {
    if (!data.items[item]) continue;
    const p = solvePlan(data, { targets: { [item]: 1 }, recipes: allRecipeSet(data, { converter: true }) });
    assert.ok(p.ok, item);
    assert.deepEqual(Object.keys(p.missing), [], `${item} missing ${Object.keys(p.missing)}`);
  }
});

test("belt tiers and extractor rates", () => {
  assert.equal(beltFor(100).tier, "Mk.2");
  assert.equal(beltFor(1200).tier, "Mk.6");
  assert.equal(beltFor(2000).lines, 2);
  near(extractorRate(data, "Desc_MinerMk3_C", 2, 2.5), 1200);
  near(extractorRate(data, "Desc_MinerMk1_C", 0.5, 1), 30);
});

test("every producible item solves in every mode and recipe set", () => {
  const producible = Object.keys(data.items).filter((i) => Object.values(data.recipes).some((r) => r.out.some(([o]) => o === i)));
  const sets = [defaultRecipeSet(data), allRecipeSet(data), allRecipeSet(data, { converter: true })];
  for (const set of sets) for (const mode of ["resources", "power", "balanced"]) for (const item of producible) {
    const p = solvePlan(data, { targets: { [item]: 10 }, recipes: set, mode });
    assert.ok(p.ok || p.status === "unreachable", `${item} ${mode}: ${p.status}`);
    if (p.ok) {
      const made = (p.flows[item]?.produced || 0) - (p.flows[item]?.consumed || 0) + (p.raw[item] || 0);
      assert.ok(made >= 10 - 1e-3, `${item} only ${made}`);
    }
  }
});
