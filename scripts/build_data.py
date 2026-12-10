#!/usr/bin/env python3
"""Build data/game-data.json from the SatisfactoryTools 1.0 data dump.

Source: https://github.com/greeny/SatisfactoryTools (data/data1.0.json, MIT licensed).
Only factual game data (names, numbers, recipes) is used. No images.

Usage:  python3 scripts/build_data.py [path/to/data1.0.json]
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "third_party", "satisfactorytools-data1.0.json")
OUT = os.path.join(ROOT, "data", "game-data.json")

# Approximate building footprints in metres (width x length), used for platform layout.
FOOTPRINTS = {
    "Desc_SmelterMk1_C": [6, 9],
    "Desc_FoundryMk1_C": [10, 9],
    "Desc_ConstructorMk1_C": [8, 10],
    "Desc_AssemblerMk1_C": [10, 15],
    "Desc_ManufacturerMk1_C": [18, 20],
    "Desc_OilRefinery_C": [10, 20],
    "Desc_Packager_C": [8, 8],
    "Desc_Blender_C": [18, 16],
    "Desc_HadronCollider_C": [24, 38],
    "Desc_Converter_C": [16, 16],
    "Desc_QuantumEncoder_C": [22, 48],
    "Desc_WaterPump_C": [20, 20],
}

# 1.0 world extraction limits (items or m3 per minute, all nodes at 250% with Mk.3 miners).
WORLD_LIMITS = {
    "Desc_OreIron_C": 92100,
    "Desc_OreCopper_C": 36900,
    "Desc_Stone_C": 69300,
    "Desc_Coal_C": 42300,
    "Desc_OreGold_C": 15000,
    "Desc_RawQuartz_C": 13500,
    "Desc_Sulfur_C": 10800,
    "Desc_OreBauxite_C": 12300,
    "Desc_OreUranium_C": 2100,
    "Desc_LiquidOil_C": 12600,
    "Desc_NitrogenGas_C": 12000,
    "Desc_SAM_C": 10200,
    "Desc_Water_C": 9007199254740991,
}


def main():
    with open(SRC, encoding="utf-8") as f:
        d = json.load(f)

    items = {}
    for cid, it in d["items"].items():
        items[cid] = {
            "name": it["name"],
            "desc": it.get("description", ""),
            "stack": it.get("stackSize", 0),
            "sink": it.get("sinkPoints", 0),
            "liquid": bool(it.get("liquid")),
            "energy": it.get("energyValue", 0),
            "radioactive": it.get("radioactiveDecay", 0),
        }

    def amt(item, a):
        # Recipe amounts in data1.0.json are already items or m3 per cycle.
        return a

    recipes = {}
    machines_used = set()
    for cid, r in d["recipes"].items():
        if not r.get("inMachine") or not r.get("producedIn"):
            continue
        machine = r["producedIn"][0]
        if machine not in d["buildings"]:
            continue
        machines_used.add(machine)
        # Converter recipes that turn one raw resource into another are gated
        # separately; Ficsite/Time Crystal/Dark Matter converter recipes are not.
        is_converter = machine == "Desc_Converter_C" and any(
            p["item"] in d["resources"] for p in r["products"])
        recipes[cid] = {
            "name": r["name"].replace("Alternate: ", ""),
            "alt": bool(r["alternate"]),
            "converter": is_converter,
            "time": r["time"],
            "machine": machine,
            "in": [[i["item"], amt(i["item"], i["amount"])] for i in r["ingredients"]],
            "out": [[p["item"], amt(p["item"], p["amount"])] for p in r["products"]],
            "power": [r["minPower"], r["maxPower"]] if r.get("isVariablePower") else None,
        }

    machines = {}
    for cid in sorted(machines_used):
        b = d["buildings"][cid]
        machines[cid] = {
            "name": b["name"],
            "power": b["metadata"].get("powerConsumption", 0),
            "exp": b["metadata"].get("powerConsumptionExponent", 1.321929),
            "footprint": FOOTPRINTS.get(cid, [10, 10]),
        }

    extractors = {}
    for cid, m in d["miners"].items():
        b = d["buildings"].get(cid, {})
        rate = m["itemsPerCycle"] / m["extractCycleTime"] * 60.0
        if m["allowLiquids"]:
            rate /= 1000.0
        extractors[cid] = {
            "name": b.get("name", cid),
            "rate": rate,
            "resources": m["allowedResources"],
            "power": b.get("metadata", {}).get("powerConsumption", 0),
        }
    # Water extractor is not listed as a miner in the dump.
    extractors["Desc_WaterPump_C"] = {
        "name": "Water Extractor",
        "rate": 120.0,
        "resources": ["Desc_Water_C"],
        "power": d["buildings"]["Desc_WaterPump_C"]["metadata"]["powerConsumption"],
    }

    generators = {}
    for cid, g in d["generators"].items():
        generators[cid] = {
            "name": d["buildings"].get(cid, {}).get("name", cid),
            "mw": g["powerProduction"],
            "fuel": g["fuel"],
            "waterPerMw": g.get("waterToPowerRatio", 0),
        }

    resources = {r: {"limit": WORLD_LIMITS.get(r, 0)} for r in d["resources"]}

    out = {
        "version": "1.0",
        "source": "SatisfactoryTools data1.0.json (MIT)",
        "items": items,
        "recipes": recipes,
        "machines": machines,
        "extractors": extractors,
        "generators": generators,
        "resources": resources,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), sort_keys=True)
    print(f"items={len(items)} recipes={len(recipes)} machines={len(machines)} "
          f"extractors={len(extractors)} -> {OUT} ({os.path.getsize(OUT)//1024} KiB)")


if __name__ == "__main__":
    main()
