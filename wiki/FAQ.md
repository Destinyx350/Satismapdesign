# FAQ

**Why is the map blank? Where is the Satisfactory map?**
The game's map art belongs to Coffee Stain Studios, so it is not included. Load a screenshot of your own in-game map in **Map data**; see [[Map Overlay and Nodes]].

**Why don't the nodes match my world?**
Nodes come from you: what you click, import or load as a demo. The demo nodes are made up. There is no built-in list of real node positions yet.

**Is the "AI" just the AI advisor?**
No. The core planner is an optimiser (linear programming plus a geometric site search) that runs in your browser for free. The AI advisor is an optional extra layer where Claude reviews the plan, and it needs your own Anthropic API key.

**The solver says an item "cannot be made with the recipes you allowed".**
Some items need an alternate or a Converter recipe. Choose *All alternates*, or tick the right recipe under *Pick*.

**The solver says the targets need more than the whole map produces.**
Your targets exceed a world resource limit. Lower the rates.

**Why so many machines at odd clock speeds?**
Machines in a group share one clock speed so the output is exact. For example, 4 machines at 85% instead of 3 at 100% and 1 at 40%. You can round to 100% and accept a little surplus.

**Does it handle Somersloops?**
The Items and Machines pages show the maxed-out numbers with Somersloops. The production planner assumes no Somersloops.

**Where is my data stored?**
In your browser only (localStorage and IndexedDB). Use **Copy share link** or **Download plan** to keep or share it.
