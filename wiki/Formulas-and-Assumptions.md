# Formulas and assumptions

## Machines

- Items per minute = amount per cycle × 60 ÷ cycle seconds × clock.
- Power (MW) = base power × clock^1.321929 × (1 + Somersloop fraction)².
- Somersloops multiply output by (1 + filled slots ÷ total slots).
- Variable-power recipes use the average of their minimum and maximum power.
- Max clock is 250%.

## Extraction

| Extractor | Normal node at 100% |
|---|---|
| Miner Mk.1 | 60/min |
| Miner Mk.2 | 120/min |
| Miner Mk.3 | 240/min |
| Oil Extractor | 120 m³/min |
| Resource Well Extractor | 60 m³/min |
| Water Extractor | 120 m³/min |

Purity multiplies the rate: impure ×0.5, normal ×1, pure ×2. Output is capped at 1,200/min for solids (Mk.6 belt) and 600 m³/min for fluids (Mk.2 pipe).

## World limits (per minute)

Used as upper bounds in the solver and for the "% of world" column.

| Resource | Limit |
|---|---|
| Iron Ore | 92,100 |
| Limestone | 69,300 |
| Coal | 42,300 |
| Copper Ore | 36,900 |
| Caterium Ore | 15,000 |
| Raw Quartz | 13,500 |
| Crude Oil | 12,600 |
| Bauxite | 12,300 |
| Nitrogen Gas | 12,000 |
| Sulfur | 10,800 |
| SAM | 10,200 |
| Uranium | 2,100 |
| Water | unlimited |

## Belts and pipes

Belts: Mk.1 60, Mk.2 120, Mk.3 270, Mk.4 480, Mk.5 780, Mk.6 1,200 items/min. Pipes: Mk.1 300, Mk.2 600 m³/min.

## Vehicles

These are planning estimates, not exact game values. Real speeds depend on terrain, track and path.

| Method | Average speed | Time at each stop | Capacity |
|---|---|---|---|
| Train | 25 m/s | 30 s | 32 slots per freight car, 2,400 m³ per fluid car (game 1.2), up to 8 cars per train |
| Truck | 14 m/s | 30 s | 48 slots |
| Drone | 70 m/s | 30 s | 9 stacks per trip; one drone per port pair |

Round trip = 2 × distance ÷ speed + 2 × stop time. Slots needed = rate × round trip ÷ 60 ÷ stack size × 1.1 headroom.

## Effort score

A rough build-cost score for comparing transport options on the same route:

| Method | Effort |
|---|---|
| Belt or pipe | 1.2 per metre per line |
| Train | 600 + 0.3 per metre + 150 per car + 250 per extra train |
| Truck | 500 + 60 per truck (×4 when more than 2 trucks) + 0.15 per metre |
| Drone | 150 + 500 per drone |

## Power

Power totals include factory machines plus miners and extractors at their clocks. Generator suggestions use Coal 75 MW, Fuel 250 MW and Nuclear 2,500 MW per generator.

## Logistics buildings

| Building | Number used |
|---|---|
| Freight Car | 32 slots, or 2,400 m³ at a Fluid Freight Platform (1,600 m³ before 1.2) |
| Fluid Truck | 3,200 m³ (new in 1.2), at Fluid Truck Stations |
| Freight Platform | 48 slots |
| Fluid Freight Platform | 2,400 m³ |
| Truck | 48 slots |
| Drone | 9 stacks per trip |
| Storage Container / Industrial Storage Container | 24 / 48 slots |
| Fluid Buffer / Industrial Fluid Buffer | 400 / 2,400 m³ |
| Pipeline Pump Mk.1 / Mk.2 | 20 m / 50 m head lift |
| Belt or pipe segment | 56 m at most |
| Conveyor lift | 48 m at most |
| Factory floors | 16 m apart |
