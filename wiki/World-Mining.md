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

Train outposts connect to the hub through a **minimum spanning tree**: the shortest set of track that reaches every train outpost. Each outpost's trains follow the tree to the hub. Track length is the tree length × 1.2 for terrain, and it is laid as **double track** so trains pass both ways.

## Trains and stations

For each train outpost:

1. **Cars needed**: enough freight cars per item to carry one round trip of output, plus 10%. A car holds 32 stacks, or 2,400 m³ of fluid (game 1.2).
2. **Train make-up**: one composition of up to 8 cars that every train on the route shares, with a locomotive at each end. A freight platform loads from at most two Mk.6 belts (2,400/min), so busy items get extra platforms.
3. **Trains**: as many as the flow needs. They take turns at one station per end.

Each station has one platform per car, in train order, set to **Load** at the outpost and **Unload** at the hub.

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
