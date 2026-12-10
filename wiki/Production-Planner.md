# Production planner

The planner turns your targets into a production chain with **linear programming** (LP).

## The model

- One variable per enabled recipe: how many machines run it at 100%.
- One variable per raw resource: how much is extracted.
- For every item: production − consumption + extraction ≥ target (0 for intermediates).
- Each raw resource is capped at the world limit (see [[Formulas and Assumptions]]).

The solver is a two-phase simplex written for this project (`js/simplex.js`). It uses a Harris ratio test and a small right-hand-side perturbation, which keep it stable on the many recipe loops in Satisfactory (packaging, Converter swaps, recycled rubber and plastic). A test solves every producible item in every mode with every recipe set.

Before solving, recipes whose inputs can never be produced with your settings are removed. If a target cannot be made at all, you are told which item is the problem.

## What "best" means

| Optimise for | Cost the solver minimises |
|---|---|
| Fewest resources | Raw resources, weighted by scarcity (Iron Ore = 1, Uranium about 44). Tiny tie-breakers for machines and power. |
| Balanced | Resources plus power plus a small cost per machine. |
| Least power | Mostly power, with resources as a tie-breaker. |

Scarcity weight = Iron Ore world limit ÷ that resource's world limit. Water has a token weight of 0.02.

## Recipe sets

- **Standard only:** every default recipe.
- **All alternates:** every alternate recipe too. This is the fastest way to see the best possible design.
- **Pick:** default recipes plus the alternates you tick (the ones you have unlocked from hard drives).
- **Allow Converter resource swaps:** adds the Converter recipes that turn one ore into another. They are off by default because they cost SAM and lots of power. Converter recipes that are the only way to make an item (Ficsite Ingot, Time Crystal, Dark Matter and so on) are always available.

## Machine counts and clocks

The LP returns fractional machine counts. The planner rounds up and runs every machine in the group at the same underclock. For example, 3.4 machines becomes 4 machines at 85%. That hits the target exactly and saves power, because power grows faster than clock speed.

## Byproducts

Anything produced beyond what is consumed or requested is listed under *Byproducts to deal with* (for example Heavy Oil Residue from Plastic). Sink it, store it, or add a target that uses it.
