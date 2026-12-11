import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kitPieces, layoutPiece, buildPiece, designerFor, pieceFileName } from "../js/railkit.js";
import { toBlueprint, writeBlueprintFiles } from "../js/blueprint.js";

const T = JSON.parse(readFileSync(new URL("../data/blueprint-templates.json", import.meta.url)));

test("every kit piece lays out, fits a designer, and its ends line up", () => {
  for (const def of kitPieces().filter((p) => p.shape !== "station")) for (const street of [false, true]) {
    const lay = layoutPiece(def, { street });
    assert.ok(lay.prims.length > 5, def.id);
    assert.ok(designerFor(lay), `${def.id} street=${street} fits no designer`);
    const tracks = lay.prims.filter((p) => p.k === "track");
    assert.equal(tracks.length, 2);
    // straights end at x = length; tracks are 8 m apart, level with the deck
    for (const t of tracks) assert.equal(t.spline[0].loc[2], lay.top);
    if (def.shape === "straight") for (const t of tracks) assert.ok(Math.abs(t.spline[1].loc[0] - def.length) < 1e-6);
    if (def.shape === "curve") {
      // the end heading matches the curve angle
      const t = tracks[0].spline[1].tan;
      const heading = Math.abs(Math.atan2(t[1], t[0]) * 180 / Math.PI);
      assert.ok(Math.abs(heading - def.angle) < 0.01, `${def.id} heading ${heading}`);
    }
    assert.ok(pieceFileName(def, { street }).length <= 60);
    // every point of every track lies on a track foundation (no gaps under the rails on curves)
    const slabs = lay.prims.filter((p) => p.k === "slab" && p.mat === "track");
    const on = (x, y, p) => { const a = (-p.yaw * Math.PI) / 180, dx = x - p.x, dy = y - p.y; const u = dx * Math.cos(a) - dy * Math.sin(a), v = dx * Math.sin(a) + dy * Math.cos(a); return Math.abs(u) <= p.len / 2 + 5 && Math.abs(v) <= p.wid / 2 + 1; };
    for (const t of tracks) for (const q of t.pts) assert.ok(slabs.some((s) => on(q[0], q[1], s)), `${def.id}: track off its foundations`);
  }
});

test("kit pieces write and read back as blueprints", async () => {
  const { Parser } = await import("../js/vendor/satisfactory-file-parser.mjs");
  for (const id of ["straight-48", "curve-90-left", "curve-15-right", "entrance-16", "bridge-32"]) {
    const def = kitPieces().find((p) => p.id === id);
    const lay = layoutPiece(def, { street: id === "straight-48" });
    const mod = buildPiece(T, lay);
    const bp = toBlueprint(T, mod, pieceFileName(def, {}), "test");
    const files = writeBlueprintFiles(Parser, bp);
    const back = Parser.ParseBlueprintFiles("x", files.sbp.buffer, files.sbpcfg.buffer);
    assert.equal(back.objects.length, bp.objects.length, id);
    const cls = (o) => o.typePath.split(".").pop();
    const counts = {};
    for (const o of back.objects) if (o.type === "SaveEntity") counts[cls(o)] = (counts[cls(o)] || 0) + 1;
    for (const [c, n] of Object.entries(lay.counts)) assert.equal(counts[c], n, `${id}: ${c}`);
    // every power line links two real connections
    for (const w of back.objects.filter((o) => cls(o) === "Build_PowerLine_C")) {
      for (const end of [w.specialProperties.source, w.specialProperties.target]) assert.ok(back.objects.some((o) => o.instanceName === end.pathName), `${id}: wire end`);
    }
    // centred, and inside the designer
    const xs = back.objects.filter((o) => o.transform).map((o) => o.transform.translation.x);
    assert.ok(Math.max(...xs.map(Math.abs)) <= 2400 + 50, `${id} centred`);
  }
});

test("station pieces: 1 to 8 platforms beside a straight bypass, write and read back", async () => {
  const { Parser } = await import("../js/vendor/satisfactory-file-parser.mjs");
  const cls = (o) => o.typePath.split(".").pop();
  for (const [platforms, cargo] of [[1, "solid"], [3, "fluid"], [8, "solid"]]) {
    const pieces = kitPieces({ platforms, cargo }).filter((p) => p.shape === "station");
    assert.deepEqual(pieces.map((p) => p.id), ["station-load", "station-unload"]);
    for (const def of pieces) for (const street of [false, true]) {
      const lay = layoutPiece(def, { street });
      assert.equal(lay.length, 8000 + (platforms + 1) * 1600);
      // the two main tracks run straight through the whole piece (the bypass)
      const mains = lay.prims.filter((p) => p.k === "track" && !p.integrated);
      assert.equal(mains.length, 2);
      for (const t of mains) { assert.equal(t.spline[0].loc[0], 0); assert.equal(t.spline[1].loc[0], lay.length); assert.equal(t.spline[0].loc[1], t.spline[1].loc[1]); }
      // the station is clear of the bypass: 34 m wide around its track, the outer main at 8 m
      assert.ok(lay.station.trackY - 1700 > 800 + 300);
      // the switches fit the minimum track radius (17 m): offset 24 m over 36 m
      const g = lay.prims.filter((p) => p.k === "guide");
      assert.equal(g.length, 2);
      // signals: path signals before both switches on the main, block signals after
      assert.ok(lay.prims.filter((p) => p.k === "signal" && p.t === "P").length >= 3);
      // the hypertube links the platform side and the corridor: two entrances
      const ent = lay.prims.filter((p) => p.k === "entrance");
      assert.equal(ent.length, 2);
      assert.ok(ent.some((e) => e.y > lay.station.trackY) && ent.some((e) => e.y < 0));
      if (street) assert.ok(ent.find((e) => e.y < 0).z > lay.top + 900, "the corridor entrance stands on the street");
      assert.equal(designerFor(lay), null);
      assert.ok(pieceFileName(def, { street }).length <= 60);
      const mod = buildPiece(T, lay);
      assert.ok(mod.dims && mod.dims.z >= 3);
      const bp = toBlueprint(T, mod, pieceFileName(def, { street }), "test");
      const files = writeBlueprintFiles(Parser, bp);
      const back = Parser.ParseBlueprintFiles("x", files.sbp.buffer, files.sbpcfg.buffer);
      assert.equal(back.objects.length, bp.objects.length);
      const counts = {};
      for (const o of back.objects) if (o.type === "SaveEntity") counts[cls(o)] = (counts[cls(o)] || 0) + 1;
      for (const [c, n] of Object.entries(lay.counts)) assert.equal(counts[c], n, `${def.id}: ${c}`);
      assert.equal(counts.Build_TrainStation_C, 1);
      assert.equal(counts[cargo === "fluid" ? "Build_TrainDockingStationLiquid_C" : "Build_TrainDockingStation_C"], platforms);
      if (cargo === "solid") assert.equal(counts.Build_StorageContainerMk2_C, platforms);
      else assert.equal(counts.Build_IndustrialTank_C, platforms);
      for (const w of back.objects.filter((o) => cls(o) === "Build_PowerLine_C")) {
        for (const end of [w.specialProperties.source, w.specialProperties.target]) assert.ok(back.objects.some((o) => o.instanceName === end.pathName), `${def.id}: wire end`);
      }
    }
  }
});
