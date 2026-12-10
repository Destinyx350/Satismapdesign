# Map overlay and nodes

## Coordinates

The map uses in-game world coordinates in **metres**:

- x runs from −3,247 m (west) to 4,253 m (east)
- y runs from −3,750 m (north) to 3,750 m (south)

These are the bounds of the full in-game map. Many community tools give coordinates in centimetres (Unreal units). When you import, any value above 10,000 is treated as centimetres and divided by 100.

## Adding nodes

1. Choose **Add node** in the map toolbar.
2. Pick the resource and purity.
3. Click the map. Each click adds one node.

To change or delete a node, choose **Select**, click the node, and use the **Map data** tab.

## Using your real map

Satismapdesign does not ship the game's map art. Load your own screenshot instead:

1. In game, open the map, zoom all the way out, and take a screenshot.
2. Crop it to the map's edges, with north up.
3. In **Map data**, choose the file under *Map background*.

The image is stretched to the world bounds above and stored only in your browser (IndexedDB). Then click on the nodes you see.

## Reading the overlay

| Symbol | Meaning |
|---|---|
| Coloured dot | A resource node. Bigger means purer. |
| Dark outline and label | A node the plan uses, with its rate and miner clock. |
| Faded dot | A node the plan does not need. |
| Dashed circle | An outpost: used nodes within 250 m of each other. |
| Amber square | The factory platform, to scale. Stacked shadows show extra floors. Zoom in to see machine rows. |
| Blue line | Belt |
| Cyan line | Pipe |
| Rust line with white dashes | Train |
| Violet dashed line | Truck route |
| Teal dotted curve | Drone route |
| Pink crosshair | Site suggested by the AI advisor |

Pan by dragging. Zoom with the mouse wheel, the + and − buttons, or the keyboard (arrow keys pan; + and − zoom when the map has focus).
