# World mining

**World mining** plans the extraction of the ore, oil and nitrogen nodes you choose, **up to every node on the map**, at full speed and brings it all to one hub, using **only trains, only drones, or both**.

Switch the planner to **World mining** at the top of the left panel, choose the methods and the hub, and press **Plan world mining**.

## Choosing the nodes

Under **Nodes to mine**:

- **All that match** (the default): tick the resources you want (each shows how many of its nodes are chosen), use *All*, *None*, *Ores only* or *Oil and gas only*, and tick the purities (impure, normal, pure).
- **Only nodes I pick**: start from none and click the nodes you want on the map.
- On the map, click a node for its card and press **Mine this node** or **Skip this node**; Shift-click switches it at once (in *Only nodes I pick*, a plain click does). **Box select** takes every node in an area; hold Alt or Shift while dragging to skip them. A world outpost's card has **Skip this outpost**.
- Chosen nodes are drawn bright, skipped ones grey. Once you have planned, every change re-plans straight away.
- **Reset node choices** goes back to every node.

## What it mines

With every node chosen: all 459 miner and oil nodes plus the oil and nitrogen resource-well satellites, at the best miner and clock you have unlocked (Mk.3 at 250% by default, capped at one Mk.6 belt or Mk.2 pipe per node). At full settings the totals equal the game's world limits exactly:

| Resource | Per minute |
|---|---|
| Iron Ore | 92,100 |
| Limestone | 69,300 |
| Coal | 42,300 |
| Copper Ore | 36,900 |
| Caterium Ore | 15,000 |
| Raw Quartz | 13,500 |
| Crude Oil | 12,600 m³ |
| Bauxite | 12,300 |
| Nitrogen Gas | 12,000 m³ |
| Sulfur | 10,800 |
| SAM | 10,200 |
| Uranium | 2,100 |

Water isn't included: extract it where you need it. Nodes you excluded in the **Nodes** tab are skipped.

## The hub

| Choice | Where |
|---|---|
| Best centre | The weighted geometric median of all output: the point with the shortest total haul. |
| Middle of map | The centre of the map's coordinate range. |
| I'll place it | Choose **Place hub** on the map and click. |

The **Hub name** (default `HUB`) starts every hub-side name.

## Choosing trains or drones

Nodes are grouped into outposts (within 350 m of an outpost centre). Then for each outpost:

- **Trains only** or **Drones only**: that method, everywhere.
- **Both**: fluids always go by train (freight cars at Fluid Freight Platforms). Solid loads that need **4 drones or fewer** go by drone; heavier loads go by train.
- **Drones only** with fluids: fluids travel packaged.

## The rail network

Train outposts connect to the hub through a tree of track: as short as possible, but **no line carries more than two track pairs**. Where an area's trains would need more, its outposts get their own **trunk line** into the hub instead of sharing one (a capacity-limited spanning tree, Esau-Williams style). So the area round the hub never turns into a wall of parallel track; with every node mined there are about 9 trunk lines. The World tab lists how many. Route length is the tree length × 1.2 for terrain, or the routed length over the ground.

Each outpost's **station** is turned so it lies clear of every other line and of the stations already placed: 24 directions are tried, those close to the junction's own lines skipped, and the one whose whole length stays farthest from other track wins.

The network is designed the way rail guides build it (code in `js/rail.js`):

- **Routes follow the ground.** Each stretch is routed over a 50 m grid of the world: around the sea, lakes and rivers, preferring gentle slopes, and over water on a bridge only where it saves a long detour (a bridge counts 2.6 times as much as track on land). Heights are estimated from the resource nodes, so check steep stretches in game.
- **Double track, trains keep right.** Each track runs one way only, so trains never meet head on.
- **Blocks and block signals (B).** Every stretch is cut into blocks at least one train length long (and at least 200 m). A block signal stands at each boundary, on both tracks. A train only enters an empty block, so several trains can follow each other safely.
- **Capacity and extra tracks.** For every stretch the planner adds up the trains that pass it (each outpost beyond it: trains × trips an hour). One track carries a train every *(block length + train length) ÷ 25 m/s + 10 s*. Where one pair of tracks would be more than 70% full, it lays **more track pairs** side by side. At each junction, each pair carries straight on to one branch, so traffic splits without crossing.
- **Junctions.** Where a line splits there is a junction with a **path signal (P)** on every track that enters it and a block signal on every track that leaves it. The whole junction is one block. A path signal lets a train in only when its own path through is clear, so trains on other paths keep moving. Three ways make a **T junction**, four a **four-way interchange** (every way in connects to every other way out), and five or more a one-way **roundabout**. Busy lines with several track pairs get a **branch junction** instead.
- **Stations and waiting bays.** Each outpost's station sits on its own track off the line, joined by a crossover. If more than one train serves it, it gets **waiting bays** (one per extra train, up to 4) so a waiting train doesn't block the main line.
- **The hub yard.** Every line runs straight into the hub yard of stations, one per outpost, so trains from different lines never cross.

On the map, tracks are coloured by direction: **orange** runs towards the hub (loaded trains), **blue** away from it (empty trains); extra track pairs are lighter shades. Block boundaries show as dark ticks, and labels on the tracks say where each one goes ("→ HUB", "→ A, B"). Hovering a stretch lights up its whole line, from its outposts to the hub. In **Layers** you can colour each signal block instead. Trains on one track always stay at least a block plus a train length apart, so two trains never share a block.

The World tab shows the totals: track, path and block signals, junction types, extra track pairs and waiting bays. On the map every track is drawn as a coloured band, each signal block in its own colour and junctions in green, with P and B signs and moving trains (loaded trains orange, empty ones grey). Click a junction for a drawing of its layout and the steps to build it, or a stretch of rail for its traffic, blocks and capacity.

## Trains and stations

For each train outpost:

1. **Cars needed**: enough freight cars per item to carry one round trip of output, plus 10%. A car holds 32 stacks, or 2,400 m³ of fluid (game 1.2).
2. **Train make-up**: one composition of up to 8 cars that every train on the route shares, with a locomotive at each end. A freight platform loads from at most two Mk.6 belts (2,400/min), so busy items get extra platforms.
3. **Trains**: as many as the flow needs. They take turns at one station per end.

Each station has one platform per car, in train order, set to **Load** at the outpost and **Unload** at the hub.

On the map each outpost's station is drawn as built: trains arrive on the **blue** track, the next train waits its turn in a **waiting bay** beside it while the platforms are busy (never two trains at the platforms), the platforms show each car's item, the locomotive stops at the Train Station (**S**), and the train turns on a loop and leaves loaded on the **orange** track. A path signal guards the entry and the end of each bay; block signals follow the platforms and the loop. Trains on the map stop, load (their cars fill with the item's colour) and leave on the real timetable, sped up. Click a station for its platforms, timetable, waiting bays, signals, its blueprints, and a link to the [[Rail-Kit]] station pieces.

## Names

| What | Pattern | Example |
|---|---|---|
| Outpost station | `<outpost> <items> Load` | `K Iron+Coal Load` |
| Hub station | `<hub> <outpost> <items> Unload` | `HUB K Iron+Coal Unload` |
| Train | `<outpost> <items> Train` | `K Iron+Coal Train` |
| Drone ports | `<outpost> <items> Drone` / `<hub> <outpost> <items> Drone` | `S Quartz Drone`, `HUB S Quartz Drone` |

## Blueprints

The **World** tab lists every distinct station layout. Identical stations share one blueprint, so about 100 layouts cover all ~140 stations of a full trains-and-drones plan. **Download all station blueprints** gives them in one ZIP, named by direction and platform sequence: `HUB Load 665L` is a loading station with three freight platforms (Mk.6, Mk.6 and Mk.5 belts) and one fluid platform. Each blueprint holds:

- the Train Station and its platforms in a line, each with its own track piece, linked to each other
- each platform set to Load or Unload
- an Industrial Storage Container belted to each freight platform's lower port

What the blueprints leave out:

- **Station names.** The game keeps them outside the building, so name each station yourself from the list.
- **Power and the track ends.** Connect power to the station and the track at both ends.
- **Fluid platform pipes.** Their port positions weren't in the sample data; pipe them to an Industrial Fluid Buffer by hand.
- **Drone ports.** Each port is tied to a separate in-game record, so they're placed by hand.

Stations longer than 48 m don't fit any Blueprint Designer. Players report that such blueprints can still be placed but not opened in a designer; this is unverified.

## Parts to craft

**Everything to build, and the parts to craft** lists the miners, power shards, stations, platforms, containers, buffers, locomotives, cars, railway, signals, drone ports and drones, and adds up the parts their build recipes take (from the 1.2 game data).

## On the map

The plan plays out on the map: outposts appear, track grows out from the hub, drone routes fly in, then the hub appears with its station count. Zoom in to read each outpost's station name, platforms and trains.
