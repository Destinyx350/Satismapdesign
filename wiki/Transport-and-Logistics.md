# Transport and logistics

## Choosing nodes

The planner uses every real resource node on the map except the ones you excluded. For each raw resource, nodes are taken nearest-first from the factory, with a small preference for purer nodes (fewer miners to build): a node's score is its distance plus 400 m if impure, 200 m if normal and 100 m if pure. Resource-well satellites use a Resource Well Extractor. Each node is run at the lowest clock that covers what is still needed, up to your max clock. A node never produces more than one belt or pipe can carry: 1,200/min on a Mk.6 belt, 600 m³/min on a Mk.2 pipe. Water comes from Water Extractors (120 m³/min each) placed at the nearest water and piped in.

If your nodes cannot cover a resource, the Summary says how much is missing.

## Choosing the site

When the planner places the factory, it starts from about 36 points spread over the relevant nodes. From each start it repeats two steps until the site stops moving:

1. Assign the nearest nodes to the current site.
2. Move the site to the **weighted geometric median** of the assigned nodes, weighted by how much each node sends. This is the point with the smallest total rate × distance.

It keeps the site with the lowest total haulage. Trying many starts stops it settling next to one cluster when a better one exists elsewhere on the map.

## Outposts

Used nodes are grouped into outposts: working outwards from the factory, each node joins the nearest outpost whose centre is within 250 m, or starts a new one. Each outpost gets one route to the factory carrying all its resources. Outposts within 60 m of the factory belt straight in.

## How a transport method is picked

| Situation | Pick | Why |
|---|---|---|
| Fluids only, 1.5 km or less | Pipe | Simple and cheap. |
| Fluids only, more than 1.5 km, trains unlocked | Train (fluid cars) | Avoids long pipelines and pump headlift. |
| 600 m or less | Belt | Cheapest and most reliable. |
| 2 stacks/min or less, 800 m or more, drones unlocked | Drone | No track or belt to build. |
| 400/min or more, 1.2 km or more, trains unlocked | Train | Scales best for heavy, long hauls. |
| More than 600/min, 1 km or less | Belt bundle | Simpler than vehicles. |
| 600/min or less, 2.5 km or less, trucks unlocked | Truck | Quick to set up for medium routes. |
| Otherwise | Train, then drone, then belt | Whatever is unlocked. |

A "stack" is the item's stack size: 100 for ores, 50 for frames and so on. Methods you have not unlocked are never picked.

The **Logistics** tab (see [[Logistics Build Guide]]) lists every possible method for each route, with what it takes:

- **Belts and pipes:** one line per item, with the tier needed (Mk.1 60, Mk.2 120, Mk.3 270, Mk.4 480, Mk.5 780, Mk.6 1,200/min; pipes Mk.1 300 and Mk.2 600 m³/min), split into several lines above the top tier.
- **Trains:** trains, freight cars and fluid cars, and round-trip time.
- **Trucks:** truck count and round-trip time.
- **Drones:** drones, port pairs and round-trip time.

Vehicle counts include 10% headroom. The *Effort* column is a rough build-cost score for comparing options. Assumptions are on [[Formulas and Assumptions]].

In the **Routes** view, press **Use** on any option to override the pick for that route. Your choice is saved and shown on the map.

## Vehicles only

Tick **Vehicles only: no long belts or pipes** under *What you have unlocked* to move everything by vehicle. Every route beyond the factory yard (250 m) then uses an unlocked vehicle:

| Load | Pick |
|---|---|
| Any fluid, trains unlocked | Train, with freight cars at Fluid Freight Platforms |
| 2 stacks a minute or less | Drone |
| 400 items a minute or more | Train |
| Up to 600 items a minute | Truck |
| Otherwise | Whichever vehicle is unlocked: train, then drone, then truck |

Train and truck routes follow the ground (around water, along gentle slopes), so their length is the routed length, not the straight line plus 20%.

Without trains, fluids ride **Fluid Trucks** (3,200 m³ each, new in 1.2) between Fluid Truck Stations. With neither trains nor trucks, fluids travel **packaged** by drone. The route shows how many Packagers fill (about 30 m³/min each) and empty (about 60 m³/min each) them. The Logistics tab and the Blueprints tab then give the railway length, locomotives, freight cars, trucks, drones and every station, with station blueprints for each train route; see [[Blueprints]].

## Vehicles only

Tick **Vehicles only: no long belts or pipes** under *What you have unlocked* to move everything by vehicle. Every route beyond the factory yard (250 m) then uses an unlocked vehicle:

| Load | Pick |
|---|---|
| Any fluid, trains unlocked | Train, with freight cars at Fluid Freight Platforms |
| 2 stacks a minute or less | Drone |
| 400 items a minute or more | Train |
| Up to 600 items a minute | Truck |
| Otherwise | Whichever vehicle is unlocked: train, then drone, then truck |

Without trains, fluids ride **Fluid Trucks** (3,200 m³ each, new in 1.2) between Fluid Truck Stations. With neither trains nor trucks, fluids travel **packaged** by drone. The route shows how many Packagers fill (about 30 m³/min each) and empty (about 60 m³/min each) them. The Logistics tab and the Blueprints tab then give the railway length, locomotives, freight cars, trucks, drones and every station, with station blueprints for each train route; see [[Blueprints]].
