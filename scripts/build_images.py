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
    "Fluid Truck", "Fluid Truck Station", "Tractor", "Explorer", "Block Signal", "Path Signal",
    "Buffer Stop", "Railway Junction", "Power Pole Mk.1", "Power Pole Mk.2", "Power Pole Mk.3",
    "Power Line", "Power Storage", "Power Switch", "Smart Splitter", "Programmable Splitter",
    "Conveyor Lift Mk.2", "Conveyor Lift Mk.3", "Conveyor Lift Mk.4", "Conveyor Lift Mk.5", "Conveyor Lift Mk.6",
    "Conveyor Wall Hole", "Conveyor Lift Floor Hole", "Pipeline Junction Cross", "Pipeline Floor Hole",
    "Inverted Valve", "Empty Platform", "Empty Platform With Catwalk", "Truck Vehicle Path",
    "Resource Well Pressurizer", "Resource Well Extractor", "Blueprint Designer",
    "Blueprint Designer Mk.2", "Blueprint Designer Mk.3", "Radar Tower", "Hypertube",
    "Street Light", "Hypertube Entrance", "Hypertube Support",
]

# Extra screenshots per page: files named "<Page name>_<something>.jpg/png".
GALLERY_MAX = 8
GALLERY_MIN_WIDTH = 400
GALLERY_SKIP = ("_v0", "_v1", "_icon", "Icon", "_old", "_Old", "(Old)", "_Legacy", "_legacy", "_E3", "Alpha",
                "alpha", "April", "Unreleased", "Concept", "concept", "EA_release", "Sticker", "Choking", "easter_egg",
                "Cat_spider", "Hog", "U8")

# Extra full-world layers drawn under the overlay (all 5000 x 5000, same frame as Map.jpg).
MAP_LAYERS = {"biome": "Biome Map.jpg"}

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


def gallery(name, others=()):
    """Screenshots whose file name starts with the page name (not a longer page's name)."""
    longer = [o.replace(" ", "_") + "_" for o in others if o != name and o.startswith(name + " ")]
    res = api({"action": "query", "list": "allimages", "aiprefix": name.replace(" ", "_") + "_",
               "ailimit": 40, "aiprop": "size|mime"})
    files = [i for i in res["query"]["allimages"]
             if i["width"] >= GALLERY_MIN_WIDTH and i.get("mime") in ("image/jpeg", "image/png")
             and not any(k in i["name"] for k in GALLERY_SKIP)
             and not any(i["name"].startswith(l[:-1]) for l in longer)]
    files.sort(key=lambda i: (i["mime"] != "image/jpeg", i["name"]))  # screenshots first
    files = files[:GALLERY_MAX]
    if not files:
        return []
    res = api({"action": "query", "titles": "|".join("File:" + i["name"] for i in files),
               "prop": "imageinfo", "iiprop": "url|size", "iiurlwidth": 480})
    out = []
    for page in res["query"]["pages"].values():
        if "imageinfo" not in page:
            continue
        info = page["imageinfo"][0]
        title = page["title"][len("File:"):].rsplit(".", 1)[0]
        caption = title[len(name):].strip(" _").replace("_", " ") or name
        out.append({"title": caption[0].upper() + caption[1:], "full": info["url"],
                    "thumb": info.get("thumburl", info["url"]), "w": info["width"], "h": info["height"]})
    out.sort(key=lambda g: g["title"])
    time.sleep(0.3)
    return out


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

    galleries = {}
    for cid, name in wanted.items():
        g = gallery(name, set(wanted.values()))
        if g:
            galleries[cid] = g
    print(f"galleries: {len(galleries)} pages, {sum(len(g) for g in galleries.values())} pictures")

    layers = {}
    for key, fname in MAP_LAYERS.items():
        info = api({"action": "query", "titles": "File:" + fname, "prop": "imageinfo", "iiprop": "url|size", "iiurlwidth": 2500})
        pg = list(info["query"]["pages"].values())[0]
        if "imageinfo" in pg:
            ii = pg["imageinfo"][0]
            layers[key] = {"full": ii["url"], "medium": ii.get("thumburl"), "width": ii["width"], "height": ii["height"]}

    mapinfo = api({"action": "query", "titles": "File:Map.jpg", "prop": "imageinfo", "iiprop": "url|size", "iiurlwidth": 2500})
    page = list(mapinfo["query"]["pages"].values())[0]["imageinfo"][0]
    result = {
        "source": "satisfactory.wiki.gg (images are game art owned by Coffee Stain Studios; loaded at runtime, not stored here)",
        "map": {"full": page["url"], "medium": page.get("thumburl"), "width": page["width"], "height": page["height"]},
        "layers": layers,
        "images": dict(sorted(out.items())),
        "gallery": dict(sorted(galleries.items())),
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=0, sort_keys=False)
    print(f"resolved {len(out)}/{len(wanted)}; missing: {missing}")


if __name__ == "__main__":
    main()
