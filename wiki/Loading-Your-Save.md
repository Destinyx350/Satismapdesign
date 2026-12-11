# Loading your save

Load a Satisfactory save and Satismapdesign plans around your real world instead of an empty map.

## What it does

- **Skips the nodes you already mine.** Every miner, oil extractor and resource well extractor in your save marks its node as taken, so new factories and world mining use other nodes. Taken nodes show a small purple pickaxe on the map. You can turn this off.
- **Reads your unlocks.** From the milestones, MAM research and hard drives you've completed: your best miner, whether you have trains, trucks and drones, and every alternate recipe you've unlocked. **Use my unlocks** copies them into the planner (miner tier, transport, and the alternate recipes as a "Pick" recipe set).
- **Shows your world on the map.** Your factories as purple outlined areas (click one for its machines and what it makes), your railways, your named train stations, and, once you zoom in, every machine, extractor, generator and storage. Search finds your factories and stations by name.
- **Plans beside you.** In a factory's card, **Build my next factory beside it** places the next design right next to it.

## Progress: how much is built

With a save loaded, the **Summary** shows **Progress in your save** for the factory you're designing:

- **Machines**: for each recipe row, how many machines in your save run that recipe on the factory's site.
- **Nodes mined**: the plan's nodes you already mine (turn off *Skip the nodes I already mine* so the plan picks them).
- **Train stations**: the plan's station names found in your save (case and spaces don't matter).
- **Power plant**: generators of the plan's kind near the plant's site.

To track a factory you have already started, click it on the map (your save's factories are purple) and choose **Plan on this site (track progress)**, then add what it makes. The World tab shows the same for world mining: nodes mined and both stations per outpost. Load a newer save any time to update it.

The **Next game stage** panel also reads your save: see [[Game Stages]].

## How to load it

1. In the left panel, under **Your save**, press **Load my save (.sav)**.
2. Pick the save file. On Windows the saves are in `%LOCALAPPDATA%\FactoryGame\Saved\SaveGames\<number>\`. Press Win+R, paste that path and press Enter. The newest file is usually the autosave.
3. A large save takes a few seconds. Then the panel shows your save's name, hours played, nodes mined, factories, stations and vehicles.

The file is read **in your browser**, in a background worker; nothing is uploaded. The summary (not the save) is kept in your browser so it's still there next time. **Forget this save** removes it.

## Which saves work

Saves from game 1.0, 1.1 and 1.2 (save versions 46 to 58) were tested. Heavily modded saves may not load. If a save doesn't load, please post the error in [Q&A](https://github.com/Destinyx350/Satismapdesign/discussions/categories/q-a).

## How it works

`js/savefile.js` uses [satisfactory-file-parser](https://github.com/etothepii4/satisfactory-file-parser) (MIT) to read the save, then keeps only what the planner needs:

- extractors and the node each one stands on (`mExtractableResource`; resource well extractors are matched by position),
- production machines, generators and logistics buildings with their recipe, grouped into factories (buildings within 120 m of each other),
- railway splines, train station names and vehicle counts,
- the purchased schematics, turned into unlocks with `data/schematics.json` (built by `scripts/build_schematics.py` from the SatisfactoryTools data).
