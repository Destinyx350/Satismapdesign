# Game data

Satismapdesign uses Satisfactory **1.0** data: 175 items and 276 machine recipes (111 alternates; 25 Converter recipes, 17 of which swap one raw resource for another), 11 production machines, 6 extractors and 4 generators.

## Source

The data comes from the open-source [SatisfactoryTools](https://github.com/greeny/SatisfactoryTools) project's `data/data1.0.json`, which is extracted from the game's own `Docs.json`. It is MIT licensed; the licence is in `third_party/SATISFACTORYTOOLS-LICENSE`.

Only facts are used: names, descriptions, numbers and recipes. No game images, icons or map art are included.

## Build

`scripts/build_data.py` converts the source file into the compact `data/game-data.json` the app loads (about 110 KiB):

```bash
python3 scripts/build_data.py
```

It keeps recipes made in production machines, records each recipe's machine, inputs, outputs and cycle time, flags alternates and Converter resource swaps, and adds machine footprints and world extraction limits.

## Updating for a new game version

1. Download the newer data dump from SatisfactoryTools into `third_party/`.
2. Run `python3 scripts/build_data.py path/to/new.json`.
3. Run `npm test`. The test suite solves every item in every mode, so broken data shows up quickly.
4. Update the world limits in `build_data.py` if the game changed them.

## Resource nodes

`data/world-nodes.json` lists every vanilla resource node (459) and the oil and nitrogen resource-well satellites (63), in metres. It is built by `scripts/build_nodes.py` from `third_party/rockfactory-world-resource-nodes.json`, which comes from [rockfactory/satisfactory-logistics](https://github.com/rockfactory/satisfactory-logistics) (MIT, extracted from the game's level data). Water wells and geysers are left out.

## Pictures

`data/images.json` maps each item and building to its picture on the Satisfactory Wiki, plus the wiki's 5000 × 5000 in-game map. It holds **URLs only**: the pictures are game art owned by Coffee Stain Studios and are loaded from the wiki when you use the site. `scripts/build_images.py` rebuilds the list through the wiki's API. Two have no picture on the wiki (Converter and SAM Fluctuator) and use a drawn badge.
