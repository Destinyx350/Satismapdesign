# Logistics build guide

The **Logistics** tab turns the plan into something you can build: what to place, how many, what to call it, and in what order.

## Views

| View | What it shows |
|---|---|
| Overview | Totals (stations and ports, storage containers, fluid buffers, pumps, belt and pipe length) and one row per outpost. Click a row to open its guide. |
| Routes | One card per outpost: names, numbered build steps, the parts for that route, and the other ways to move it (with **Use** to switch). |
| Factory belts | Every recipe row, floor by floor: input and output belt or pipe tier, how many lines, splitters, mergers, conveyor lifts from other floors, and pumps for fluids on upper floors. |
| Materials | The full bill of materials with pictures. |
| Names | Every name, grouped by building. Click one to copy it. |

**Copy names** copies every name; **Copy guide** and **Download** give the whole guide as text.

## Names

Set the **factory name** at the top of the tab (default `HQ`). Every name updates.

| Building | Pattern | Example |
|---|---|---|
| Outposts | letters, nearest first | A, B, C … |
| Loading station or truck station | `<outpost> <items> Load` | `B Copper Load` |
| Unloading station at the factory | `<factory> <outpost> <items> Unload` | `HQ B Copper Unload` |
| Train | `<outpost> <items> Train` | `B Copper Train` |
| Drone ports | `<outpost> <items> Drone <n>` and `<factory> <outpost> <items> Drone <n>` | `E Quartz Drone 1`, `HQ E Quartz Drone 1` |
| Storage container or fluid buffer at the factory | `<factory> <item> Buffer` | `HQ Copper Buffer` |
| Product storage | `<factory> <item> Output` | `HQ Computer Output` |

Factory-end names all start with the factory name, so they sort together in train timetables and drone port lists.

## What each route type gets

**Belts and pipes**
- One line per item, at the tier needed (split into several lines above Mk.6 belts or Mk.2 pipes).
- Length = straight distance × 1.15 for terrain, with a pole or pipeline support every 56 m.
- Belts: conveyor lifts where the route climbs or drops more than 8 m (one per 48 m of height).
- Pipes: pumps from the real height difference between the outpost nodes and the factory site. Up to 20 m: one Pipeline Pump Mk.1. More: one Mk.2 per 50 m. Place them right after the extractors and before each climb. Downhill or level pipes get a Valve instead.
- Each line ends in an Industrial Storage Container or Fluid Buffer at the factory.

**Trains**
- A Train Station at each end and one platform per freight car, in the same order at both ends. Each platform carries a single item: a Freight Platform for solids, a Fluid Freight Platform for fluids. Loading platforms are set to Load, unloading ones to Unload.
- Freight cars are sized for one round trip plus 10%: a car holds 32 stacks, or 1,600 m³ when it stops at a Fluid Freight Platform.
- One track, with a locomotive at each end facing opposite ways, so no turnaround loops are needed.
- Each unloading platform empties into an Industrial Storage Container (or Industrial Fluid Buffer).
- The timetable is load station, then unload station.

**Trucks**
- A Truck Station at each end (Load and Unload), the truck count from the round-trip time, a foundation road (optional), and fuel in the loading station.

**Drones**
- One Drone Port pair per drone, each pair named, the sending port fed with Batteries, and the receiving port belted into a buffer.

**Outpost side, every route**
- Each extractor with its clock speed and the Power Shards it needs (one per 50% above 100%).
- Mergers where several nodes of one resource join a line.

## Inside the factory

Every recipe row is a **manifold**: the input belt runs past the machines with a splitter in front of each one except the last on each line, and a merger collects the outputs. With two lines, each line feeds half the machines. When an input is made on another floor, the guide adds conveyor lifts (floors are 16 m apart; a lift spans up to 48 m). Fluids on upper floors get pumps.

## Estimates

Lengths and heights are estimates. Routes follow straight lines plus 15%. The factory's ground height is the median height of the five nearest nodes. Water is assumed to come from up to a floor below the factory. Adjust in game as the terrain needs.
