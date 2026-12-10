# Game data

Satismapdesign uses data for **Satisfactory 1.2**, the latest version: 175 items and 276 machine recipes (111 alternates; 25 Converter recipes, 17 of which swap one raw resource for another), 11 production machines, 6 extractors, 4 generators, and 485 buildings with their build costs. Each recipe records what unlocks it.

The production recipes are the same as in 1.0. What changed for planning: a Freight Car now holds **2,400 m³** of fluid (1,600 in 1.0), and the new **Fluid Truck** (3,200 m³) and Fluid Truck Station carry fluids by road. FICSMAS (seasonal event) items and recipes are left out.

## Source

The data comes from the [Satisfactory Wiki](https://satisfactory.wiki.gg/)'s data pages `Template:DocsItems.json`, `Template:DocsRecipes.json` and `Template:DocsBuildings.json`, which the wiki's editors keep up to date from the game's own `Docs.json`. They are licensed CC BY-NC-SA 4.0, so `data/game-data.json` is shared under that licence too (see `third_party/wiki/NOTICE.md`). Extraction rates, world limits and machine footprints are carried over from the [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) 1.0 dump (MIT, `third_party/SATISFACTORYTOOLS-LICENSE`).

Only facts are used: names, descriptions, numbers and recipes. No game images, icons or map art are included.

## Build

`scripts/build_data_wiki.py` turns the wiki data into the compact `data/game-data.json` the app loads:

```bash
python3 scripts/build_data_wiki.py --fetch
```

It keeps recipes made in production machines, records each recipe's machine, inputs, outputs, cycle time and unlock, flags alternates and Converter resource swaps, adds each building's power, Somersloop slots and build cost, and prints what changed since the previous build.

## Updating for a new game version

1. Run `python3 scripts/build_data_wiki.py --fetch` (the wiki updates its data pages after each patch).
2. Read the printed list of added, removed and changed recipes.
3. Run `npm test`. The test suite solves every item in every mode, so broken data shows up quickly.
4. Run `python3 scripts/build_images.py` to pick up pictures of new items.
5. Update the world limits in `build_data.py` if the game changed them.

## Resource nodes

`data/world-nodes.json` lists every vanilla resource node (459) and the oil and nitrogen resource-well satellites (63), in metres. It is built by `scripts/build_nodes.py` from `third_party/rockfactory-world-resource-nodes.json`, which comes from [rockfactory/satisfactory-logistics](https://github.com/rockfactory/satisfactory-logistics) (MIT, extracted from the game's level data). Water wells and geysers are left out.

## Pictures

`data/images.json` maps each item and building to its picture on the Satisfactory Wiki, up to 8 in-game screenshots per item, machine and logistics building (184 in total, shown as galleries), plus the wiki's 5000 × 5000 in-game map and biome map. It holds **URLs only**: the pictures are game art owned by Coffee Stain Studios and are loaded from the wiki when you use the site. `scripts/build_images.py` rebuilds the list through the wiki's API. Two have no picture on the wiki (Converter and SAM Fluctuator) and use a drawn badge.
