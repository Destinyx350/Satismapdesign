// AI advisor: asks Claude to review the computed plan and suggest a site,
// build order and transport changes. Runs in the browser with the user's own key.
const MODEL = "claude-opus-5-5";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "site", "build_order", "routes", "platform_tips", "warnings"],
  properties: {
    summary: { type: "string", description: "Two or three sentences on the overall design." },
    site: {
      type: "object",
      additionalProperties: false,
      required: ["x", "y", "keep_current", "reason"],
      properties: {
        x: { type: "number", description: "Suggested factory x in metres." },
        y: { type: "number", description: "Suggested factory y in metres." },
        keep_current: { type: "boolean", description: "True if the current site is already the best choice." },
        reason: { type: "string" },
      },
    },
    build_order: { type: "array", items: { type: "string" }, description: "Ordered construction steps." },
    routes: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["outpost", "mode", "reason"],
        properties: {
          outpost: { type: "string" },
          mode: { type: "string", enum: ["belt", "pipe", "truck", "train", "drone"] },
          reason: { type: "string" },
        },
      },
    },
    platform_tips: { type: "array", items: { type: "string" } },
    warnings: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You are an expert Satisfactory (1.0) factory planner.
You receive a production plan that a linear-programming optimiser already computed,
resource nodes the player chose on the map, the current factory site, outposts and
proposed transport routes. Coordinates are metres on the in-game map; x grows east, y grows south.
Review the design like a veteran player would: check the site, transport choices
(belts, pipes, trucks, trains, drones), power, byproduct handling and build order.
Keep the optimiser's numbers; do not invent recipes or rates. Only suggest a different site
when it clearly shortens hauling or avoids a problem, and keep it near the player's nodes.
Write plainly and briefly.`;

export function buildContext(data, plan, lg, settings) {
  const name = (id) => data.items[id]?.name || id;
  return {
    targets: Object.fromEntries(Object.entries(plan.targets).map(([k, v]) => [name(k), v])),
    optimise_for: settings.mode,
    unlocked: { miner_tier: settings.minerTier, max_clock_percent: settings.maxClock * 100, ...settings.tech },
    machines: plan.steps.map((s) => ({
      recipe: s.name, alternate: s.alt, machine: data.machines[s.machine].name, count: s.count,
      clock_percent: Math.round(s.clock * 1000) / 10,
      inputs: s.inputs.map((i) => `${name(i.item)} ${round(i.rate)}/min`),
      outputs: s.outputs.map((o) => `${name(o.item)} ${round(o.rate)}/min`),
    })),
    raw_resources_per_min: Object.fromEntries(Object.entries(plan.raw).map(([k, v]) => [name(k), round(v)])),
    byproducts_per_min: Object.fromEntries(Object.entries(plan.byproducts).map(([k, v]) => [name(k), round(v)])),
    power_mw: { factory: round(lg.power.factory), extraction: round(lg.power.extraction), total: round(lg.power.total) },
    site: lg.site,
    platform: { side_m: lg.platform.side, floors: lg.platform.floors.length, foundations: lg.platform.foundations },
    shortages: Object.fromEntries(Object.entries(lg.shortages).map(([k, v]) => [name(k), round(v)])),
    outposts: lg.outposts.map((o) => ({
      id: o.id, x: Math.round(o.x), y: Math.round(o.y), on_site: !!o.onSite,
      items: Object.fromEntries(Object.entries(o.items).map(([k, v]) => [name(k), round(v)])),
      nodes: o.extraction.map((e) => `${name(e.resource)} ${e.node.purity} node at (${e.node.x}, ${e.node.y}), ${data.extractors[e.extractor].name} at ${Math.round(e.clock * 100)}%`),
    })),
    routes: lg.routes.map((r) => ({
      outpost: r.from, distance_m: Math.round(r.distance), proposed: r.best.mode, detail: r.best.detail,
      alternatives: r.options.slice(1).map((o) => `${o.mode}: ${o.detail}`),
    })),
  };
}

function round(v) {
  return Math.round(v * 100) / 100;
}

let sdkPromise = null;
function loadSdk() {
  // Official Anthropic TypeScript/JavaScript SDK (@anthropic-ai/sdk), bundled
  // for the browser into js/vendor by scripts/build_sdk.sh. Loaded only when used.
  sdkPromise ??= import("./vendor/anthropic-sdk.mjs");
  return sdkPromise;
}

/**
 * Ask Claude for a review. Returns the parsed advice object.
 * Throws an Error with a readable message on failure.
 */
export async function askClaude(apiKey, context, question = "") {
  const { default: Anthropic } = await loadSdk();
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const userText =
    `Here is my factory plan as JSON:\n\n${JSON.stringify(context, null, 1)}\n\n` +
    (question ? `My question: ${question}\n\n` : "") +
    "Review it and give your advice in the required JSON format.";

  let message;
  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: userText }],
    });
    message = await stream.finalMessage();
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new Error("The API key was rejected. Check it in the Anthropic Console and try again.");
    if (err instanceof Anthropic.RateLimitError) throw new Error("Rate limited by the Anthropic API. Wait a minute and try again.");
    if (err instanceof Anthropic.APIConnectionError) throw new Error("Could not reach the Anthropic API. Check your connection.");
    if (err instanceof Anthropic.APIError) throw new Error(`Anthropic API error ${err.status ?? ""}: ${err.message}`);
    throw err;
  }
  if (message.stop_reason === "refusal") throw new Error("Claude declined to answer this request.");
  if (message.stop_reason === "max_tokens") throw new Error("The answer was cut off. Try again with fewer targets.");
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Claude's answer could not be read as JSON. Try again.");
  }
}

export const AI_MODEL = MODEL;
