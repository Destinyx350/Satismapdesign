#!/usr/bin/env python3
"""Build data/game-data.json for the latest Satisfactory version (1.2) from
the Satisfactory Wiki's data pages (Template:DocsItems.json,
Template:DocsRecipes.json, Template:DocsBuildings.json), which the wiki keeps
up to date from the game's Docs.json. Licence of that data: CC BY-NC-SA 4.0
(https://satisfactory.wiki.gg). Extraction rates, footprints and world
limits that the wiki data doesn't hold are kept from the earlier build.

Usage:
  python3 scripts/build_data_wiki.py            # use third_party/wiki/*.json
  python3 scripts/build_data_wiki.py --fetch    # download the latest first
"""
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "third_party", "wiki")
OUT = os.path.join(ROOT, "data", "game-data.json")
UA = "Satismapdesign-build/1.0 (fan-made planner; data refresh)"

PRODUCTION = {"Desc_ConstructorMk1_C", "Desc_SmelterMk1_C", "Desc_AssemblerMk1_C", "Desc_ManufacturerMk1_C",
              "Desc_FoundryMk1_C", "Desc_OilRefinery_C", "Desc_Packager_C", "Desc_Blender_C",
              "Desc_HadronCollider_C", "Desc_Converter_C", "Desc_QuantumEncoder_C"}
RESOURCES = {"Desc_OreIron_C", "Desc_OreCopper_C", "Desc_Stone_C", "Desc_Coal_C", "Desc_OreGold_C",
             "Desc_RawQuartz_C", "Desc_Sulfur_C", "Desc_OreBauxite_C", "Desc_OreUranium_C",
             "Desc_LiquidOil_C", "Desc_NitrogenGas_C", "Desc_SAM_C", "Desc_Water_C"}


def fetch():
    os.makedirs(SRC, exist_ok=True)
    for t in ("DocsItems", "DocsRecipes", "DocsBuildings"):
        url = f"https://satisfactory.wiki.gg/index.php?title=Template:{t}.json&action=raw"
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=120) as r, open(os.path.join(SRC, f"{t}.json"), "wb") as f:
            f.write(r.read())
        print("fetched", t)


def first_stable(entries):
    for e in entries:
        if e.get("stable"):
            return e
    return None


def clean(text):
    text = (text or "").replace("<br>", "\n")
    text = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", text)
    return re.sub(r"<[^>]+>", "", text).strip()


# FICSMAS (seasonal event) items: left out, the event is not part of a normal save.
SEASONAL = ("Xmas", "CandyCane", "Snow", "Fireworks", "Gift")


def main():
    if "--fetch" in sys.argv:
        fetch()
    load = lambda n: json.load(open(os.path.join(SRC, f"{n}.json"), encoding="utf-8"))
    items_w, recipes_w, buildings_w = load("DocsItems"), load("DocsRecipes"), load("DocsBuildings")
    old = json.load(open(OUT, encoding="utf-8"))

    items = {}
    for cid, entries in items_w.items():
        it = first_stable(entries)
        if not it or any(w in cid for w in SEASONAL):
            continue
        items[cid] = {
            "name": it["name"],
            "desc": clean(it.get("description")),
            "stack": it.get("stackSize") or 0,
            "sink": it.get("sinkPoints") or 0,
            "liquid": it.get("form") in ("liquid", "gas"),
            "energy": it.get("energy") or 0,
            "radioactive": it.get("radioactive") or 0,
        }

    recipes, build_costs = {}, {}
    for cid, entries in recipes_w.items():
        r = first_stable(entries)
        if not r or r.get("seasons"):
            continue
        if r.get("inBuildGun"):
            for p in r["products"]:
                build_costs.setdefault(p["item"], [[i["item"], i["amount"]] for i in r["ingredients"]])
        machines = [m for m in r.get("producedIn", []) if m in PRODUCTION]
        if not machines:
            continue
        if any(x["item"] not in items for x in r["ingredients"] + r["products"]):
            continue
        machine = machines[0]
        recipes[cid] = {
            "name": r["name"].replace("Alternate: ", ""),
            "alt": bool(r.get("alternate")),
            "converter": machine == "Desc_Converter_C" and any(p["item"] in RESOURCES for p in r["products"]),
            "time": r["duration"],
            "machine": machine,
            "in": [[i["item"], i["amount"]] for i in r["ingredients"]],
            "out": [[p["item"], p["amount"]] for p in r["products"]],
            "power": [r["minPower"], r["maxPower"]] if r.get("minPower") is not None and r.get("maxPower") else None,
            "unlock": clean(r.get("unlockedBy")),
        }

    machines = {}
    for cid in sorted({r["machine"] for r in recipes.values()}):
        b = first_stable(buildings_w.get(cid, []))
        prev = old["machines"].get(cid, {})
        machines[cid] = {
            "name": b["name"] if b else prev.get("name", cid),
            "power": (b or {}).get("powerUsage", prev.get("power", 0)),
            "exp": 1.321929,
            "footprint": prev.get("footprint", [10, 10]),
            "slots": (b or {}).get("somersloopSlots", 0),
            "desc": clean((b or {}).get("description")),
            "unlock": clean((b or {}).get("unlockedBy")),
        }

    buildings = {}
    for cid, entries in buildings_w.items():
        b = first_stable(entries)
        if not b:
            continue
        buildings[cid] = {
            "name": b["name"],
            "desc": clean(b.get("description")),
            "power": b.get("powerUsage") or 0,
            "vehicle": bool(b.get("isVehicle")),
            "unlock": clean(b.get("unlockedBy")),
            "cost": build_costs.get(cid, []),
        }

    generators = {}
    for cid, g in old["generators"].items():
        b = first_stable(buildings_w.get(cid, []))
        generators[cid] = dict(g)
        if b:
            generators[cid]["mw"] = b.get("powerGenerated") or g["mw"]
            generators[cid]["fuel"] = [f["fuel"] for f in b.get("burnsFuel", [])] or g["fuel"]

    out = {
        "version": "1.2",
        "build": "Satisfactory 1.2 (wiki data, game build 523335)",
        "source": "Satisfactory Wiki data pages (CC BY-NC-SA 4.0); extraction rates and footprints from SatisfactoryTools 1.0 (MIT)",
        "items": items,
        "recipes": recipes,
        "machines": machines,
        "buildings": buildings,
        "extractors": old["extractors"],
        "generators": generators,
        "resources": old["resources"],
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), sort_keys=True)

    # what changed since 1.0
    o_r, n_r = old["recipes"], recipes
    added = sorted(set(n_r) - set(o_r))
    removed = sorted(set(o_r) - set(n_r))
    changed = sorted(k for k in set(o_r) & set(n_r)
                     if (o_r[k]["in"], o_r[k]["out"], o_r[k]["time"]) != (n_r[k]["in"], n_r[k]["out"], n_r[k]["time"]))
    print(f"items={len(items)} recipes={len(recipes)} machines={len(machines)} buildings={len(buildings)}")
    print(f"vs previous: +{len(added)} recipes, -{len(removed)}, changed {len(changed)}")
    for k in added[:40]:
        print("  +", k, n_r[k]["name"])
    for k in removed[:40]:
        print("  -", k, o_r[k]["name"])
    for k in changed[:60]:
        print("  ~", k, o_r[k]["in"], o_r[k]["out"], o_r[k]["time"], "->", n_r[k]["in"], n_r[k]["out"], n_r[k]["time"])
    print("new items:", sorted(set(items) - set(old["items"]))[:40])


if __name__ == "__main__":
    main()
