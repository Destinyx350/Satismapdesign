import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { currentStage, ratesFor, missingUnlocks, suggestMilestones, openTiers } from "../js/stages.js";
import { solvePlan, defaultRecipeSet } from "../js/planner.js";

const data = JSON.parse(readFileSync(new URL("../data/game-data.json", import.meta.url)));
const stages = JSON.parse(readFileSync(new URL("../data/stages.json", import.meta.url)));

test("five phases with the right parts, all makeable with standard recipes", () => {
  assert.equal(stages.phases.length, 5);
  assert.equal(stages.phases[0].parts.Desc_SpaceElevatorPart_1_C, 50);
  for (const p of stages.phases) {
    const res = solvePlan(data, { targets: ratesFor(p.parts, 4), recipes: defaultRecipeSet(data) });
    assert.ok(res.ok, `phase ${p.phase}: ${res.status}`);
  }
});

test("the phase reached follows from the milestones bought", () => {
  assert.equal(currentStage(stages, []).phasesDone, 0);
  const t5 = stages.milestones.find((m) => m.tier === 5);
  const st = currentStage(stages, [t5.id]);
  assert.equal(st.phasesDone, 2);
  assert.equal(st.nextPhase, 3);
  assert.ok(st.open.every((m) => openTiers(stages, 2).has(m.tier)));
  assert.ok(!st.open.some((m) => m.id === t5.id));
  assert.ok(suggestMilestones(st.open, 4).length === 4);
});

test("rates deliver the parts in time", () => {
  const r = ratesFor({ a: 1000, b: 100 }, 4);
  assert.ok(Math.abs(r.a * 240 - 1000) < 1 && Math.abs(r.b * 240 - 100) < 1);
});

test("missing unlocks name the milestone to buy", () => {
  // a player with nothing unlocked needs milestones for Smart Plating's parts
  const miss = missingUnlocks(data, stages, ["Desc_SpaceElevatorPart_2_C"], new Set());
  assert.ok(miss.length > 0);
  assert.ok(miss.some((m) => m.milestone));
  // with every recipe nothing is missing
  const all = new Set(Object.keys(data.recipes));
  assert.equal(missingUnlocks(data, stages, ["Desc_SpaceElevatorPart_2_C"], all).length, 0);
});
