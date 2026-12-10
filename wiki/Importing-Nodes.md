# Importing nodes

All real resource nodes are already on the map. Import is for **custom nodes**, for example from a modded world. Open the **Nodes** tab, press **Import**, paste a list, and press **Import** again. The new nodes are added to your custom nodes.

## CSV

The first line names the columns. `resource`, `x` and `y` are required; `purity` defaults to normal.

```csv
resource,purity,x,y
iron,pure,-1200,850
copper,normal,-900,1020
oil,impure,2300,-400
```

## JSON

An array of objects, or an object with a `nodes` array:

```json
[
  { "resource": "iron", "purity": "pure", "x": -1200, "y": 850 },
  { "resource": "Desc_OreCopper_C", "purity": "normal", "x": -900, "y": 1020 }
]
```

## Resource names

Use a friendly name or the game's class name.

| Friendly names | Class name |
|---|---|
| iron, iron ore | Desc_OreIron_C |
| copper, copper ore | Desc_OreCopper_C |
| limestone, stone | Desc_Stone_C |
| coal | Desc_Coal_C |
| caterium, caterium ore | Desc_OreGold_C |
| quartz, raw quartz | Desc_RawQuartz_C |
| sulfur | Desc_Sulfur_C |
| bauxite | Desc_OreBauxite_C |
| uranium | Desc_OreUranium_C |
| oil, crude oil | Desc_LiquidOil_C |
| nitrogen, nitrogen gas | Desc_NitrogenGas_C |
| sam, sam ore | Desc_SAM_C |

Purity is `impure`, `normal` or `pure`. Coordinates are metres; values above 10,000 are treated as centimetres.

**Export** in the **Nodes** tab writes your custom nodes in the same JSON format.
