# AI advisor

The optimiser is maths: it finds the cheapest recipe mix and the shortest-haul site. The AI advisor adds judgement on top. It sends the finished plan to **Claude** (Anthropic's model, `claude-opus-5-5`) and asks for a review in a fixed format:

- **Verdict:** a short summary of the design.
- **Site:** keep the current site, or a suggested new one with a reason. A suggested site appears as a pink crosshair, and **Move the factory there** replans around it.
- **Watch out for:** problems such as power, byproducts, long belts, or a node that is too far.
- **Build order:** the steps in order.
- **Logistics:** comments per route. Where Claude prefers a different method, **Use this** applies it.
- **Platform tips.**

You can also type a question, for example *"I only have Mk.4 belts"*.

## Your API key

The advisor runs entirely in your browser and needs your own Anthropic API key. Create one in the Anthropic Console.

- The key is sent only to `api.anthropic.com`, straight from the page.
- It is stored only if you tick **Remember key in this browser**, and then only in this browser's local storage. Share links never include it.
- You pay Anthropic for the request. One review uses the plan JSON (a few thousand tokens) plus the answer.

## What is sent

Only the plan: targets, recipe steps, rates, power, the site, outposts with node positions, and routes. Nothing else from your browser is sent.

## Technical notes

- It uses the official Anthropic JavaScript SDK, bundled into `js/vendor/` (rebuild with `scripts/build_sdk.sh`).
- The answer is constrained with a JSON schema (structured outputs), so it always parses.
- Server-side fallbacks (`fallbacks: "default"`) are on: if the model declines a request for a safety reason, the API retries it on a fallback model inside the same call.
- Effort is set to `high`.
