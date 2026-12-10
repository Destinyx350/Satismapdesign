import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Parser } from "../js/vendor/satisfactory-file-parser.mjs";
import { moduleSpec, splitModules, buildModule, toBlueprint, writeBlueprintFiles, zip, DESIGNERS } from "../js/blueprint.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const T = JSON.parse(readFileSync(new URL("../data/blueprint-templates.json", import.meta.url)));

const qrot = (q, [vx, vy, vz]) => {
  const { x, y, z, w } = q;
  const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
};

function roundTrip(mod, name) {
  const bp = toBlueprint(T, mod, name, "test");
  const files = writeBlueprintFiles(Parser, bp);
  const back = Parser.ParseBlueprintFiles(name, files.sbp.slice().buffer, files.sbpcfg.slice().buffer);
  return { bp, files, back };
}

/** World position of a connection component, from its entity transform and the measured port. */
function portWorld(objs, compName) {
  const comp = objs.find((o) => o.instanceName === compName);
  const ent = objs.find((o) => o.instanceName === comp.parentEntityName);
  const cls = ent.typePath.split(".").pop();
  const t = ent.transform.translation;
  if (cls.startsWith("Build_ConveyorBelt")) {
    const pts = ent.properties.mSplineData.values;
    const p = (compName.endsWith("ConveyorAny0") ? pts[0] : pts[pts.length - 1]).properties.Location.value;
    const r = qrot(ent.transform.rotation, [p.x, p.y, p.z]);
    return [t.x + r[0], t.y + r[1], t.z + r[2]];
  }
  const local = T.classes[cls].ports[compName.split(".").pop()].local;
  const r = qrot(ent.transform.rotation, local);
  return [t.x + r[0], t.y + r[1], t.z + r[2]];
}

const CASES = [
  ["Recipe_IronPlate_C", 4],
  ["Recipe_IngotIron_C", 5],
  ["Recipe_IronPlateReinforced_C", 3],
  ["Recipe_ModularFrameHeavy_C", 2],
  ["Recipe_IngotSteel_C", 3],
];

test("supported recipes report how many machines fit", () => {
  for (const [r] of CASES) {
    const s = moduleSpec(data, T, r, "mk3");
    assert.ok(s.ok, `${r}: ${s.reason}`);
    assert.ok(s.perModule >= 1);
  }
  assert.equal(moduleSpec(data, T, "Recipe_Plastic_C", "mk3").ok, false); // refinery with fluids
});

test("modules split evenly", () => {
  assert.deepEqual(splitModules(10, 4), [4, 3, 3]);
  assert.deepEqual(splitModules(4, 4), [4]);
});

for (const [recipe, n] of CASES) {
  test(`blueprint for ${recipe} x${n}: writes, reads back, connects, fits`, () => {
    const spec = moduleSpec(data, T, recipe, "mk3");
    const m = Math.min(n, spec.perModule);
    const mod = buildModule(data, T, recipe, m, { designer: "mk3", clock: 0.85 });
    assert.ok(mod.fits, `size ${JSON.stringify(mod.size)}`);
    const { back, files } = roundTrip(mod, `t-${recipe}`);
    assert.ok(files.sbp.length > 100 && files.sbpcfg.length > 10);
    assert.equal(back.objects.length, mod.objects.length);
    assert.equal(back.header.designerDimension.x, DESIGNERS.mk3.dim);

    const objs = back.objects;
    const names = new Set(objs.map((o) => o.instanceName));
    let links = 0;
    for (const o of objs) {
      const ref = o.properties?.mConnectedComponent?.value?.pathName;
      if (!ref) continue;
      links++;
      assert.ok(names.has(ref), `dangling ${ref}`);
      const other = objs.find((x) => x.instanceName === ref);
      assert.equal(other.properties.mConnectedComponent.value.pathName, o.instanceName, "connection is two-way");
      const a = portWorld(objs, o.instanceName), b = portWorld(objs, ref);
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1, `ports apart: ${o.instanceName} ${ref}`);
    }
    assert.ok(links > m * 2);

    // Every machine has its recipe and clock.
    const machines = objs.filter((o) => o.type === "SaveEntity" && o.properties.mCurrentRecipe);
    assert.equal(machines.length, m);
    for (const x of machines) {
      assert.equal(x.properties.mCurrentRecipe.value.pathName, T.recipes[recipe]);
      assert.ok(Math.abs(x.properties.mCurrentPotential.value - 0.85) < 1e-6);
    }
    // Every wire references power components that list it back.
    for (const w of objs.filter((o) => o.typePath.endsWith("Build_PowerLine_C"))) {
      for (const end of [w.specialProperties.source, w.specialProperties.target]) {
        const c = objs.find((o) => o.instanceName === end.pathName);
        assert.ok(c, "wire end exists");
        assert.ok(c.properties.mWires.values.some((v) => v.pathName === w.instanceName), "wire listed on its end");
      }
    }
    // Everything inside the designer cube.
    const half = DESIGNERS.mk3.size / 2;
    for (const o of objs.filter((o) => o.transform)) {
      const t = o.transform.translation;
      assert.ok(Math.abs(t.x) <= half + 1 && Math.abs(t.y) <= half + 1 && t.z >= -1 && t.z <= DESIGNERS.mk3.size, `${o.instanceName} at ${JSON.stringify(t)}`);
    }
  });
}

test("zip contains both files", () => {
  const z = zip([{ name: "a.sbp", data: new Uint8Array([1, 2, 3]) }, { name: "a.sbpcfg", data: new Uint8Array([4]) }]);
  assert.equal(new DataView(z.buffer).getUint32(0, true), 0x04034b50);
  assert.equal(new DataView(z.buffer).getUint32(z.length - 22, true), 0x06054b50);
});

test("feed belts climb no steeper than 35 degrees and clear lower manifolds", () => {
  for (const [recipe] of CASES) {
    const spec = moduleSpec(data, T, recipe, "mk3");
    const mod = buildModule(data, T, recipe, Math.min(2, spec.perModule), { designer: "mk3" });
    const manifolds = mod.lines.filter((l) => l.kind === "in");
    for (const o of mod.objects.filter((x) => x.typePath.includes("ConveyorBelt") && x.type === "SaveEntity")) {
      const pts = o.properties.mSplineData.values.map((p) => p.properties.Location.value);
      const d = pts[pts.length - 1];
      const run = Math.hypot(d.x, d.y);
      if (run < 1) continue;
      assert.ok(Math.atan2(Math.abs(d.z), run) * 180 / Math.PI <= 35, `${recipe} belt too steep`);
      // Belts that drop towards a machine must stay above every manifold they cross.
      if (Math.abs(d.y) > 1 && d.z < -1) {
        const y0 = o.transform.translation.y, z0 = o.transform.translation.z;
        for (const m of manifolds) {
          const f = (m.y - y0) / d.y;
          if (f <= 0.02 || f >= 0.98) continue;
          const s = 3 * f * f - 2 * f * f * f;
          const z = z0 + d.z * s;
          assert.ok(z - m.z >= 80, `${recipe}: belt passes ${Math.round(z - m.z)} cm over a manifold`);
        }
      }
    }
  }
});
