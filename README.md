# Satismapdesign

A factory planner for **Satisfactory 1.0** that works out what to build and where to build it.

Tell it what you want to make and how fast. It finds the best recipe mix and machine counts, picks real resource nodes on the in-game map, places your factory platform where hauling is shortest, and draws every outpost and transport route on the map: belts, pipes, trucks, trains or drones. An optional AI advisor (Claude) then reviews the design like a veteran player would.

**Live site:** https://destinyx350.github.io/Satismapdesign/
**Docs:** [Wiki](https://github.com/Destinyx350/Satismapdesign/wiki)

## What it does

| Part | What you get |
|---|---|
| Production planner | Optimal recipes for any targets, solved with linear programming over all 276 machine recipes (standard, alternate and Converter). Machine counts, clock speeds, power, raw resources and byproducts. |
| Real map | The in-game map with all 459 resource nodes plus the oil and nitrogen resource wells, at their real positions. Hover a node for details; exclude nodes you have already used. |
| Map overlay | The factory platform drawn to scale, outposts, and colour-coded transport routes with rates and distances. |
| Site finder | From dozens of starting points, takes the nearest and purest nodes and moves the factory to their weighted geometric median; keeps the site with the least total rate × distance. |
| Flow diagram | The whole production chain from raw resources to your products, with links sized by flow. |
| Transport planner | Picks belt, pipe, truck, train or drone for each outpost and shows vehicle counts, round-trip times and the other options. |
| Logistics build guide | For every route: named train stations, truck stations, drone ports, storage containers and fluid buffers; how many freight platforms (and which item each loads), freight cars, locomotives, belts by tier and length, pipes, pumps from the real height difference, poles, lifts, mergers and power shards; plus numbered build steps. Inside the factory: every row's belts, splitters, mergers, pipes and floor lifts. A full bill of materials, and one-click copy of all names. |
| Platform layout | Machines grouped into manifold rows on square floors of foundations, floor by floor. |
| Blueprints | Real Satisfactory blueprint files (`.sbp` + `.sbpcfg`) for every recipe row: machines with recipe and clock set, splitter, merger and pipe-junction manifolds, belts and pipes at the right tier, power poles and wires, sized for your Blueprint Designer. Train station blueprints (station, platforms set to Load or Unload, track, storage) for every train route. Plus a 1:1 placement plan on foundations. |
| Vehicles only | One switch moves every route beyond the factory yard to trains, trucks or drones (fluids by train, or packaged), with railway length, cars and stations. |
| World mining | Every ore, oil and nitrogen node on the map brought to one hub by trains and/or drones: rail network, trains, cars, drones, every station named, and station blueprints. |
| Design reveal | Pressing Design plays the plan on the map: nodes light up, routes draw out, the factory appears at its real size, stations get named, and a checklist fills in. |
| Item database | All 175 items, with pictures, and every recipe that makes or uses them. |
| Machine database | Every recipe per machine, with inputs and outputs per minute at 100%, at 250%, and maxed out (250% with every Somersloop slot filled), plus belt-saturation counts. |
| AI advisor | Claude reviews the computed plan, suggests a site, a build order and transport changes, and flags problems. Uses your own Anthropic API key. |

## Use it

Open the live site. No account or install is needed. Everything is saved in your browser.

1. Add what you want to make, for example 5 Heavy Modular Frames per minute.
2. Choose recipes, what to optimise for, and what you have unlocked.
3. Press **Design my factory**. The planner picks real nodes and places the factory.
4. Click any node you have already used and exclude it, or place the factory yourself, and design again.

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
js/flow.js            production chain diagram
js/buildplan.js       logistics build guide: names, stations, belts, pipes, pumps, bill of materials
js/blueprint.js       blueprint modules, placement plan, .sbp/.sbpcfg writing, ZIP
js/bpview.js          placement plan, module and station preview drawings
js/worldmine.js       world mining: outposts, hub, rail network, trains, drones
js/icons.js           item and building pictures (loaded from the wiki)
js/app.js             UI wiring and state
js/vendor/            official Anthropic SDK bundled for the browser
data/game-data.json   compact game data built from third_party/
data/world-nodes.json every resource node and well, in metres
data/images.json      wiki image URLs for items, buildings and the map
data/blueprint-templates.json  measured ports and object templates for blueprints
scripts/              data and SDK build scripts
tests/                node:test suites
wiki/                 wiki pages (synced to the GitHub wiki by a workflow)
```

## Updating game data

```bash
python3 scripts/build_data.py
```

This reads `third_party/satisfactorytools-data1.0.json` and writes `data/game-data.json`. To pick up a game update, replace the source file with a newer dump from [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) and rerun the script.

```bash
python3 scripts/build_nodes.py
```

```bash
python3 scripts/build_images.py
```

```bash
node scripts/build_blueprint_templates.mjs path/to/satisfactory-file-parser/src/test
```

`build_blueprint_templates.mjs` measures port positions and copies object templates from real saves into `data/blueprint-templates.json`.

`build_nodes.py` converts the node dump in `third_party/` to `data/world-nodes.json`. `build_images.py` looks up the wiki image URL for every item and building (it needs network access to satisfactory.wiki.gg).

## Credits and licence

- Code: MIT, see [LICENSE](LICENSE).
- Game data: from the [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) data dump, MIT licence, see [third_party/SATISFACTORYTOOLS-LICENSE](third_party/SATISFACTORYTOOLS-LICENSE).
- Resource node positions: from [rockfactory/satisfactory-logistics](https://github.com/rockfactory/satisfactory-logistics) (extracted from the game), MIT licence, see [third_party/ROCKFACTORY-SATISFACTORY-LOGISTICS-LICENSE](third_party/ROCKFACTORY-SATISFACTORY-LOGISTICS-LICENSE).
- Item pictures and the map: game art owned by Coffee Stain Studios. They are **not stored in this repository**. The site shows them straight from the community [Satisfactory Wiki](https://satisfactory.wiki.gg/), which hosts them, and draws a badge or a sketched map when they can't load.
- Anthropic SDK: Apache 2.0, see [js/vendor/ANTHROPIC-SDK-LICENSE](js/vendor/ANTHROPIC-SDK-LICENSE).
- Blueprint reading and writing: [satisfactory-file-parser](https://github.com/etothepii4/satisfactory-file-parser), MIT, see [js/vendor/SATISFACTORY-FILE-PARSER-LICENSE.md](js/vendor/SATISFACTORY-FILE-PARSER-LICENSE.md). Blueprint templates and port positions were measured from that project's sample saves.

Satismapdesign is a fan-made tool and is not affiliated with Coffee Stain Studios. Satisfactory is a trademark of Coffee Stain Studios.
