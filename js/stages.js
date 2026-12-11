// Game-stage planner: where a player is in the game (Space Elevator phase,
// milestones bought) and what to build next. Data: data/stages.json.

/** Phase deliveries open these tiers; tiers 0 to 2 are open from the start. */
export function openTiers(stages, phasesDone) {
  const tiers = new Set([0, 1, 2]);
  for (const p of stages.phases) if (p.phase <= phasesDone) for (const t of p.unlocksTiers) tiers.add(t);
  return tiers;
}

/**
 * Where the player is, from the schematics bought in their save (ids such as
 * "Schematic_3-1_C"), or nothing known.
 * Returns { phasesDone, nextPhase, bought: Set, open: [milestones still to buy in open tiers] }.
 */
export function currentStage(stages, purchased = null, phaseOverride = null) {
  const bought = new Set(purchased || []);
  let phasesDone = 0;
  if (purchased) {
    // a bought milestone of tier T means the phase that opened T was delivered
    for (const m of stages.milestones) {
      if (!bought.has(m.id)) continue;
      for (const p of stages.phases) if (p.unlocksTiers.includes(m.tier)) phasesDone = Math.max(phasesDone, p.phase);
    }
  }
  if (phaseOverride != null) phasesDone = phaseOverride;
  const tiers = openTiers(stages, phasesDone);
  const open = stages.milestones.filter((m) => tiers.has(m.tier) && !bought.has(m.id));
  return { phasesDone, nextPhase: Math.min(stages.phases.length, phasesDone + 1), bought, open, known: !!purchased };
}

/** Per-minute targets to deliver a set of parts in `hours`. */
export function ratesFor(parts, hours) {
  const min = Math.max(1, hours * 60);
  return Object.fromEntries(Object.entries(parts).map(([id, n]) => [id, Math.round((n / min) * 100) / 100]));
}

/**
 * What stops a set of items being made with the recipes a player has: for each
 * item in the standard recipe tree with no unlocked recipe, the milestone that
 * would unlock one.
 * @param unlocked Set of recipe ids the player has
 * Returns [{ item, milestone (or null), via: recipe id }].
 */
export function missingUnlocks(data, stages, items, unlocked) {
  const madeBy = new Map();
  for (const [id, r] of Object.entries(data.recipes)) {
    if (r.alt || r.converter) continue;
    for (const [o] of r.out) (madeBy.get(o) || madeBy.set(o, []).get(o)).push(id);
  }
  const unlockOf = new Map();
  for (const m of stages.milestones) for (const r of m.recipes) if (!unlockOf.has(r)) unlockOf.set(r, m);
  const out = [], seen = new Set();
  const visit = (item) => {
    if (seen.has(item) || data.resources[item]) return;
    seen.add(item);
    const all = (madeBy.get(item) || []);
    if (!all.length) return;
    const have = all.find((r) => unlocked.has(r));
    const use = have || all.find((r) => unlockOf.has(r)) || all[0];
    if (!have) out.push({ item, via: use, milestone: unlockOf.get(use) || null });
    for (const [i] of data.recipes[use].in) visit(i);
  };
  for (const i of items) visit(i);
  return out;
}

/** Milestones worth buying first: the ones that open the most new recipes and key buildings. */
export function suggestMilestones(open, limit = 6) {
  const key = /Train|Truck|Drone|Miner|Pipeline|Blueprint|Hypertube|Jetpack|Refinery|Manufacturer|Blender|Converter|Nuclear|Particle/i;
  const score = (m) => m.recipes.length + m.buildings.filter((b) => key.test(b)).length * 3 - m.tier * 0.5;
  return [...open].sort((a, b) => a.tier - b.tier || score(b) - score(a)).slice(0, limit);
}
