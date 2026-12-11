# Rail kit

The **Rail kit** tab has prebuilt railway corridor pieces as real blueprints, with a picture of each one. Place them end to end to build a tidy line across the map.

## What a piece holds

Every piece is **24 m wide**:

| Lane | Width | What's on it |
|---|---|---|
| Service lane | 8 m | A **hypertube** on supports (tube 3 m above the deck) for you to travel along the line, **street lights** every 16 m, and a **Power Pole Mk.2** wired to the lights |
| Track | 8 m | One track, trains running one way |
| Track | 8 m | One track, trains running the other way |

The deck is concrete foundations 4 m thick (the bridge piece uses 1 m foundations). With **Street on top**, an asphalt street covers all three lanes 9 m above the deck, leaving room for trains underneath. You can switch the hypertube, the lights and the power line off too.

## Shapes

| Piece | Size | Designer |
|---|---|---|
| Straight 8, 16, 32 m | 8 to 32 × 24 m | Mk.1 |
| Straight 48 m | 48 × 24 m | Mk.3 |
| Curve 15° left / right (radius 96 m) | | Mk.1 |
| Curve 30° left / right (radius 64 m) | | Mk.2 |
| Curve 45° left / right (radius 48 m) | | Mk.3 |
| Curve 90° left / right (radius 28 m) | | Mk.3 |
| Hypertube entrance (16 m) | | Mk.1 |
| Bridge deck 32 m (1 m foundations) | | Mk.1 |

Each card has three pictures: **3D**, **Top** (with a scale bar) and **Section** (a cross-section with measurements). The pictures are drawn from the same parts list as the blueprint file, so they always match. The parts list shows foundations, tracks, hypertube supports, street lights, power pole and street tiles.

On curves every lane gets its own number of foundations, so the outer lanes, which are longer, have more tiles and there's never a gap under a track.

## Junctions and stations

Switches and signals can't safely go into a blueprint, so the kit shows **pictures and steps** for building these by hand where your corridors meet:

- **T junction**: every arriving track joins every other leaving track (6 curves).
- **Four-way interchange**: 12 curves.
- **Roundabout** for 5 or more lines: a one-way ring.
- **Station with waiting bay**: a crossover into the station, and a parallel track for the next train to wait on.
- **Signals on a straight**: block signals at least one train length apart, on the right of each track.

The colours match the map: orange tracks run towards the hub with loaded trains, blue tracks away from it. **P** marks a path signal, **B** a block signal.

## Building with it

1. Download a piece (or **Download all**) and copy the `.sbp` and `.sbpcfg` files into your blueprints folder (see [[Blueprints]]).
2. In game, place the pieces end to end. Every piece starts and ends square, so straights and curves line up.
3. Run one power line from each piece's pole to the next, and from your grid to the first.
4. Add signals and junctions by hand, following the pictures.

These blueprints are generated from measurements of real saves, but haven't been tested in game yet. Track and hypertube ends of neighbouring pieces meet exactly; if one doesn't join, add a short piece of track or tube between them, and please tell us in [Q&A](https://github.com/Destinyx350/Satismapdesign/discussions/categories/q-a).
