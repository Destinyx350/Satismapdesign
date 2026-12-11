# FAQ

**Where do the map and item pictures come from?**
They are game art owned by Coffee Stain Studios. They are not stored in this project: the site shows them straight from the community Satisfactory Wiki, which hosts them. If the wiki can't be reached, you see a sketched map and coloured badges instead.

**Are the node positions real?**
Yes. All 459 resource nodes and the oil and nitrogen wells come from data extracted from the game (via the MIT-licensed satisfactory-logistics project).

**I already use some nodes in my world.**
Click each one on the map and choose **Exclude from plans** in the **Nodes** tab. The planner then picks other nodes.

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

## Where do I ask a question or share my factory?

In [GitHub Discussions](https://github.com/Destinyx350/Satismapdesign/discussions). Use **Q&A** for questions and blueprint problems, **Ideas** for suggestions, and **Show and tell** for your designs. In the planner, **Share on GitHub** (Summary or World tab) opens a Show and tell post with your plan's link already filled in. The **Community** link at the top of the site goes straight there.

## Can it use my own save?

Yes. Load your `.sav` under **Your save** in the left panel. The planner skips nodes you already mine, can copy your unlocks, and shows your factories, railways and stations. The file never leaves your browser. See [[Loading Your Save]].

## Does it work on a phone?

Yes. On a narrow screen the planner switches to three screens, Plan, Map and Details, with a bar at the bottom.
