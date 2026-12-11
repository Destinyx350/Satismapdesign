// Progress from the player's save: how much of a plan is already built.
// Compares the plan with js/savefile.js's summary of the save: machines by
// recipe in the factory's area, mined nodes, named train stations and the
// power plant's generators.

const near = (b, c, r) => Math.hypot(b.x - c.x, b.y - c.y) <= r;
const pct = (done, need) => (need > 0 ? Math.min(1, done / need) : 1);

/**
 * A factory plan.
 * @param plan  solver result (steps with recipe, machine, count)
 * @param lg    logistics plan (site, extraction, platform)
 * @param guide build guide (names)
 * @param pw    power plant plan or null
 * @param save  save summary
 * Returns { rows: [{ group, label, icon, done, need }], done, need, share, area }.
 */
export function factoryProgress(data, plan, lg, guide, pw, save) {
  const rows = [];
  const half = (lg.platform?.side || 100) / 2 + 60;
  const site = lg.site;
  const inArea = save.buildings.filter((b) => Math.abs(b.x - site.x) <= half && Math.abs(b.y - site.y) <= half);
  // machines per recipe; a machine built with the plan's recipe anywhere in the area counts
  const byRecipe = new Map();
  for (const b of inArea) if (b.r) byRecipe.set(b.r, (byRecipe.get(b.r) || 0) + 1);
  for (const s of plan.steps) {
    const have = byRecipe.get(s.recipe) || 0;
    byRecipe.set(s.recipe, Math.max(0, have - s.count));   // two rows with one recipe don't count a machine twice
    rows.push({ group: "Machines", label: s.name, icon: s.machine, done: Math.min(have, s.count), need: s.count });
  }
  // nodes mined
  const used = new Set(save.used.map((u) => u.id));
  const nodes = lg.extraction.filter((e) => e.node.id);
  if (nodes.length) {
    const byRes = new Map();
    for (const e of nodes) {
      const r = byRes.get(e.resource) || { done: 0, need: 0 };
      r.need++; if (used.has(e.node.id)) r.done++;
      byRes.set(e.resource, r);
    }
    for (const [res, r] of byRes) rows.push({ group: "Nodes mined", label: data.items[res]?.name || res, icon: res, ...r });
  }
  // named stations
  const stationNames = new Set(save.stations.map((s) => s.name.trim().toLowerCase()));
  for (const n of (guide?.names || []).filter((x) => x.kind === "Train Station")) {
    rows.push({ group: "Train stations", label: n.name, icon: "bld:Train Station", done: stationNames.has(n.name.trim().toLowerCase()) ? 1 : 0, need: 1 });
  }
  // the power plant's generators near its site
  if (pw?.ok) {
    const gens = save.buildings.filter((b) => b.t === pw.generator && near(b, pw.site, 300)).length;
    rows.push({ group: "Power plant", label: data.buildings[pw.generator]?.name || "Generators", icon: pw.generator, done: Math.min(gens, pw.count), need: pw.count });
  }
  return summarise(rows, { area: { site, half, buildings: inArea.length } });
}

/** A world mining plan: nodes mined and stations named, per outpost. */
export function worldProgress(data, world, save) {
  const rows = [];
  const used = new Set(save.used.map((u) => u.id));
  const stationNames = new Set(save.stations.map((s) => s.name.trim().toLowerCase()));
  for (const o of world.outposts) {
    const need = o.extraction.length;
    const done = o.extraction.filter((e) => used.has(e.node.id)).length;
    rows.push({ group: "Nodes mined", label: `Outpost ${o.id} ${o.label}`, icon: Object.keys(o.items)[0], done, need, outpost: o.id });
    if (o.mode === "train") {
      const st = [o.names.load, o.names.unload].filter((n) => stationNames.has(n.trim().toLowerCase())).length;
      rows.push({ group: "Train stations", label: `Outpost ${o.id}: ${o.names.load} and ${o.names.unload}`, icon: "bld:Train Station", done: st, need: 2, outpost: o.id });
    }
  }
  return summarise(rows, {});
}

function summarise(rows, extra) {
  const done = rows.reduce((s, r) => s + r.done, 0), need = rows.reduce((s, r) => s + r.need, 0);
  const groups = [...new Set(rows.map((r) => r.group))].map((g) => {
    const rs = rows.filter((r) => r.group === g);
    const d = rs.reduce((s, r) => s + r.done, 0), n = rs.reduce((s, r) => s + r.need, 0);
    return { group: g, done: d, need: n, share: pct(d, n), rows: rs };
  });
  return { rows, groups, done, need, share: pct(done, need), ...extra };
}
