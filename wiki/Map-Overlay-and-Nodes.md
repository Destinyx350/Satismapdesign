# Map overlay and nodes

## The map

The planner shows the in-game map of Satisfactory 1.2 with every resource node at its real position:

- all 459 miner and oil nodes
- the oil and nitrogen resource-well satellites

Water comes from Water Extractors, which work on any lake, so water is not shown as nodes. The map picture and item pictures are loaded from the community Satisfactory Wiki while you use the site. If they can't load, for example offline, the site sketches the island from the node positions and shows coloured badges instead of pictures.

## Coordinates

Coordinates are the in-game ones in **metres**, as shown on the in-game map:

- x runs from −3,246 m (west) to 4,253 m (east)
- y runs from −3,750 m (north) to 3,750 m (south)

## Using the map

Everything on the map can be clicked. **Hover** anything for a one-line summary; **click** it for a card with details, pictures and actions. Esc or a click on empty map closes the card.

| Click | The card shows | Actions |
|---|---|---|
| A node | Resource, purity, position and height, the best output with your miners, how the plan uses it | Exclude or include it, build the factory (or hub) here, open the resource's page |
| An outpost or route | What it carries, distance and height, the vehicles it needs, every transport option with its effort | Switch the route to another option at once, open its build steps and parts, zoom to it |
| A station | Its name, type and platforms, in-game screenshots | Copy the name, open the route |
| The factory | Machines by type, size, floors, power | Blueprints, machines, move the factory |
| A world outpost | Items, nodes by purity, rail length or flight, trains and cars or drones, platforms, miner power, all its names | Skip the whole outpost, download its station blueprints, show it in the list |
| A rail segment | Length, track pairs, which outposts it leads to, trains an hour, blocks and block signals, capacity used | Zoom to it |
| A rail junction | Its type (T junction, four-way interchange, roundabout, branch junction, hub yard), a drawing of its tracks and signals, waiting bays, build steps | Zoom in |
| The hub | Everything arriving, stations, platforms, drone ports | All station blueprints, move the hub |

If you loaded your save (see [[Loading Your Save]]), your factories, railways and named stations are drawn in purple; click a factory for its machines and recipes. Other factories you planned are drawn in their own colour (see [[Several Factories]]).

On a phone, the planner has three screens, **Plan**, **Map** and **Details**, switched by the bar at the bottom. Designing jumps to the map, and cards open as sheets from the bottom.

Tools at the top of the map:

- **Select**: click for details, drag to pan.
- **Place factory** (**Place hub** in world mining) puts it where you click.
- **Box select**: drag over an area to include nodes (in world mining: to mine them); hold Alt or Shift to exclude or skip them.
- **Measure**: click points to measure a path. It shows each leg, the total, about how much railway that needs (+20% for terrain) and the train time. Double-click removes the last point; right-click or Esc clears.
- **Add node** adds a custom node.
- **Search**: type a resource, an outpost letter, a station name, the factory or hub name, or a coordinate such as `1200, -300`. Pick a result and the map flies there and opens its card.
- **Layers**: the map style (the in-game map, the wiki's biome map, or a plain style), node pictures, labels, the 1 km grid, moving flow on routes, only the nodes the plan uses, and which resources to show.

Pan by dragging. Zoom with the mouse wheel, a pinch, a double-click (Shift+double-click zooms out), the + and − buttons, or the keyboard (arrow keys pan; + and − zoom when the map has focus). Zooming in loads a sharper map and draws every node as its resource picture, with one to three dots for impure, normal and pure, and stations as building pictures. A scale bar sits in the bottom right. Moving dashes on each route show which way goods travel; they stop if your system asks for reduced motion.

## When you design a factory

Pressing **Design my factory** plays the design on the map:

1. The nodes the plan uses light up.
2. Outposts appear and each route draws out from its outpost to the factory.
3. The factory platform appears at its real size, from the blueprint placement plan.
4. Station and drone-port markers appear at both ends of every train, truck and drone route, with their names.

A **Factory design** card fills in step by step alongside: recipes and machines, nodes and outposts, routes, floors and blueprint modules, and stations. If your system asks for reduced motion, the map skips straight to the finished design.

Zoom in on the factory to see the foundation grid and the blueprint modules of the ground floor, row by row. Zoom in on a station to read its name.

## Reading the overlay

| Symbol | Meaning |
|---|---|
| Coloured dot | A miner or oil node. Bigger means purer. |
| Coloured square | A resource-well satellite. |
| Item picture in a ring | A node the plan uses. |
| Red cross | A node you excluded. |
| Dashed white circle | An outpost: used nodes grouped within 250 m of a centre. |
| Amber square | The factory platform, to scale. Stacked shadows show extra floors. Zoom in to see the blueprint modules (amber) and hand-built rows (grey). |
| Coloured bar at a route end | A train station (long bar, sized by its platforms) or truck station, in the route's colour, with its name. |
| Coloured dot at a route end | A drone port, with its name. |
| Blue line | Belt |
| Cyan line | Pipe |
| Red line with white dashes | Train |
| Violet dashed line | Truck route |
| Green dotted curve | Drone route |
| Pink crosshair | Site suggested by the AI advisor |

## Custom nodes

For modded worlds or testing, add your own nodes: choose **Add node**, pick the resource and purity, and click the map. You can also import a list; see [[Importing Nodes]]. Custom nodes are used like real ones and can be exported from the **Nodes** tab.
