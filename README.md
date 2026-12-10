# Satismapdesign

A factory planner for **Satisfactory 1.0** that works out what to build and where to build it.

Tell it what you want to make and how fast. It finds the best recipe mix and machine counts, places your factory platform on the map where hauling is shortest, and draws an overlay of every outpost and transport route: belts, pipes, trucks, trains or drones. An optional AI advisor (Claude) then reviews the design like a veteran player would.

**Live site:** https://destinyx350.github.io/Satismapdesign/
**Docs:** [Wiki](https://github.com/Destinyx350/Satismapdesign/wiki)

## What it does

| Part | What you get |
|---|---|
| Production planner | Optimal recipes for any targets, solved with linear programming over all 276 machine recipes (standard, alternate and Converter). Machine counts, clock speeds, power, raw resources and byproducts. |
| Map overlay | Your resource nodes, the factory platform drawn to scale, outposts, and colour-coded transport routes with rates and distances. |
| Site finder | Takes the nearest nodes first, then moves the factory to the weighted geometric median of the nodes it uses, so total rate × distance is as small as possible. |
| Transport planner | Picks belt, pipe, truck, train or drone for each outpost and shows vehicle counts, round-trip times and the other options. |
| Platform layout | Machines grouped into manifold rows on square floors of foundations, floor by floor. |
| Item database | All 175 items with every recipe that makes or uses them. |
| Machine database | Every recipe per machine, with inputs and outputs per minute at 100%, at 250%, and maxed out (250% with every Somersloop slot filled), plus belt-saturation counts. |
| AI advisor | Claude reviews the computed plan, suggests a site, a build order and transport changes, and flags problems. Uses your own Anthropic API key. |

## Use it

Open the live site. No account or install is needed. Everything is saved in your browser.

1. Add what you want to make, for example 5 Heavy Modular Frames per minute.
2. Add your resource nodes. Click the map with **Add node**, or import a list. Load a screenshot of your in-game map as the background (**Map data** tab) so you can click on the real nodes, or press **Load demo nodes** to try it out.
3. Choose recipes, what to optimise for, and what you have unlocked.
4. Press **Design my factory**.

See the [Getting started](https://github.com/Destinyx350/Satismapdesign/wiki/Getting-Started) page in the wiki for details.

## Run it locally

It is a static site with no build step.

```bash
git clone https://github.com/Destinyx350/Satismapdesign.git
```

```bash
cd Satismapdesign && python3 -m http.server 8000
```

Then open http://localhost:8000.

## Tests

The solver, planner and logistics code has a test suite that runs on Node 20 or newer with no dependencies. It includes a check that every producible item solves in every mode with every recipe set.

```bash
npm test
```

## Project layout

```
index.html            the app
css/style.css         styles
js/simplex.js         two-phase simplex LP solver
js/planner.js         production planning, machine rates, power, belts
js/logistics.js       node assignment, site finder, outposts, transport, platform layout
js/map.js             canvas map overlay and platform drawing
js/db.js              item and machine reference pages
js/ai.js              Claude advisor
js/app.js             UI wiring and state
js/vendor/            official Anthropic SDK bundled for the browser
data/game-data.json   compact game data built from third_party/
scripts/              data and SDK build scripts
tests/                node:test suites
wiki/                 wiki pages (synced to the GitHub wiki by a workflow)
```

## Updating game data

```bash
python3 scripts/build_data.py
```

This reads `third_party/satisfactorytools-data1.0.json` and writes `data/game-data.json`. To pick up a game update, replace the source file with a newer dump from [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) and rerun the script.

## Credits and licence

- Code: MIT, see [LICENSE](LICENSE).
- Game data: from the [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) data dump, MIT licence, see [third_party/SATISFACTORYTOOLS-LICENSE](third_party/SATISFACTORYTOOLS-LICENSE). No game images or art are used.
- Anthropic SDK: Apache 2.0, see [js/vendor/ANTHROPIC-SDK-LICENSE](js/vendor/ANTHROPIC-SDK-LICENSE).

Satismapdesign is a fan-made tool and is not affiliated with Coffee Stain Studios. Satisfactory is a trademark of Coffee Stain Studios.
