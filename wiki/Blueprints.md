# Blueprints

The **Blueprints** tab turns the factory into real Satisfactory blueprint files (`.sbp` + `.sbpcfg`) that you load in game, plus a placement plan, so the factory builds 1:1.

## What a module contains

Each recipe row is split into **modules** that fit your Blueprint Designer (Mk.1 32 m, Mk.2 40 m or Mk.3 48 m). A module is:

- **Machines** in a row, each with its **recipe set** and its **clock speed** (machines in a row share one underclock so the output is exact; no Power Shards needed).
- **Input manifolds**, one per ingredient: a line of Conveyor Splitters with a short belt into each machine. The second and later ingredients run on manifolds further out and 3.5 m higher, so their feed belts pass over the first manifold.
- **Fluid manifolds** for fluid ingredients and products: a line of Pipeline Junctions with a short pipe to each machine, on Pipeline Mk.1 (up to 300 m³/min) or Mk.2. Fluid inputs sit above the solid ones and flow down into the machines; fluid outputs sit on the first output level so they never have to climb.
- **An output manifold**: Conveyor Mergers collecting each machine's output.
- **Belts at the right tier**: feed belts sized for one machine, manifolds for the whole row (up to Mk.6).
- **Power**: a Power Pole Mk.2 for every two machines, wired to the machines and chained. The first and last pole each keep a free slot for your grid.
- **Belt stubs** at both ends of every line: inputs enter on the west (left) edge, products leave on the east (right) edge.

Modules have **no foundations**, so they snap onto the floor you lay. Identical modules are generated once: "Iron Rod: 7× the 4-machine blueprint" means one file, placed seven times.

## Placement plan

The plan shows each floor at 1:1 on 8 m foundations: one row per recipe, modules side by side with 2 m between them. Amber modules are blueprints, grey ones are built by hand. Blue marks show where input belts enter and green marks where products leave. Hover a recipe in the list to highlight its modules.

## Using them in game

1. Download one recipe's blueprints, or **Download all**, as a ZIP.
2. Unzip into `%LOCALAPPDATA%\FactoryGame\Saved\SaveGames\blueprints\<your session name>\` (on Linux or Steam Deck, the same path inside the game's Proton prefix).
3. Restart the game or reload the save. The modules appear under **Blueprints** in the build menu (Q).
4. Lay the foundation floor from the plan and place each module as drawn, west edge to the left.
5. Join neighbouring modules with a **2 m belt on every belt line**, and wire the first or last pole of each module to your power grid.
6. Feed each row's west input belts from the storage buffers named in the Logistics tab, and run the east outputs to the next row or to product storage.

## What isn't generated (yet)

- **Converter, Quantum Encoder and Particle Accelerator** rows. There is no reliable sample data for their ports yet.
- **Pumps inside modules.** Fluid manifolds are at most a few metres high; if you feed them from far below, add pumps on your supply pipe.
- **Foundations, lifts between floors, and the belts between rows.** Those depend on your terrain and layout; the Logistics guide lists them.
- **Ammo and Nobelisk recipes.** Their in-game paths are unknown, so the machine is placed without a recipe.

## How the files are made

Blueprints are written in the game's **1.0 format** (save version 46), which later versions also load. Every position comes from measurement, not guesswork:

- Port positions (where a belt meets a machine, splitter or merger) and power-connection points were measured from thousands of connected buildings in real 1.0 saves. Most ports agreed in more than 90% of samples. For example, Constructor input (0, −3, 1) m and output (0, 3, 1) m, relative to the machine.
- Object layouts (components, inventories, belt splines, power wires) are copied from real buildings in those saves, with runtime state removed.
- Recipe and item paths come from the saves' recipe lists.

`scripts/build_blueprint_templates.mjs` rebuilds `data/blueprint-templates.json` from the sample files of [satisfactory-file-parser](https://github.com/etothepii4/satisfactory-file-parser) (MIT), which also reads and writes the files (bundled in `js/vendor/`).

The test suite builds modules for Constructors, Smelters, Assemblers, Foundries, Manufacturers, Refineries (Plastic, Alumina Solution), Blenders (Battery, Cooling System) and Packagers, plus train stations. It writes the files, reads them back, and checks:

- every belt and pipe end sits within 1 cm of its port
- every connection and wire is linked both ways
- every machine has its recipe and clock
- everything fits inside the designer
- feed belts and pipes climb no steeper than 35° and clear lower manifolds by at least 80 cm
- station tracks meet end to end, platforms link to their neighbours, and Load/Unload is set

**The files have not been loaded in the game by this project.** If a blueprint fails to load or looks wrong, please open an issue with the file attached.

## Train stations

Every train route gets two **station blueprints**, one for each end. They're in the Blueprints tab of a factory plan, and in the World tab for world mining. Each holds:

- the Train Station and one platform per freight car, in train order, each with its own linked 16 m track piece
- each platform set to **Load** (outpost) or **Unload** (factory or hub)
- an **Industrial Storage Container** belted to each freight platform's lower port: the input side when loading, the output side when unloading

You add the station name (the game stores it outside the building), power to the station, the track at both ends, and pipes on Fluid Freight Platforms. Drone ports and truck stations are placed by hand because each is tied to a separate in-game record.

Port positions for platforms, containers, pipes and junctions were measured the same way as for machines: from real saves.

## Train stations

Every train route gets two **station blueprints**, one for each end. They're in the Blueprints tab of a factory plan, and in the World tab for world mining. Each holds:

- the Train Station and one platform per freight car, in train order, each with its own linked 16 m track piece
- each platform set to **Load** (outpost) or **Unload** (factory or hub)
- an **Industrial Storage Container** belted to each freight platform's lower port: the input side when loading, the output side when unloading

You add the station name (the game stores it outside the building), power to the station, the track at both ends, and pipes on Fluid Freight Platforms. Drone ports and truck stations are placed by hand because each is tied to a separate in-game record.

Port positions for platforms, containers, pipes and junctions were measured the same way as for machines: from real saves.
