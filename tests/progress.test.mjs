import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { factoryProgress, worldProgress } from "../js/progress.js";
import { planWorldMining } from "../js/worldmine.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const nodes = JSON.parse(readFileSync(new URL("../data/world-nodes.json", import.meta.url)));

const plan = { steps: [
  { recipe: "Recipe_IronPlate_C", name: "Iron Plate", machine: "Desc_ConstructorMk1_C", count: 4 },
  { recipe: "Recipe_IngotIron_C", name: "Iron Ingot", machine: "Desc_SmelterMk1_C", count: 2 },
] };
const lg = { site: { x: 0, y: 0 }, platform: { side: 100 }, extraction: [
  { node: { id: "n1" }, resource: "Desc_OreIron_C" }, { node: { id: "n2" }, resource: "Desc_OreIron_C" },
] };
const guide = { names: [{ kind: "Train Station", name: "A Iron Load" }, { kind: "Storage", name: "x" }] };
const save = {
  buildings: [
    { t: "Desc_ConstructorMk1_C", r: "Recipe_IronPlate_C", x: 10, y: 10 },
    { t: "Desc_ConstructorMk1_C", r: "Recipe_IronPlate_C", x: -20, y: 30 },
    { t: "Desc_ConstructorMk1_C", r: "Recipe_IronPlate_C", x: 900, y: 900 },   // far away: another factory
    { t: "Desc_SmelterMk1_C", r: "Recipe_IngotIron_C", x: 0, y: 5 },
    { t: "Desc_SmelterMk1_C", r: "Recipe_IngotIron_C", x: 5, y: 0 },
    { t: "Desc_SmelterMk1_C", r: "Recipe_IngotIron_C", x: 5, y: 5 },           // one more than needed
  ],
  used: [{ id: "n1" }],
  stations: [{ name: "a iron load " }],
};

test("factory progress counts machines on the site, mined nodes and named stations", () => {
  const pr = factoryProgress(data, plan, lg, guide, null, save);
  const row = (label) => pr.rows.find((r) => r.label === label);
  assert.deepEqual([row("Iron Plate").done, row("Iron Plate").need], [2, 4]);
  assert.deepEqual([row("Iron Ingot").done, row("Iron Ingot").need], [2, 2]);   // never more than needed
  assert.deepEqual([row("Iron Ore").done, row("Iron Ore").need], [1, 2]);
  assert.equal(row("A Iron Load").done, 1);                                      // names match ignoring case and spaces
  assert.equal(pr.done, 2 + 2 + 1 + 1);
  assert.equal(pr.need, 4 + 2 + 2 + 1);
  assert.ok(pr.share > 0.6 && pr.share < 0.7);
});

test("power plant generators near its site count", () => {
  const pw = { ok: true, generator: "Desc_GeneratorCoal_C", count: 3, site: { x: 500, y: 0 } };
  const s2 = { ...save, buildings: [...save.buildings, { t: "Desc_GeneratorCoal_C", x: 520, y: 10 }, { t: "Desc_GeneratorCoal_C", x: 3000, y: 0 }] };
  const row = factoryProgress(data, plan, lg, guide, pw, s2).rows.find((r) => r.group === "Power plant");
  assert.deepEqual([row.done, row.need], [1, 3]);
});

test("world progress: nodes and both stations per train outpost", () => {
  const w = planWorldMining(data, nodes, {});
  const o = w.outposts.find((x) => x.mode === "train");
  const s = { buildings: [], used: [{ id: o.extraction[0].node.id }], stations: [{ name: o.names.load }] };
  const pr = worldProgress(data, w, s);
  const rows = pr.rows.filter((r) => r.outpost === o.id);
  assert.equal(rows.find((r) => r.group === "Nodes mined").done, 1);
  assert.deepEqual([rows.find((r) => r.group === "Train stations").done, rows.find((r) => r.group === "Train stations").need], [1, 2]);
  assert.equal(pr.need, w.outposts.reduce((n, x) => n + x.extraction.length + (x.mode === "train" ? 2 : 0), 0));
});
