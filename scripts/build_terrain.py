#!/usr/bin/env python3
"""Build data/terrain.json: a coarse land / water / off-map grid of the world,
used to route railways around lakes and the sea.

It samples the in-game map picture (the Satisfactory Wiki's Map.jpg, which
covers exactly the world bounds) and stores one letter per 50 m cell:
L land, W water (sea, lakes, rivers), V off the map. The picture itself is
not stored. Needs Pillow, and network access to satisfactory.wiki.gg unless
you pass a local copy of the map.

Usage:  python3 scripts/build_terrain.py [path/to/Map.jpg]
"""
import io
import json
import os
import sys
import urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "terrain.json")
WORLD = {"minX": -3246.99, "maxX": 4253.01, "minY": -3750.0, "maxY": 3750.0}
CELL = 50  # metres


def classify(r, g, b):
    if max(r, g, b) < 45:
        return "V"
    if b - r > 25:
        return "W"
    return "L"


def main():
    if len(sys.argv) > 1:
        im = Image.open(sys.argv[1])
    else:
        info = json.load(open(os.path.join(ROOT, "data", "images.json")))["map"]
        req = urllib.request.Request(info["medium"], headers={"User-Agent": "Satismapdesign-build/1.0"})
        im = Image.open(io.BytesIO(urllib.request.urlopen(req, timeout=120).read()))
    im = im.convert("RGB")
    W, H = im.size
    span = WORLD["maxX"] - WORLD["minX"]
    cols = rows = int(round(span / CELL))
    px = W / cols
    out = []
    for j in range(rows):
        row = []
        for i in range(cols):
            votes = {"L": 0, "W": 0, "V": 0}
            for sy in range(5):
                for sx in range(5):
                    x = min(W - 1, int((i + (sx + 0.5) / 5) * px))
                    y = min(H - 1, int((j + (sy + 0.5) / 5) * px))
                    votes[classify(*im.getpixel((x, y)))] += 1
            row.append(max(votes, key=votes.get))
        out.append("".join(row))
    # run-length encode each row: "120L30W..." keeps the file small
    def rle(s):
        res, k = [], 0
        while k < len(s):
            n = 1
            while k + n < len(s) and s[k + n] == s[k]:
                n += 1
            res.append(f"{n}{s[k]}")
            k += n
        return "".join(res)
    data = {
        "source": "Classified from the in-game map picture (Satisfactory Wiki Map.jpg); the picture is not stored.",
        "world": WORLD, "cell": CELL, "cols": cols, "rows": rows,
        "legend": {"L": "land", "W": "water", "V": "off the map"},
        "rle": [rle(r) for r in out],
    }
    json.dump(data, open(OUT, "w"), separators=(",", ":"))
    flat = "".join(out)
    print(f"{cols}x{rows} cells of {CELL} m: land {flat.count('L')}, water {flat.count('W')}, off-map {flat.count('V')}; {os.path.getsize(OUT) // 1024} KiB")


if __name__ == "__main__":
    main()
