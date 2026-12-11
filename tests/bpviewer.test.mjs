import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { viewBlueprint, readBlueprint, className, descOf } from "../js/bpviewer.js";
import { kitPieces, layoutPiece, buildPiece, pieceFileName } from "../js/railkit.js";
import { toBlueprint, writeBlueprintFiles } from "../js/blueprint.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const T = JSON.parse(readFileSync(new URL("../data/blueprint-templates.json", import.meta.url)));

test("class names and game ids", () => {
  assert.equal(className("/Game/FactoryGame/Buildable/Factory/X/Build_ConstructorMk1.Build_ConstructorMk1_C"), "Build_ConstructorMk1_C");
  assert.equal(descOf("Build_ConstructorMk1_C"), "Desc_ConstructorMk1_C");
});

test("the viewer reads our own blueprints back: every part, the size and the cost", async () => {
  const { Parser } = await import("../js/vendor/satisfactory-file-parser.mjs");
  for (const def of kitPieces({ platforms: 2 }).filter((p) => ["straight-16", "curve-90-left", "station-load"].includes(p.id))) {
    const lay = layoutPiece(def, { street: true });
    const mod = buildPiece(T, lay);
    const out = writeBlueprintFiles(Parser, toBlueprint(T, mod, pieceFileName(def, {}), "test"));
    const v = viewBlueprint(readBlueprint(Parser, def.id, out.sbp.buffer, out.sbpcfg.buffer), data);
    // the same buildings as the layout counted
    for (const [cls, n] of Object.entries(lay.counts)) if (cls !== "Build_PowerLine_C") assert.equal(v.counts.find((c) => c.cls === cls)?.n, n, `${def.id}: ${cls}`);
    // the size matches the layout within a metre or two
    const e = lay.extent;
    assert.ok(Math.abs(v.size.x - (e.maxX - e.minX) / 100) < 3, `${def.id}: x ${v.size.x}`);
    assert.ok(Math.abs(v.size.y - (e.maxY - e.minY) / 100) < 3, `${def.id}: y ${v.size.y}`);
    assert.ok(v.costs.length > 0 && v.prims.length > 0);
    assert.ok(v.prims.some((p) => p.k === "track") && v.prims.some((p) => p.k === "slab"));
  }
});

test("a blueprint without its config still opens with a plain one", async () => {
  const { Parser } = await import("../js/vendor/satisfactory-file-parser.mjs");
  const def = kitPieces().find((p) => p.id === "straight-8");
  const out = writeBlueprintFiles(Parser, toBlueprint(T, buildPiece(T, layoutPiece(def, {})), "a", "b"));
  const plain = writeBlueprintFiles(Parser, toBlueprint(T, { objects: [], buildRecipes: [], costs: [], designer: "mk1" }, "viewer", "")).sbpcfg;
  const v = viewBlueprint(readBlueprint(Parser, "a", out.sbp.buffer, null, plain.buffer), data);
  assert.ok(v.entities > 5);
  assert.throws(() => readBlueprint(Parser, "a", out.sbp.buffer, null, null), /sbpcfg/);
});
