# Power plant

Every factory design comes with a power plant. You choose the kind under **Summary → Power plant**: Coal, Fuel (from crude oil), Turbofuel, Nuclear (Uranium Fuel Rods), or no plant.

## What it works out

- **Generators**: enough for the factory's power, the plant's own use (its miners, Water Extractors and refineries) and 10% spare.
- **Fuel**: from the game data's fuel energy, e.g. a Coal-Powered Generator burns 15 coal a minute for 75 MW, a Fuel-Powered Generator 20 m³ of Fuel for 250 MW, a Nuclear Power Plant 0.2 Uranium Fuel Rods for 2,500 MW.
- **Water**: 45 m³/min per coal generator, 240 m³/min per nuclear plant; one Water Extractor per 120 m³/min, and the pipe length from the nearest water.
- **Making the fuel**: Fuel, Turbofuel and fuel rods are made from scratch with the planner's own solver, using the recipes you allowed. The plant's machines are in its building list.
- **Site**: next to its fuel. The planner tries the nodes of the main raw resource nearest the factory and keeps the site with the least hauling, the shortest power line and water close by. The plant's nodes are taken from free nodes only: the factory and your other factories never share them.
- **Power line**: from the plant to the factory, with Power Poles Mk.3 at most 100 m apart.

## On the map

The plant is a yellow square with its generator, the power line a dashed yellow line with a dot for every pole, the water pipe blue, and the plant's nodes ringed in yellow. Click the plant for its card. **Show on the map** in the Summary frames it.

Numbers are the game's; sites and line routes are estimates, so look at the ground before you build.
