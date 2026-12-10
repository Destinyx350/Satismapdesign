# Transport and logistics

## Choosing nodes

For each raw resource, nodes are taken nearest-first from the factory. Each node is run at the lowest clock that covers what is still needed, up to your max clock. A node never produces more than one belt or pipe can carry: 1,200/min on a Mk.6 belt, 600 m³/min on a Mk.2 pipe. Water comes from Water Extractors (120 m³/min each) placed at the nearest water and piped in.

If your nodes cannot cover a resource, the Summary says how much is missing.

## Choosing the site

When the planner places the factory, it repeats two steps until the site stops moving:

1. Assign the nearest nodes to the current site.
2. Move the site to the **weighted geometric median** of the assigned nodes, weighted by how much each node sends. This is the point with the smallest total rate × distance.

## Outposts

Used nodes within 250 m of each other are grouped into an outpost. Each outpost gets one route to the factory carrying all its resources. Outposts within 60 m of the factory belt straight in.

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

The **Transport** tab lists every possible method for each route, with what it takes:

- **Belts and pipes:** one line per item, with the tier needed (Mk.1 60, Mk.2 120, Mk.3 270, Mk.4 480, Mk.5 780, Mk.6 1,200/min; pipes Mk.1 300 and Mk.2 600 m³/min), split into several lines above the top tier.
- **Trains:** trains, freight cars and fluid cars, and round-trip time.
- **Trucks:** truck count and round-trip time.
- **Drones:** drones, port pairs and round-trip time.

Vehicle counts include 10% headroom. The *Effort* column is a rough build-cost score for comparing options. Assumptions are on [[Formulas and Assumptions]].

Press **Use** on any option to override the pick for that route. Your choice is saved and shown on the map.
