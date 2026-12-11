# Next game stage

The **Next game stage** panel on the left plans what to build next.

## Space Elevator phases

Pick the phase you are working on and how many hours you want to deliver it in. The panel lists the parts and the rate per minute that gets them done in time, and **Plan a factory for phase N** designs a factory for exactly those parts (in a new factory if the open one already makes something; see [[Several Factories]]).

| Phase | Name | Parts | Opens |
|---|---|---|---|
| 1 | Distribution Platform | 50 Smart Plating | tiers 3 and 4 |
| 2 | Construction Dock | 1,000 Smart Plating, 1,000 Versatile Framework, 100 Automated Wiring | tiers 5 and 6 |
| 3 | Main Body | 2,500 Versatile Framework, 500 Modular Engine, 100 Adaptive Control Unit | tiers 7 and 8 |
| 4 | Propulsion | 500 Assembly Director System, 500 Magnetic Field Generator, 250 Thermal Propulsion Rocket, 100 Nuclear Pasta | tier 9 |
| 5 | Assembly | 1,000 Nuclear Pasta, 1,000 Biochemical Sculptor, 256 AI Expansion Server, 200 Ballistic Warp Drive | the launch |

## With your save

When you [[Loading Your Save|load your save]], the panel:

- works out the phase you have delivered from the milestones you have bought, and picks the next one;
- warns when you can't make a part yet and names the milestone to buy for it;
- lists **milestones to buy next** in the tiers you have open, the ones that unlock the most first, each with its cost and a **Plan parts** button (a factory that makes the cost in an hour).

Sources: phases from the Satisfactory wiki (CC BY-NC-SA 4.0), milestones from SatisfactoryTools' game data (MIT), built into `data/stages.json` by `scripts/build_stages.py`.
