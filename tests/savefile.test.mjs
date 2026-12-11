import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { clusterFactories, unlocksFromSchematics, summariseSave } from "../js/savefile.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const nodes = JSON.parse(readFileSync(new URL("../data/world-nodes.json", import.meta.url)));
const table = JSON.parse(readFileSync(new URL("../data/schematics.json", import.meta.url)));

test("factories cluster by distance", () => {
  const b = (x, y, t = "Desc_ConstructorMk1_C") => ({ t, x, y, k: "production" });
  const f = clusterFactories([b(0, 0), b(50, 0), b(100, 10), b(2000, 0), b(2050, 0), b(2100, 0), b(5000, 5000)]);
  assert.equal(f.length, 2); // the lone building is not a factory
  assert.equal(f[0].size, 3);
  assert.equal(f[0].counts.Desc_ConstructorMk1_C, 3);
});

test("unlocks from purchased schematics", () => {
  const train = Object.entries(table.schematics).find(([, s]) => s.recipes.includes("Recipe_TrainStation_C"))[0];
  const mk3 = Object.entries(table.schematics).find(([, s]) => s.recipes.includes("Recipe_MinerMk3_C"))[0];
  const alt = Object.entries(table.schematics).find(([, s]) => s.recipes.some((r) => data.recipes[r]?.alt))[0];
  const u = unlocksFromSchematics([train, mk3, alt], table, data);
  assert.equal(u.minerTier, 3);
  assert.equal(u.train, true);
  assert.equal(u.drone, false);
  assert.ok(u.alts.length >= 1 && u.alts.every((r) => data.recipes[r].alt));
  assert.equal(unlocksFromSchematics([], table, data).minerTier, 1);
});

test("a fake parsed save: used nodes, stations, rails, schematics", () => {
  const n = nodes.find((x) => x.kind === "node");
  const well = nodes.find((x) => x.kind === "well");
  const obj = (typePath, inst, t, properties = {}) => ({ typePath, instanceName: inst, transform: { translation: t, rotation: { x: 0, y: 0, z: 0, w: 1 } }, properties });
  const save = {
    header: { sessionName: "Test", saveVersion: 58, playDurationSeconds: 7200 },
    levels: { L: { objects: [
      obj("/x.Build_MinerMk2_C", "P:PersistentLevel.Build_MinerMk2_C_1", { x: n.x * 100, y: n.y * 100, z: 0 }, { mExtractableResource: { value: { pathName: `Persistent_Level:PersistentLevel.${n.id}` } } }),
      obj("/x.Build_FrackingExtractor_C", "P:PersistentLevel.Build_FrackingExtractor_C_1", { x: well.x * 100 + 300, y: well.y * 100, z: 0 }),
      obj("/x.Build_TrainStation_C", "P:PersistentLevel.Build_TrainStation_C_9", { x: 100000, y: 50000, z: 0 }),
      obj("/x.FGTrainStationIdentifier", "P:PersistentLevel.Id_1", null, { mStation: { value: { pathName: "P:PersistentLevel.Build_TrainStation_C_9" } }, mStationName: { value: { value: "Iron Load" } } }),
      obj("/x.Build_RailroadTrack_C", "P:PersistentLevel.Track_1", { x: 0, y: 0, z: 0 }, { mSplineData: { values: [{ properties: { Location: { value: { x: 0, y: 0, z: 0 } } } }, { properties: { Location: { value: { x: 120000, y: 0, z: 0 } } } }] } }),
      obj("/x.BP_SchematicManager_C", "P:PersistentLevel.SM", null, { mPurchasedSchematics: { values: [{ pathName: "/Game/X.Schematic_6-3_C" }] } }),
      ...[0, 1, 2].map((i) => obj("/x.Build_ConstructorMk1_C", `P:PersistentLevel.C${i}`, { x: i * 2000, y: 0, z: 0 }, { mCurrentRecipe: { value: { pathName: "/Game/R.Recipe_IronPlate_C" } } })),
      obj("/x.BP_Locomotive_C", "P:PersistentLevel.Loco", { x: 0, y: 0, z: 0 }),
    ] } },
  };
  const s = summariseSave(save, nodes);
  assert.equal(s.name, "Test");
  assert.equal(s.playHours, 2);
  assert.deepEqual(s.used.map((u) => u.id).sort(), [n.id, well.id].sort());
  assert.equal(s.stations[0].name, "Iron Load");
  assert.deepEqual(s.rails[0], [0, 0, 1200, 0]);
  assert.deepEqual(s.schematics, ["Schematic_6-3_C"]);
  assert.equal(s.factories.length, 1);
  assert.equal(s.factories[0].recipes.Recipe_IronPlate_C, 3);
  assert.equal(s.vehicles.locomotives, 1);
});

// Real saves from the satisfactory-file-parser test set, when they are on this machine.
const SAMPLE = "/home/user/etothepii4/satisfactory-file-parser/src/test/Release-032.sav";
test("a real 1.0 save", { skip: !existsSync(SAMPLE) && "sample saves not present" }, async () => {
  const { Parser } = await import("../js/vendor/satisfactory-file-parser.mjs");
  const save = Parser.ParseSave("x", new Uint8Array(readFileSync(SAMPLE)).buffer, {});
  const s = summariseSave(save, nodes);
  assert.ok(s.used.length > 0 && s.stations.length > 0 && s.rails.length > 0);
  assert.ok(s.used.every((u) => nodes.some((n) => n.id === u.id)));
});
