#!/usr/bin/env python3
"""Build data/schematics.json: which recipes each milestone, MAM research or
hard-drive alternate unlocks. Used to read a player's unlocks from a save.

Source: SatisfactoryTools data1.0.json (MIT), third_party/. Only recipes the
planner knows (production recipes in data/game-data.json) are kept, plus the
building recipes that decide transport and miner options.

Usage:  python3 scripts/build_schematics.py
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "third_party", "satisfactorytools-data1.0.json")
GAME = os.path.join(ROOT, "data", "game-data.json")
OUT = os.path.join(ROOT, "data", "schematics.json")

KEY_BUILDINGS = {
    "Recipe_MinerMk1_C": "miner1", "Recipe_MinerMk2_C": "miner2", "Recipe_MinerMk3_C": "miner3",
    "Recipe_OilPump_C": "oil", "Recipe_FrackingExtractor_C": "wells",
    "Recipe_TrainStation_C": "train", "Recipe_TruckStation_C": "truck", "Recipe_DroneStation_C": "drone",
}


def main():
    src = json.load(open(SRC, encoding="utf-8"))
    game = json.load(open(GAME, encoding="utf-8"))
    known = set(game["recipes"])
    out = {}
    for cid, s in src["schematics"].items():
        recipes = [r for r in s.get("unlock", {}).get("recipes", []) if r in known or r in KEY_BUILDINGS]
        if recipes:
            out[cid] = {"name": s["name"], "type": s.get("type", ""), "recipes": sorted(recipes)}
    result = {
        "source": "SatisfactoryTools data1.0.json (MIT): schematic unlocks",
        "keyBuildings": KEY_BUILDINGS,
        "schematics": dict(sorted(out.items())),
    }
    json.dump(result, open(OUT, "w", encoding="utf-8"), separators=(",", ":"))
    n = sum(len(v["recipes"]) for v in out.values())
    print(f"{len(out)} schematics, {n} recipe unlocks, {os.path.getsize(OUT) // 1024} KiB")


if __name__ == "__main__":
    main()
