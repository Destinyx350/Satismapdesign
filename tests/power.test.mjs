import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planPower, generatorNeeds, POWER_TYPES } from "../js/power.js";
import { defaultRecipeSet, allRecipeSet } from "../js/planner.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const nodes = JSON.parse(readFileSync(new URL("../data/world-nodes.json", import.meta.url)));

test("generator fuel and water match the game", () => {
  const coal = generatorNeeds(data, "coal");
  assert.equal(coal.mw, 75);
  assert.ok(Math.abs(coal.fuelRate - 15) < 1e-9);       // 15 coal a minute
  assert.ok(Math.abs(coal.water - 45) < 1e-9);          // 45 m³ water a minute
  const fuel = generatorNeeds(data, "fuel");
  assert.ok(Math.abs(fuel.fuelRate - 20) < 1e-9 && fuel.water === 0);
  const nuke = generatorNeeds(data, "nuclear");
  assert.ok(Math.abs(nuke.fuelRate - 0.2) < 1e-9 && Math.abs(nuke.water - 240) < 1e-9);
});

test("a plant covers the factory plus its own use, for every type", () => {
  for (const type of Object.keys(POWER_TYPES)) {
    const p = planPower(data, { type, demand: 900, factory: { x: 0, y: 0 }, nodes, recipes: type === "turbofuel" ? allRecipeSet(data) : defaultRecipeSet(data), minerTier: 3, maxClock: 2.5, waterAt: (s) => ({ x: s.x + 200, y: s.y }) });
    assert.ok(p.ok, type);
    assert.ok(p.capacity >= (p.demand + p.ownUse) * 1.05, `${type}: ${p.capacity} MW for ${p.demand} + ${p.ownUse}`);
    assert.deepEqual(p.shortages, {}, type);
    assert.ok(p.extraction.length >= 1);
    // poles never more than 100 m apart
    if (p.line.length) assert.ok(p.line.length / (p.line.poles - 1) <= 100 + 1e-9);
    assert.ok(p.bill.some((b) => b.id === p.generator && b.n === p.count));
    assert.ok(p.steps.length >= 3);
  }
});

test("the plant only uses the nodes it is given", () => {
  const free = nodes.filter((n) => n.resource !== "Desc_Coal_C" || n.purity === "pure");
  const p = planPower(data, { type: "coal", demand: 300, factory: { x: 0, y: 0 }, nodes: free, recipes: defaultRecipeSet(data), minerTier: 3, maxClock: 2.5 });
  assert.ok(p.extraction.every((e) => free.includes(e.node)));
});
