# Satismapdesign

A factory planner for **Satisfactory 1.2** (the latest version) that works out what to build and where to build it.

Tell it what you want to make and how fast. It finds the best recipe mix and machine counts, picks real resource nodes on the in-game map, places your factory platform where hauling is shortest, and draws every outpost and transport route on the map: belts, pipes, trucks, trains or drones. An optional AI advisor (Claude) then reviews the design like a veteran player would.

**Live site:** https://destinyx350.github.io/Satismapdesign/
**Docs:** [Wiki](https://github.com/Destinyx350/Satismapdesign/wiki)

## What it does

| Part | What you get |
|---|---|
| Your save | Load a `.sav` (game 1.0 to 1.2) in the browser: the planner skips the nodes you already mine, can take over your unlocks (miner, trains, trucks, drones, alternate recipes), and shows your factories, railways and named stations on the map. Nothing is uploaded. |
| Several factories | Plan many factories in one world; no two use the same node. A factory can also take its ores and oil straight from a world-mining hub. |
| Production planner | Optimal recipes for any targets, solved with linear programming over all 276 machine recipes (standard, alternate and Converter). Machine counts, clock speeds, power, raw resources and byproducts. |
| Interactive map | The in-game map (or the biome map, or a plain style) with all 459 resource nodes plus the oil and nitrogen resource wells, at their real positions, with resource pictures and purity dots. Click anything (node, outpost, route, station, factory, rail, hub) for a card with details, pictures and actions: switch a route's transport, exclude a node, copy a station name, download that outpost's station blueprints. Search the map, measure distances and rail length, box-select nodes, smooth zoom, moving flow on every route. |
| Map overlay | The factory platform drawn to scale, outposts, and colour-coded transport routes with rates and distances. |
| Site finder | From dozens of starting points, takes the nearest and purest nodes and moves the factory to their weighted geometric median; keeps the site with the least total rate × distance. |
| Flow diagram | The whole production chain from raw resources to your products, with links sized by flow. |
| Transport planner | Picks belt, pipe, truck, train or drone for each outpost and shows vehicle counts, round-trip times and the other options. Fluid Trucks (new in 1.2) carry fluids by road. |
| Logistics build guide | For every route: named train stations, truck stations, drone ports, storage containers and fluid buffers; how many freight platforms (and which item each loads), freight cars, locomotives, belts by tier and length, pipes, pumps from the real height difference, poles, lifts, mergers and power shards; plus numbered build steps. Each route also shows its chain of buildings as pictures (node to factory), a timetable (round trip, deliveries an hour, what each trip carries and how full it is), how long the factory's buffer lasts, and the power it draws. Inside the factory: every row's belts, splitters, mergers, pipes and floor lifts. A full bill of materials with the parts to craft for it, and one-click copy of all names. |
| Platform layout | Machines grouped into manifold rows on square floors of foundations, floor by floor. |
| Blueprints | Real Satisfactory blueprint files (`.sbp` + `.sbpcfg`) for every recipe row: machines with recipe and clock set, splitter, merger and pipe-junction manifolds, belts and pipes at the right tier, power poles and wires, sized for your Blueprint Designer. Train station blueprints (station, platforms set to Load or Unload, track, storage) for every train route. Plus a 1:1 placement plan on foundations. |
| Vehicles only | One switch moves every route beyond the factory yard to trains, trucks or drones (fluids by train or Fluid Truck, or packaged for drones), with railway length, cars and stations. |
| Power plant | Every factory gets a power plant of your choice (coal, fuel, turbofuel or nuclear): generators for the factory plus the plant's own use and 10% spare, fuel and water, the fuel's production chain, a site beside free nodes and water, and a power line with its poles to the factory, drawn on the map. |
| Blueprint viewer | Open any `.sbp` blueprint (ours or anyone's) to see it in 3D and from the top, with its size, designer, every building, its cost and power. |
| Progress from your save | Load your save and see how much of a factory or world plan is already built: machines per recipe on the site, nodes mined, stations named, generators. |
| Next game stage | The Space Elevator phase you're on (read from your save's milestones), its parts at the rate that delivers them in the hours you choose, a factory for them in one click, and the milestones to buy next. |
| Rail kit | Prebuilt corridor blueprints: double track on foundations with a hypertube, street lights, a power line and an optional street on top, as straights, curves (15° to 90°, left and right), a hypertube entrance and a bridge deck, each with a 3D picture, a top view and a cross-section. Station pieces with 1 to 8 platforms (items or fluids, loading or unloading): a bypass on the main tracks, containers or fluid buffers behind the platforms, and a hypertube from the platform to the service lane. Plus picture guides for T junctions, interchanges, roundabouts, stations and signals. |
| Routes over the ground | Railways and truck roads follow the terrain: around the sea, lakes and rivers, along gentle slopes, with bridges only where they save a long detour. |
| Phones | A phone layout with Plan, Map and Details screens, bottom-sheet cards and large touch targets. |
| Rail design | Railways drawn the way rail guides draw them: double track with trains keeping right, each signal block in its own colour, T junctions, four-way interchanges and roundabouts, path (P) and block (B) signals, extra track pairs where traffic needs them, and moving trains. Stations drawn as built: arriving and leaving tracks in their direction colours, waiting bays, platforms showing each car's item, and trains that stop, load and wait their turn (never two at the platforms). Click a junction for its layout and build steps, or a station for its platforms, timetable and blueprints. |
| World mining | The ore, oil and nitrogen nodes you choose (by resource and purity, by clicking or by box select, or simply all of them) brought to one hub by trains and/or drones: rail network, trains, cars, drones, every station named, station blueprints, and the parts to craft for it all. |
| Design reveal | Pressing Design plays the plan on the map: nodes light up, routes draw out, the factory appears at its real size, stations get named, and a checklist fills in. |
| Item database | All 175 items, with pictures and screenshots from the wiki, every recipe that makes or uses them, and what unlocks each recipe. |
| Machine database | Every recipe per machine, with inputs and outputs per minute at 100%, at 250%, and maxed out (250% with every Somersloop slot filled), plus belt-saturation counts, unlocks, and in-game screenshots. |
| AI advisor | Claude reviews the computed plan, suggests a site, a build order and transport changes, and flags problems. Uses your own Anthropic API key. |

## Use it

Open the live site. No account or install is needed. Everything is saved in your browser.

1. Add what you want to make, for example 5 Heavy Modular Frames per minute.
2. Choose recipes, what to optimise for, and what you have unlocked.
3. Press **Design my factory**. The planner picks real nodes and places the factory.
4. Click any node you have already used and exclude it, or place the factory yourself, and design again.

See the [Getting started](https://github.com/Destinyx350/Satismapdesign/wiki/Getting-Started) page in the wiki for details.

## Community

Questions, ideas and shared designs live in [GitHub Discussions](https://github.com/Destinyx350/Satismapdesign/discussions):

- **[Show and tell](https://github.com/Destinyx350/Satismapdesign/discussions/categories/show-and-tell)**: post your factories and world-mining plans. The **Share on GitHub** button in the planner's Summary and World tabs fills the post in for you, with a link that opens your exact plan.
- **[Q&A](https://github.com/Destinyx350/Satismapdesign/discussions/categories/q-a)**: ask how something works, or report a blueprint that doesn't load in game.
- **[Ideas](https://github.com/Destinyx350/Satismapdesign/discussions/categories/ideas)**: suggest what Satismapdesign should do next.

Each category has a short form, so posts come with the details needed to help.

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
js/rail.js            rail design: track pairs, signals, junctions, waiting bays
js/railview.js        drawing tracks, junctions, signals and trains
js/terrain.js         routes over the ground (A* on the terrain grid)
js/railkit.js         rail kit pieces (layout and blueprints)
js/kitview.js         rail kit pictures (3D, top view, cross-section)
js/power.js           power plant planner
js/bpviewer.js        blueprint viewer (reads .sbp into pictures and parts)
js/progress.js        progress of a plan in the player's save
js/stages.js          game-stage planner (Space Elevator phases, milestones)
js/savefile.js        reading a save: mined nodes, factories, railways, unlocks
js/saveworker.js      web worker that parses saves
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
python3 scripts/build_data_wiki.py --fetch
```

This downloads the Satisfactory Wiki's data pages (items, recipes and buildings, kept up to date from the game's `Docs.json`) into `third_party/wiki/` and writes `data/game-data.json` for the current game version (1.2). It prints what changed since the last build. Without `--fetch` it uses the copies already in `third_party/wiki/`. FICSMAS (seasonal event) items are left out. The older `scripts/build_data.py` builds the 1.0 data from SatisfactoryTools.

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

`build_schematics.py` writes `data/schematics.json` (what each milestone and research unlocks, from the SatisfactoryTools data). `build_terrain.py` writes `data/terrain.json`, a 50 m land / water / off-map grid classified from the in-game map picture (the picture itself is not stored).

`build_nodes.py` converts the node dump in `third_party/` to `data/world-nodes.json`. `build_images.py` looks up the wiki image URL for every item and building (it needs network access to satisfactory.wiki.gg).

## Credits and licence

- Code: MIT, see [LICENSE](LICENSE).
- Game data (1.2): from the [Satisfactory Wiki](https://satisfactory.wiki.gg/) data pages, by the wiki's contributors, under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). `data/game-data.json` is derived from them and shared under the same licence; see [third_party/wiki/NOTICE.md](third_party/wiki/NOTICE.md). Extraction rates and machine footprints carried over from the [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) 1.0 dump, MIT, see [third_party/SATISFACTORYTOOLS-LICENSE](third_party/SATISFACTORYTOOLS-LICENSE).
- Resource node positions: from [rockfactory/satisfactory-logistics](https://github.com/rockfactory/satisfactory-logistics) (extracted from the game), MIT licence, see [third_party/ROCKFACTORY-SATISFACTORY-LOGISTICS-LICENSE](third_party/ROCKFACTORY-SATISFACTORY-LOGISTICS-LICENSE).
- Item pictures, screenshots and the maps: game art owned by Coffee Stain Studios. They are **not stored in this repository**. The site shows them straight from the community [Satisfactory Wiki](https://satisfactory.wiki.gg/), which hosts them, and draws a badge or a sketched map when they can't load.
- Anthropic SDK: Apache 2.0, see [js/vendor/ANTHROPIC-SDK-LICENSE](js/vendor/ANTHROPIC-SDK-LICENSE).
- Blueprint reading and writing: [satisfactory-file-parser](https://github.com/etothepii4/satisfactory-file-parser), MIT, see [js/vendor/SATISFACTORY-FILE-PARSER-LICENSE.md](js/vendor/SATISFACTORY-FILE-PARSER-LICENSE.md). Blueprint templates and port positions were measured from that project's sample saves.

Satismapdesign is a fan-made tool and is not affiliated with Coffee Stain Studios. Satisfactory is a trademark of Coffee Stain Studios.
