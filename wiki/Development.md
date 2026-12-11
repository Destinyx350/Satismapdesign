# Development

## Run locally

The site is static: plain HTML, CSS and ES modules, with no build step.

```bash
python3 -m http.server 8000
```

Open http://localhost:8000. Opening `index.html` directly from disk will not work, because browsers block loading the data file that way.

## Tests

```bash
npm test
```

Node 20 or newer, no dependencies. The suites cover:

- the simplex solver (optimal and infeasible cases)
- machine rates, power, belts and extractors
- known plans (60 Iron Plates = 3 constructors + 3 smelters + 90 ore)
- fluids and byproducts
- every producible item in every mode with every recipe set
- node assignment, site finder, transport choice and platform layout
- the real node set: counts, bounds, resource wells, multi-start site search, and a large plan
- the logistics guide: stations, platforms, cars, names and manifold counts
- blueprints: write and read back, connections, wires, recipes, clocks, designer size, belt and pipe slopes and clearances, fluid machines, train stations
- world mining: world totals, method choices, station sizes and capacity, rail network, station blueprints

## Structure

| File | Purpose |
|---|---|
| `js/simplex.js` | Dense two-phase simplex with a Harris ratio test |
| `js/planner.js` | LP model, machine rates, power, belts, extractors |
| `js/logistics.js` | Node assignment, site finder, outposts, transport, platform layout |
| `js/map.js` | Canvas map overlay and platform drawing |
| `js/db.js` | Item and machine pages |
| `js/ai.js` | Claude advisor |
| `js/flow.js` | Production chain diagram |
| `js/buildplan.js` | Logistics build guide |
| `js/blueprint.js` | Blueprint modules, placement plan, file writing and ZIP |
| `js/bpview.js` | Placement plan, module and station preview drawings |
| `js/worldmine.js` | World mining: outposts, hub, rail network, trains and drones |
| `js/rail.js` | Rail design: track pairs, blocks and signals, junction types, waiting bays |
| `js/railview.js` | Draws tracks, junctions, stations, signals and trains |
| `js/terrain.js` | Routes over the ground: A* on the terrain grid, height estimate |
| `js/railkit.js` | Rail kit: corridor pieces laid out once, built as blueprints |
| `js/power.js` | Power plant: generators, fuel chain, water, site and power line |
| `js/bpviewer.js` | Blueprint viewer: .sbp objects into pictures, parts and cost |
| `js/progress.js` | How much of a plan is built in the player's save |
| `js/stages.js` | Game-stage planner: Space Elevator phases and milestones |
| `js/kitview.js` | Rail kit pictures: 3D, top view, cross-section |
| `js/savefile.js` | Reads a save into a summary: mined nodes, factories, railways, stations, unlocks |
| `js/saveworker.js` | Web worker that parses a save off the main thread |
| `js/icons.js` | Item and building pictures, with drawn fallbacks |
| `js/app.js` | UI state, persistence, import and export |
| `js/vendor/anthropic-sdk.mjs` | Official Anthropic SDK bundled for browsers |

State is saved in `localStorage`. Share links encode the plan in the URL hash.

## Deployment

- `.github/workflows/pages.yml` runs the tests on every push to `main` and copies the site files to the `gh-pages` branch, which GitHub Pages serves (Settings → Pages → Source: Deploy from a branch, `gh-pages`).
- `.github/workflows/wiki.yml` copies the `wiki/` folder to the GitHub wiki on every push that changes it.
- `.github/workflows/test.yml` runs the tests on pull requests.

## Contributing

Open an issue or a pull request. Keep the app dependency-free in the browser, and add a test for any planner or logistics change.
