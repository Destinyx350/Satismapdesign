#!/usr/bin/env python3
"""Resolve wiki image URLs for every item and building into data/images.json.

The images are NOT downloaded or stored in this repository: they are game art
owned by Coffee Stain Studios, hosted by the community Satisfactory Wiki
(satisfactory.wiki.gg). The app loads them from the wiki at runtime and
falls back to a drawn badge when one is missing.

Usage:  python3 scripts/build_images.py
"""
import json
import os
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data", "game-data.json")
OUT = os.path.join(ROOT, "data", "images.json")
API = "https://satisfactory.wiki.gg/api.php"
UA = "Satismapdesign-build/1.0 (fan-made planner; image URL lookup)"

# Logistics buildings used by the build guide (keys are "bld:<wiki name>").
LOGISTICS = [
    "Train Station", "Freight Platform", "Fluid Freight Platform", "Truck Station", "Drone Port",
    "Storage Container", "Industrial Storage Container", "Fluid Buffer", "Industrial Fluid Buffer",
    "Pipeline Pump Mk.1", "Pipeline Pump Mk.2", "Pipeline Mk.1", "Pipeline Mk.2", "Valve",
    "Conveyor Belt Mk.1", "Conveyor Belt Mk.2", "Conveyor Belt Mk.3", "Conveyor Belt Mk.4",
    "Conveyor Belt Mk.5", "Conveyor Belt Mk.6", "Conveyor Splitter", "Conveyor Merger",
    "Conveyor Lift Mk.1", "Conveyor Pole", "Pipeline Support", "Railway", "Electric Locomotive",
    "Freight Car", "Truck", "Drone", "Power Shard", "Foundation 4m (FICSIT)",
]

# Wiki file names that differ from the in-game display name.
OVERRIDES = {
    "Desc_Water_C": "Water",
    "Desc_LiquidOil_C": "Crude Oil",
    "Desc_NitrogenGas_C": "Nitrogen Gas",
    "Desc_SAM_C": "SAM",
}


def api(params):
    params = {**params, "format": "json"}
    req = urllib.request.Request(API + "?" + urllib.parse.urlencode(params), headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def lookup(names, width):
    """Return {name: (url, thumburl)} for File:<name>.png titles that exist."""
    found = {}
    names = list(names)
    for i in range(0, len(names), 40):
        batch = names[i:i + 40]
        titles = "|".join(f"File:{n}.png" for n in batch)
        res = api({"action": "query", "titles": titles, "prop": "imageinfo", "iiprop": "url", "iiurlwidth": width, "redirects": 1})
        q = res["query"]
        norm = {n["to"]: n["from"] for n in q.get("normalized", [])}
        redir = {r["to"]: r["from"] for r in q.get("redirects", [])}
        for page in q["pages"].values():
            if "imageinfo" not in page:
                continue
            title = page["title"]
            title = redir.get(title, title)
            title = norm.get(title, title)
            name = title[len("File:"):-len(".png")].replace("_", " ")
            info = page["imageinfo"][0]
            found[name] = (info["url"], info.get("thumburl", info["url"]))
        time.sleep(0.5)
    return found


def search(name):
    res = api({"action": "query", "list": "search", "srnamespace": 6, "srsearch": f'intitle:"{name}"', "srlimit": 5})
    for r in res["query"]["search"]:
        t = r["title"]
        if t.lower().endswith(".png"):
            return t[len("File:"):-len(".png")]
    return None


def main():
    with open(DATA, encoding="utf-8") as f:
        data = json.load(f)
    wanted = {}
    for cid, it in data["items"].items():
        wanted[cid] = OVERRIDES.get(cid, it["name"])
    for group in ("machines", "extractors", "generators"):
        for cid, b in data[group].items():
            wanted[cid] = b["name"]

    for name in LOGISTICS:
        wanted["bld:" + name] = name

    found = lookup(set(wanted.values()), 64)
    out, missing = {}, []
    for cid, name in wanted.items():
        hit = found.get(name)
        if not hit:
            alt = search(name)
            if alt:
                hit = lookup([alt], 64).get(alt.replace("_", " "))
        if hit and "/Unknown_" in hit[0]:
            hit = None  # the wiki's placeholder for buildings without a picture
        if hit:
            out[cid] = {"full": hit[0], "thumb": hit[1]}
        else:
            missing.append(f"{cid} ({name})")

    mapinfo = api({"action": "query", "titles": "File:Map.jpg", "prop": "imageinfo", "iiprop": "url|size", "iiurlwidth": 2500})
    page = list(mapinfo["query"]["pages"].values())[0]["imageinfo"][0]
    result = {
        "source": "satisfactory.wiki.gg (images are game art owned by Coffee Stain Studios; loaded at runtime, not stored here)",
        "map": {"full": page["url"], "medium": page.get("thumburl"), "width": page["width"], "height": page["height"]},
        "images": dict(sorted(out.items())),
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=0, sort_keys=False)
    print(f"resolved {len(out)}/{len(wanted)}; missing: {missing}")


if __name__ == "__main__":
    main()
