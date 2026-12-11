#!/usr/bin/env python3
"""Build data/stages.json: the Space Elevator phases (Project Assembly) and the
HUB milestones with their tier, cost and unlocks. Used by the game-stage
planner to say what to build next.

Sources:
- Phases: the Satisfactory wiki's Template:Project_Assembly_phases (CC BY-NC-SA 4.0),
  game 1.0+ costs and the tiers each delivery unlocks.
- Milestones: SatisfactoryTools data1.0.json (MIT), third_party/.

Usage:  python3 scripts/build_stages.py
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "third_party", "satisfactorytools-data1.0.json")
GAME = os.path.join(ROOT, "data", "game-data.json")
OUT = os.path.join(ROOT, "data", "stages.json")

# by name, as the wiki lists them; ids are looked up in the game data
PHASES = [
    {"phase": 1, "name": "Distribution Platform", "unlocksTiers": [3, 4], "parts": {"Smart Plating": 50}},
    {"phase": 2, "name": "Construction Dock", "unlocksTiers": [5, 6],
     "parts": {"Smart Plating": 1000, "Versatile Framework": 1000, "Automated Wiring": 100}},
    {"phase": 3, "name": "Main Body", "unlocksTiers": [7, 8],
     "parts": {"Versatile Framework": 2500, "Modular Engine": 500, "Adaptive Control Unit": 100}},
    {"phase": 4, "name": "Propulsion", "unlocksTiers": [9],
     "parts": {"Assembly Director System": 500, "Magnetic Field Generator": 500, "Thermal Propulsion Rocket": 250, "Nuclear Pasta": 100}},
    {"phase": 5, "name": "Assembly", "unlocksTiers": [],
     "parts": {"Nuclear Pasta": 1000, "Biochemical Sculptor": 1000, "AI Expansion Server": 256, "Ballistic Warp Drive": 200}},
]


def main():
    src = json.load(open(SRC, encoding="utf-8"))
    game = json.load(open(GAME, encoding="utf-8"))
    by_name = {v["name"]: k for k, v in game["items"].items()}
    phases = []
    for ph in PHASES:
        parts = {}
        for name, n in ph["parts"].items():
            assert name in by_name, f"no item called {name} in the game data"
            parts[by_name[name]] = n
        phases.append({**ph, "parts": parts})
    milestones = []
    for cid, s in src["schematics"].items():
        if s.get("type") not in ("EST_Milestone", "EST_Tutorial"):
            continue
        cost = {c["item"]: c["amount"] for c in s.get("cost", []) if c["item"] in game["items"]}
        recipes = s.get("unlock", {}).get("recipes", [])
        milestones.append({
            "id": cid,
            "name": s["name"],
            "tier": s.get("tier", 0),
            "cost": cost,
            # production recipes the planner knows, and buildings (by recipe name) for the summary
            "recipes": sorted(r for r in recipes if r in game["recipes"]),
            "buildings": sorted({r.replace("Recipe_", "").replace("_C", "") for r in recipes if r not in game["recipes"]}),
        })
    milestones.sort(key=lambda m: (m["tier"], m["name"]))
    out = {
        "source": "Phases: Satisfactory wiki Template:Project_Assembly_phases (CC BY-NC-SA 4.0). Milestones: SatisfactoryTools data1.0.json (MIT).",
        "phases": phases,
        "milestones": milestones,
    }
    json.dump(out, open(OUT, "w", encoding="utf-8"), separators=(",", ":"))
    print(f"{len(phases)} phases, {len(milestones)} milestones -> {OUT}")


if __name__ == "__main__":
    main()
