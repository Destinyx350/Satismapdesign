#!/usr/bin/env python3
"""Build data/world-nodes.json: every vanilla Satisfactory 1.0 resource node.

Source: rockfactory/satisfactory-logistics src/recipes/WorldResourceNodes.json
(MIT, extracted from the game's persistent level), copied to third_party/.
Coordinates are converted from centimetres to metres.

Kept: miner nodes, oil nodes, and resource-well satellites for oil and
nitrogen. Water wells are skipped (water extractors work on any water) and
geysers are skipped (power is not planned per site).
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "third_party", "rockfactory-world-resource-nodes.json")
OUT = os.path.join(ROOT, "data", "world-nodes.json")


def main():
    with open(SRC, encoding="utf-8") as f:
        src = json.load(f)
    nodes = []
    for n in src:
        kind = n["nodeType"]
        if kind == "node":
            k = "node"
        elif kind == "frackingSatellite" and n["resource"] in ("Desc_LiquidOil_C", "Desc_NitrogenGas_C"):
            k = "well"
        else:
            continue
        nodes.append({
            "id": n["id"],
            "resource": n["resource"],
            "purity": n["purity"],
            "kind": k,
            "x": round(n["x"] / 100),
            "y": round(n["y"] / 100),
            "z": round(n["z"] / 100),
        })
    nodes.sort(key=lambda n: (n["resource"], n["x"], n["y"]))
    with open(OUT, "w", encoding="utf-8") as f:
        f.write("[\n" + ",\n".join(json.dumps(n, separators=(",", ":")) for n in nodes) + "\n]\n")
    print(f"{len(nodes)} nodes -> {OUT}")


if __name__ == "__main__":
    main()
