import { solvePlan, defaultRecipeSet, allRecipeSet } from "./planner.js";
import { planLogistics, demoNodes, WORLD } from "./logistics.js";
import { MapView, RESOURCE_COLORS, MODE_COLORS, modeName, fmt, drawPlatform } from "./map.js";
import { renderItemIndex, renderItem, renderMachineIndex, renderMachine, itemName } from "./db.js";
import { buildContext, askClaude, AI_MODEL } from "./ai.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STORE = "satismapdesign-v1";

let data;
let map;
let plan = null;
let lg = null;
let aiAdvice = null;
let floor = 0;

const state = {
  targets: [],
  recipeMode: "standard",
  converter: false,
  alts: [],
  mode: "resources",
  minerTier: 3,
  maxClock: 2.5,
  tech: { truck: true, train: true, drone: true },
  nodes: [],
  site: null,
  autoSite: true,
  routeOverrides: {},
  rememberKey: false,
  apiKey: "",
  item: null,
  machine: null,
};

/* ---------- persistence ---------- */
function save() {
  const copy = { ...state };
  if (!state.rememberKey) copy.apiKey = "";
  try { localStorage.setItem(STORE, JSON.stringify(copy)); } catch { /* storage full or blocked */ }
}
function load() {
  try { Object.assign(state, JSON.parse(localStorage.getItem(STORE) || "{}")); } catch { /* ignore */ }
  // Shared links carry the plan in the URL hash.
  if (location.hash.startsWith("#plan=")) {
    try {
      const shared = JSON.parse(decodeURIComponent(escape(atob(location.hash.slice(6)))));
      Object.assign(state, shared, { apiKey: state.apiKey, rememberKey: state.rememberKey });
      history.replaceState(null, "", location.pathname);
    } catch { /* bad link */ }
  }
}
function shareLink() {
  const { apiKey, rememberKey, item, machine, ...rest } = state;
  return `${location.origin}${location.pathname}#plan=${btoa(unescape(encodeURIComponent(JSON.stringify(rest))))}`;
}

/* ---------- background image (kept in IndexedDB, can be large) ---------- */
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("satismapdesign", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbSet(k, v) { const db = await idb(); return new Promise((res) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; }); }
async function idbGet(k) { const db = await idb(); return new Promise((res) => { const r = db.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }); }
async function setBackground(blob) {
  if (!blob) { map.background = null; map.draw(); return; }
  const img = new Image();
  img.onload = () => { map.background = img; map.draw(); };
  img.src = URL.createObjectURL(blob);
}

/* ---------- boot ---------- */
async function boot() {
  load();
  try {
    data = await (await fetch("data/game-data.json")).json();
  } catch {
    document.body.innerHTML = '<p style="padding:24px">Could not load game data. Serve this folder over HTTP (for example <code>python3 -m http.server</code>) instead of opening the file directly.</p>';
    return;
  }
  $("#dataver").textContent = `Game data ${data.version}: ${Object.keys(data.items).length} items, ${Object.keys(data.recipes).length} recipes`;
  $("#item-list").innerHTML = Object.entries(data.items)
    .filter(([id]) => Object.values(data.recipes).some((r) => r.out.some(([o]) => o === id)) || data.resources[id])
    .sort(([, a], [, b]) => a.name.localeCompare(b.name))
    .map(([, it]) => `<option value="${esc(it.name)}">`).join("");
  $("#node-res").innerHTML = Object.keys(data.resources).filter((r) => r !== "Desc_Water_C")
    .map((r) => `<option value="${r}">${esc(data.items[r].name)}</option>`).join("");

  map = new MapView($("#map"), { onClick: onMapClick, onHover: onMapHover });
  idbGet("background").then((b) => b && setBackground(b));

  bindInputs();
  renderLegend();
  renderTargets();
  renderAltList();
  syncInputs();
  renderMapData();
  updateMap();
  renderAi();
  if (state.targets.length && state.nodes.length) design();

  // Database views
  renderItemIndex(data, $("#item-index"), "", state.item);
  renderItem(data, $("#item-detail"), state.item || "Desc_ModularFrameHeavy_C");
  renderMachineIndex(data, $("#machine-index"), state.machine);
  renderMachine(data, $("#machine-detail"), state.machine || "Desc_ConstructorMk1_C");
}

/* ---------- inputs ---------- */
function bindInputs() {
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $$(".subtabs button").forEach((b) => b.addEventListener("click", () => showSub(b.dataset.sub)));

  $("#add-target").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("#target-item").value.trim().toLowerCase();
    const id = Object.keys(data.items).find((k) => data.items[k].name.toLowerCase() === name);
    const rate = parseFloat($("#target-rate").value);
    if (!id) { $("#target-item").setCustomValidity("Pick an item from the list"); $("#target-item").reportValidity(); return; }
    $("#target-item").setCustomValidity("");
    addTarget(id, rate > 0 ? rate : 10);
    $("#target-item").value = "";
  });
  $("#target-item").addEventListener("input", () => $("#target-item").setCustomValidity(""));

  $$('input[name="recipes"]').forEach((r) => r.addEventListener("change", () => {
    state.recipeMode = r.value;
    $("#custom-recipes").open = r.value === "custom";
    save();
  }));
  $$('input[name="mode"]').forEach((r) => r.addEventListener("change", () => { state.mode = r.value; save(); }));
  $("#converter").addEventListener("change", (e) => { state.converter = e.target.checked; save(); });
  $("#miner-tier").addEventListener("change", (e) => { state.minerTier = +e.target.value; save(); });
  $("#max-clock").addEventListener("change", (e) => { state.maxClock = +e.target.value; save(); });
  for (const t of ["truck", "train", "drone"]) $(`#tech-${t}`).addEventListener("change", (e) => { state.tech[t] = e.target.checked; save(); });
  $("#alt-filter").addEventListener("input", renderAltList);
  $("#design").addEventListener("click", design);

  $$(".maptools [data-tool]").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));
  $("#zoom-in").addEventListener("click", () => map.zoom(1.4));
  $("#zoom-out").addEventListener("click", () => map.zoom(1 / 1.4));
  $("#zoom-fit").addEventListener("click", () => map.fit());
  $("#load-demo").addEventListener("click", () => { state.nodes = demoNodes(); save(); renderMapData(); updateMap(); });
  $("#open-import").addEventListener("click", openImport);
  $("#import-ok").addEventListener("click", doImport);

  $("#item-search").addEventListener("input", (e) => renderItemIndex(data, $("#item-index"), e.target.value, state.item));
  document.addEventListener("click", (e) => {
    const it = e.target.closest("[data-item]");
    if (it) { showItem(it.dataset.item); return; }
    const m = e.target.closest("[data-machine]");
    if (m) { state.machine = m.dataset.machine; renderMachine(data, $("#machine-detail"), state.machine); renderMachineIndex(data, $("#machine-index"), state.machine); save(); return; }
    const p = e.target.closest("[data-plan-item]");
    if (p) { addTarget(p.dataset.planItem, 10); showView("planner"); }
  });
}

function syncInputs() {
  $(`input[name="recipes"][value="${state.recipeMode}"]`).checked = true;
  $(`input[name="mode"][value="${state.mode}"]`).checked = true;
  $("#custom-recipes").open = state.recipeMode === "custom";
  $("#converter").checked = state.converter;
  $("#miner-tier").value = state.minerTier;
  $("#max-clock").value = state.maxClock;
  for (const t of ["truck", "train", "drone"]) $(`#tech-${t}`).checked = state.tech[t];
}

function showView(v) {
  $$(".tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.view === v));
  $$(".view").forEach((s) => { s.hidden = s.id !== `view-${v}`; });
  if (v === "planner") map.resize();
}
function showSub(s) {
  $$(".subtabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.sub === s));
  $$(".sub").forEach((d) => { d.hidden = d.id !== `sub-${s}`; });
  if (s === "platform" && lg) drawPlatform($("#platform"), data, lg.platform, floor);
}
function showItem(id) {
  state.item = id;
  save();
  showView("items");
  renderItem(data, $("#item-detail"), id);
  renderItemIndex(data, $("#item-index"), $("#item-search").value, id);
  $("#item-detail").scrollTop = 0;
}

function addTarget(id, rate) {
  const t = state.targets.find((x) => x.item === id);
  if (t) t.rate += rate; else state.targets.push({ item: id, rate });
  save();
  renderTargets();
}

function renderTargets() {
  const el = $("#targets");
  if (!state.targets.length) {
    el.innerHTML = '<p class="hint">Nothing yet. Search for an item below, set how many per minute, and add it.</p>';
    return;
  }
  el.innerHTML = state.targets.map((t, i) => `
    <div class="target">
      <span><span class="name">${esc(itemName(data, t.item))}</span></span>
      <label><span class="sr">Per minute</span><input type="number" min="0.1" step="0.1" value="${t.rate}" data-i="${i}" aria-label="${esc(itemName(data, t.item))} per minute"></label>
      <button data-remove="${i}" aria-label="Remove ${esc(itemName(data, t.item))}">×</button>
    </div>`).join("");
  el.querySelectorAll("input").forEach((inp) => inp.addEventListener("change", () => {
    const v = parseFloat(inp.value);
    if (v > 0) { state.targets[+inp.dataset.i].rate = v; save(); }
  }));
  el.querySelectorAll("[data-remove]").forEach((b) => b.addEventListener("click", () => {
    state.targets.splice(+b.dataset.remove, 1);
    save();
    renderTargets();
  }));
}

function renderAltList() {
  const q = $("#alt-filter").value.trim().toLowerCase();
  const alts = Object.entries(data.recipes).filter(([, r]) => r.alt || r.converter)
    .filter(([, r]) => !q || r.name.toLowerCase().includes(q) || r.out.some(([o]) => itemName(data, o).toLowerCase().includes(q)))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
  $("#alt-list").innerHTML = alts.map(([id, r]) => `<label><input type="checkbox" value="${id}" ${state.alts.includes(id) ? "checked" : ""}> ${esc(r.name)} <small>(${esc(r.out.map(([o]) => itemName(data, o)).join(", "))})</small></label>`).join("");
  $("#alt-list").querySelectorAll("input").forEach((c) => c.addEventListener("change", () => {
    state.alts = c.checked ? [...new Set([...state.alts, c.value])] : state.alts.filter((x) => x !== c.value);
    save();
  }));
}

function recipeSet() {
  if (state.recipeMode === "all") return allRecipeSet(data, { converter: state.converter });
  const set = defaultRecipeSet(data);
  if (state.recipeMode === "custom") for (const a of state.alts) set.add(a);
  if (state.converter) for (const [id, r] of Object.entries(data.recipes)) if (r.converter && (state.recipeMode !== "custom" || state.alts.includes(id))) set.add(id);
  return set;
}

/* ---------- design ---------- */
function design() {
  if (!state.targets.length) {
    showSub("summary");
    $("#sub-summary").innerHTML = '<p class="warn">Add at least one item to make first.</p>';
    return;
  }
  const targets = Object.fromEntries(state.targets.map((t) => [t.item, t.rate]));
  const result = solvePlan(data, { targets, recipes: recipeSet(), mode: state.mode });
  if (!result.ok) {
    plan = null; lg = null;
    let msg = "The solver could not find a plan.";
    if (result.status === "unreachable") msg = `${result.unreachable.map((i) => itemName(data, i)).join(", ")} cannot be made with the recipes you allowed. Enable alternates or Converter swaps and try again.`;
    if (result.status === "infeasible") msg = "These targets need more of some resource than the whole map produces. Lower the rates.";
    showSub("summary");
    $("#sub-summary").innerHTML = `<p class="warn">${esc(msg)}</p>`;
    updateMap();
    return;
  }
  plan = result;
  lg = planLogistics(data, plan, {
    nodes: state.nodes,
    site: state.site,
    autoSite: state.autoSite || !state.site,
    minerTier: state.minerTier,
    maxClock: state.maxClock,
    tech: state.tech,
  });
  for (const r of lg.routes) if (state.routeOverrides[r.from] && r.options.some((o) => o.mode === state.routeOverrides[r.from])) r.chosen = state.routeOverrides[r.from];
  if (state.autoSite || !state.site) { state.site = lg.site; save(); }
  floor = 0;
  aiAdvice = null;
  map.aiSite = null;
  renderSummary();
  renderSteps();
  renderTransport();
  renderPlatform();
  renderAi();
  updateMap();
  showSub("summary");
  if (state.nodes.length) map.centerOn(lg.site, Math.max(map.view.scale, 0.12));
}

function renderSummary() {
  const machines = plan.steps.reduce((s, x) => s + x.count, 0);
  const warn = [];
  if (!state.nodes.length) warn.push("No resource nodes on the map yet, so no site or transport could be planned. Add nodes, import them, or load the demo nodes.");
  for (const [r, v] of Object.entries(lg.shortages)) warn.push(`Not enough ${itemName(data, r)} nodes on your map: ${fmt(v)}/min short. Add more ${itemName(data, r)} nodes or unlock a better miner.`);
  const gens = [["Coal-Powered Generator", 75], ["Fuel-Powered Generator", 250], ["Nuclear Power Plant", 2500]]
    .map(([n, mw]) => `${Math.ceil(lg.power.total / mw)}× ${n}`).join(", or ");
  const demo = state.nodes.some((n) => n.demo);
  $("#sub-summary").innerHTML = `
    ${warn.map((w) => `<p class="warn">${esc(w)}</p>`).join("")}
    ${demo ? '<p class="note">You are using demo nodes with made-up positions. Replace them with your own nodes for a real plan.</p>' : ""}
    <div class="stats">
      <div class="stat"><b>${machines}</b><small>machines</small></div>
      <div class="stat"><b>${fmt(lg.power.total)}</b><small>MW total</small></div>
      <div class="stat"><b>${lg.platform.floors.length}</b><small>floor${lg.platform.floors.length > 1 ? "s" : ""} of ${lg.platform.side}×${lg.platform.side} m</small></div>
    </div>
    <h3>Output</h3>
    <table><tbody>${Object.entries(plan.targets).map(([i, r]) => `<tr><td><button class="link" data-item="${i}">${esc(itemName(data, i))}</button></td><td class="num">${fmt(r)}/min</td></tr>`).join("")}</tbody></table>
    <h3>Raw resources</h3>
    <table><thead><tr><th>Resource</th><th class="num">Per min</th><th class="num">Nodes</th><th class="num">% of world</th></tr></thead><tbody>
    ${Object.entries(plan.raw).sort(([, a], [, b]) => b - a).map(([r, v]) => {
      const nodes = lg.extraction.filter((e) => e.resource === r).length;
      const lim = data.resources[r].limit;
      return `<tr><td>${esc(itemName(data, r))}</td><td class="num">${fmt(v)}</td><td class="num">${r === "Desc_Water_C" ? `${lg.water.extractors} extractors` : nodes}</td><td class="num">${lim > 1e12 ? "" : ((v / lim) * 100).toFixed(1) + "%"}</td></tr>`;
    }).join("")}</tbody></table>
    ${Object.keys(plan.byproducts).length ? `<h3>Byproducts to deal with</h3>
      <table><tbody>${Object.entries(plan.byproducts).map(([i, v]) => `<tr><td>${esc(itemName(data, i))}</td><td class="num">${fmt(v)}/min</td><td>${data.items[i].liquid ? "package, burn or store" : "sink or store"}</td></tr>`).join("")}</tbody></table>` : ""}
    <h3>Power</h3>
    <table><tbody>
      <tr><td>Factory machines</td><td class="num">${fmt(lg.power.factory)} MW</td></tr>
      <tr><td>Miners and extractors</td><td class="num">${fmt(lg.power.extraction)} MW</td></tr>
      <tr><td><strong>Total</strong></td><td class="num"><strong>${fmt(lg.power.total)} MW</strong></td></tr>
    </tbody></table>
    <p class="hint">Covered by ${gens}.</p>
    <h3>Site</h3>
    <p>Factory at x ${Math.round(lg.site.x)}, y ${Math.round(lg.site.y)} m. ${state.autoSite ? "Placed where total hauling is shortest." : "Placed by you."}
    ${state.autoSite ? "" : '<button class="link" id="auto-site">Let the planner place it</button>'}</p>
    <div class="row" style="margin-top:12px">
      <button id="copy-link">Copy share link</button>
      <button id="export-plan">Download plan (JSON)</button>
    </div>`;
  $("#auto-site")?.addEventListener("click", () => { state.autoSite = true; save(); design(); });
  $("#copy-link").addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText(shareLink()); e.target.textContent = "Link copied"; } catch { e.target.textContent = "Copy failed: your browser blocked the clipboard"; }
  });
  $("#export-plan").addEventListener("click", () => download("satismapdesign-plan.json", JSON.stringify({ plan: buildContext(data, plan, lg, state), nodes: state.nodes }, null, 2)));
}

function renderSteps() {
  const rows = plan.steps.map((s) => `
    <tr>
      <td><strong>${esc(s.name)}</strong> ${s.alt ? '<span class="tag alt">Alt</span>' : ""}<br>
        <small>${esc(data.machines[s.machine].name)}</small></td>
      <td class="num">${s.count}×<br><small>${(s.clock * 100).toFixed(1)}%</small></td>
      <td><small>${s.inputs.map((i) => `${fmt(i.rate)} ${esc(itemName(data, i.item))}`).join("<br>")}</small></td>
      <td><small>${s.outputs.map((o) => `${fmt(o.rate)} ${esc(itemName(data, o.item))}`).join("<br>")}</small></td>
      <td class="num"><small>${fmt(s.power)} MW</small></td>
    </tr>`).join("");
  const byType = Object.entries(plan.machinesByType).map(([m, n]) => `${n}× ${esc(data.machines[m].name)}`).join(", ");
  $("#sub-steps").innerHTML = `<p class="hint">${byType}. Machines in a group share one clock speed so the total is exact.</p>
    <table><thead><tr><th>Recipe</th><th class="num">Count</th><th>In /min</th><th>Out /min</th><th class="num">Power</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderTransport() {
  if (!lg.outposts.length) { $("#sub-transport").innerHTML = '<p class="empty">Add resource nodes to the map to plan transport.</p>'; return; }
  const html = lg.outposts.map((o) => {
    const r = lg.routes.find((x) => x.from === o.id);
    const nodes = `<table><thead><tr><th>Node</th><th>Extractor</th><th class="num">Rate</th><th class="num">Clock</th></tr></thead><tbody>
      ${o.extraction.map((e) => `<tr><td>${esc(itemName(data, e.resource))} (${e.node.purity})</td><td>${esc(data.extractors[e.extractor].name)}</td><td class="num">${fmt(e.rate)}</td><td class="num">${Math.round(e.clock * 100)}%</td></tr>`).join("")}</tbody></table>`;
    if (!r) return `<section class="route mode-belt"><h4>${o.id}: next to the factory</h4><p class="why">Belt straight into the factory.</p>${nodes}</section>`;
    const mode = r.chosen || r.best.mode;
    const opt = r.options.find((x) => x.mode === mode);
    return `<section class="route mode-${mode}">
      <h4>${o.id} to factory: ${modeName(mode)}, ${(r.distance / 1000).toFixed(2)} km</h4>
      <p class="why">${r.chosen && r.chosen !== r.best.mode ? "Your choice." : esc(r.best.reason || "")}</p>
      <p>${esc(opt.detail)}</p>
      ${nodes}
      <table><thead><tr><th>Option</th><th>What it takes</th><th class="num">Effort</th><th></th></tr></thead><tbody>
      ${r.options.map((x) => `<tr><td>${modeName(x.mode)}</td><td><small>${esc(x.detail)}</small></td><td class="num">${Math.round(x.effort)}</td><td>${x.mode === mode ? "In use" : `<button class="link" data-route="${o.id}" data-mode="${x.mode}">Use</button>`}</td></tr>`).join("")}
      </tbody></table>
    </section>`;
  }).join("");
  const water = lg.water.extractors ? `<p class="note">Water: ${lg.water.extractors} Water Extractor${lg.water.extractors > 1 ? "s" : ""} (${fmt(lg.water.rate)} m³/min) at the nearest lake or coast, piped in.</p>` : "";
  $("#sub-transport").innerHTML = `${water}${html}<p class="fine">Effort is a rough build-cost score for comparing options (materials, stations and vehicles). Assumptions are listed in the wiki.</p>`;
  $("#sub-transport").querySelectorAll("[data-route]").forEach((b) => b.addEventListener("click", () => {
    state.routeOverrides[b.dataset.route] = b.dataset.mode;
    const r = lg.routes.find((x) => x.from === b.dataset.route);
    r.chosen = b.dataset.mode;
    save();
    renderTransport();
    updateMap();
  }));
}

function renderPlatform() {
  const p = lg.platform;
  $("#platform-info").innerHTML = `
    <p>${p.floors.length} floor${p.floors.length > 1 ? "s" : ""} of ${p.side}×${p.side} m (${p.side / 8}×${p.side / 8} foundations), ${p.foundations} foundations in total, about ${p.floorHeight} m between floors.</p>
    <p class="hint">Each row is one recipe: machines side by side with a 6 m belt corridor (blue) for the input manifold. Feed raw resources in on the bottom floor and send products up.</p>
    ${p.floors.length > 1 ? `<div class="floorpick" role="group" aria-label="Floor">${p.floors.map((_, i) => `<button data-floor="${i}" aria-pressed="${i === floor}">Floor ${i + 1}</button>`).join("")}</div>` : ""}`;
  $("#platform-info").querySelectorAll("[data-floor]").forEach((b) => b.addEventListener("click", () => {
    floor = +b.dataset.floor;
    renderPlatform();
  }));
  if (!$("#sub-platform").hidden) drawPlatform($("#platform"), data, p, floor);
}

/* ---------- AI ---------- */
function renderAi() {
  const el = $("#sub-ai");
  el.innerHTML = `
    <p>Claude reviews your plan like a veteran player: site, transport, power, byproducts and build order. It uses your own Anthropic API key and the ${AI_MODEL} model.</p>
    <div class="ai-key">
      <label for="api-key">Anthropic API key</label>
      <input id="api-key" type="password" autocomplete="off" placeholder="sk-ant-..." value="${esc(state.apiKey)}">
      <label class="check"><input type="checkbox" id="remember-key" ${state.rememberKey ? "checked" : ""}> Remember key in this browser</label>
    </div>
    <label for="ai-question">Anything specific? (optional)</label>
    <textarea id="ai-question" rows="2" style="width:100%" placeholder="For example: I only have Mk.4 belts and want to avoid trains"></textarea>
    <button class="primary" id="ask-ai" ${plan ? "" : "disabled"}>Ask Claude to review the plan</button>
    ${plan ? "" : '<p class="hint">Design a factory first.</p>'}
    <p class="fine">Your key goes only to the Anthropic API, straight from this page. Get one in the Anthropic Console.</p>
    <div id="ai-out" class="ai-out" aria-live="polite"></div>`;
  $("#api-key").addEventListener("input", (e) => { state.apiKey = e.target.value.trim(); save(); });
  $("#remember-key").addEventListener("change", (e) => { state.rememberKey = e.target.checked; save(); });
  $("#ask-ai").addEventListener("click", runAi);
  if (aiAdvice) showAdvice(aiAdvice);
}

async function runAi() {
  const out = $("#ai-out");
  if (!state.apiKey) { out.innerHTML = '<p class="warn">Enter your Anthropic API key first.</p>'; return; }
  const btn = $("#ask-ai");
  btn.disabled = true;
  out.innerHTML = '<p><span class="spin"></span>Claude is reviewing your plan. This can take a minute.</p>';
  try {
    aiAdvice = await askClaude(state.apiKey, buildContext(data, plan, lg, state), $("#ai-question").value.trim());
    showAdvice(aiAdvice);
  } catch (err) {
    out.innerHTML = `<p class="warn">${esc(err.message || String(err))}</p>`;
  } finally {
    btn.disabled = false;
  }
}

function showAdvice(a) {
  const out = $("#ai-out");
  const moved = !a.site.keep_current && Number.isFinite(a.site.x) && Number.isFinite(a.site.y);
  map.aiSite = moved ? { x: a.site.x, y: a.site.y } : null;
  map.draw();
  out.innerHTML = `
    <h4>Verdict</h4><p>${esc(a.summary)}</p>
    <h4>Site</h4><p>${moved ? `Suggests x ${Math.round(a.site.x)}, y ${Math.round(a.site.y)} (pink marker on the map). ` : "Keep the current site. "}${esc(a.site.reason)}</p>
    ${moved ? '<button id="use-ai-site">Move the factory there</button>' : ""}
    ${a.warnings.length ? `<h4>Watch out for</h4><ul>${a.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
    <h4>Build order</h4><ol>${a.build_order.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    ${a.routes.length ? `<h4>Transport</h4><ul>${a.routes.map((r) => `<li><strong>${esc(r.outpost)}: ${modeName(r.mode)}</strong>. ${esc(r.reason)} ${lg.routes.some((x) => x.from === r.outpost && x.options.some((o) => o.mode === r.mode) && (x.chosen || x.best.mode) !== r.mode) ? `<button class="link" data-ai-route="${esc(r.outpost)}" data-mode="${r.mode}">Use this</button>` : ""}</li>`).join("")}</ul>` : ""}
    ${a.platform_tips.length ? `<h4>Platform tips</h4><ul>${a.platform_tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}`;
  $("#use-ai-site")?.addEventListener("click", () => { state.site = { x: a.site.x, y: a.site.y }; state.autoSite = false; save(); design(); });
  out.querySelectorAll("[data-ai-route]").forEach((b) => b.addEventListener("click", () => {
    state.routeOverrides[b.dataset.aiRoute] = b.dataset.mode;
    lg.routes.find((x) => x.from === b.dataset.aiRoute).chosen = b.dataset.mode;
    save(); renderTransport(); updateMap(); showAdvice(a);
  }));
}

/* ---------- map ---------- */
function setTool(t) {
  map.tool = t;
  $$(".maptools [data-tool]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tool === t));
  $("#node-opts").hidden = t !== "node";
  $("#map").className = `tool-${t}`;
}

function onMapClick(w, node, siteHit) {
  if (map.tool === "node") {
    if (w.x < WORLD.minX || w.x > WORLD.maxX || w.y < WORLD.minY || w.y > WORLD.maxY) return;
    state.nodes.push({ id: `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, resource: $("#node-res").value, purity: $("#node-purity").value, x: Math.round(w.x), y: Math.round(w.y) });
    save(); renderMapData(); updateMap();
    return;
  }
  if (map.tool === "site") {
    state.site = { x: Math.round(w.x), y: Math.round(w.y) };
    state.autoSite = false;
    save();
    if (plan) design(); else updateMap();
    setTool("select");
    return;
  }
  if (node) { map.selected = node; map.draw(); showSub("map"); renderMapData(); return; }
  if (siteHit && lg) { showSub("platform"); return; }
  map.selected = null; map.draw(); renderMapData();
}

function onMapHover(w, node) {
  const inside = w.x >= WORLD.minX && w.x <= WORLD.maxX && w.y >= WORLD.minY && w.y <= WORLD.maxY;
  $("#coords").textContent = inside ? `x ${Math.round(w.x)} m, y ${Math.round(w.y)} m${node ? `: ${itemName(data, node.resource)} (${node.purity})` : ""}` : "";
}

function updateMap() {
  map.nodes = state.nodes;
  map.logistics = lg;
  map.site = state.site;
  $("#map-empty").hidden = state.nodes.length > 0;
  map.draw();
}

function renderLegend() {
  const res = Object.keys(RESOURCE_COLORS).filter((r) => r !== "Desc_Water_C");
  $("#legend").innerHTML =
    Object.entries(MODE_COLORS).map(([m, c]) => `<span><i style="border-color:${c}"></i>${modeName(m)}</span>`).join("") +
    `<span><i style="border-color:#e0a100;border-top-width:8px"></i>Factory</span>` +
    `<details style="grid-column:1/-1"><summary>Resources</summary><div style="display:grid;grid-template-columns:auto auto;gap:2px 12px;margin-top:4px">${res.map((r) => `<span><i class="dot" style="background:${RESOURCE_COLORS[r]}"></i>${esc(data.items[r].name)}</span>`).join("")}</div><p style="margin:4px 0 0">Bigger dot = purer node.</p></details>`;
}

function renderMapData() {
  const el = $("#sub-map");
  const counts = {};
  for (const n of state.nodes) counts[n.resource] = (counts[n.resource] || 0) + 1;
  const sel = map?.selected && state.nodes.find((n) => n.id === map.selected.id);
  el.innerHTML = `
    ${sel ? `<section class="route"><h4>Selected node</h4>
      <p>${esc(itemName(data, sel.resource))} at x ${sel.x}, y ${sel.y}</p>
      <div class="row"><label>Purity <select id="sel-purity">${["impure", "normal", "pure"].map((p) => `<option ${p === sel.purity ? "selected" : ""}>${p}</option>`).join("")}</select></label>
      <button id="sel-delete">Delete node</button></div></section>` : ""}
    <h3>Resource nodes (${state.nodes.length})</h3>
    ${state.nodes.length ? `<table><tbody>${Object.entries(counts).map(([r, n]) => `<tr><td><i style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${RESOURCE_COLORS[r]};margin-right:6px"></i>${esc(itemName(data, r))}</td><td class="num">${n}</td></tr>`).join("")}</tbody></table>` : '<p class="empty">No nodes yet.</p>'}
    <div class="row" style="margin-top:10px">
      <button id="md-import">Import nodes</button>
      <button id="md-export" ${state.nodes.length ? "" : "disabled"}>Export nodes</button>
      <button id="md-demo">Load demo nodes</button>
      <button id="md-clear" ${state.nodes.length ? "" : "disabled"}>Remove all nodes</button>
    </div>
    <h3>Map background</h3>
    <p class="hint">Use a screenshot of your full in-game map (north up, cropped to the map's edges) so you can click on the real nodes. It is stored only in this browser.</p>
    <div class="row">
      <label class="sr" for="bg-file">Background image</label>
      <input type="file" id="bg-file" accept="image/*">
      <button id="bg-clear">Remove background</button>
    </div>
    <p class="fine">Map coordinates: x ${WORLD.minX} to ${WORLD.maxX} m, y ${WORLD.minY} to ${WORLD.maxY} m.</p>`;
  $("#sel-purity")?.addEventListener("change", (e) => { sel.purity = e.target.value; save(); updateMap(); });
  $("#sel-delete")?.addEventListener("click", () => {
    state.nodes = state.nodes.filter((n) => n.id !== sel.id);
    map.selected = null; save(); renderMapData(); updateMap();
  });
  $("#md-import").addEventListener("click", openImport);
  $("#md-export").addEventListener("click", () => download("satismapdesign-nodes.json", JSON.stringify(state.nodes.map(({ id, demo, ...n }) => ({ ...n, resource: itemName(data, n.resource) })), null, 1)));
  $("#md-demo").addEventListener("click", () => { state.nodes = demoNodes(); save(); renderMapData(); updateMap(); });
  $("#md-clear").addEventListener("click", (e) => {
    // Two clicks instead of confirm(), which sandboxed viewers block.
    if (e.target.dataset.armed !== "1") {
      e.target.dataset.armed = "1";
      e.target.textContent = `Click again to remove ${state.nodes.length} nodes`;
      return;
    }
    state.nodes = []; lg = null; map.selected = null; save(); renderMapData(); updateMap();
  });
  $("#bg-file").addEventListener("change", async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    await idbSet("background", f);
    setBackground(f);
  });
  $("#bg-clear").addEventListener("click", async () => { await idbSet("background", null); setBackground(null); });
}

/* ---------- import ---------- */
function openImport() {
  $("#import-error").textContent = "";
  $("#import-dialog").showModal();
}

const RES_ALIASES = {
  iron: "Desc_OreIron_C", "iron ore": "Desc_OreIron_C", copper: "Desc_OreCopper_C", "copper ore": "Desc_OreCopper_C",
  limestone: "Desc_Stone_C", stone: "Desc_Stone_C", coal: "Desc_Coal_C", caterium: "Desc_OreGold_C", "caterium ore": "Desc_OreGold_C",
  quartz: "Desc_RawQuartz_C", "raw quartz": "Desc_RawQuartz_C", sulfur: "Desc_Sulfur_C", bauxite: "Desc_OreBauxite_C",
  uranium: "Desc_OreUranium_C", oil: "Desc_LiquidOil_C", "crude oil": "Desc_LiquidOil_C", nitrogen: "Desc_NitrogenGas_C",
  "nitrogen gas": "Desc_NitrogenGas_C", sam: "Desc_SAM_C", "sam ore": "Desc_SAM_C",
};

export function parseNodes(text, resources) {
  text = text.trim();
  let rows;
  if (text.startsWith("[") || text.startsWith("{")) {
    const j = JSON.parse(text);
    rows = Array.isArray(j) ? j : j.nodes;
    if (!Array.isArray(rows)) throw new Error("Expected a JSON array of nodes.");
  } else {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const head = lines.shift().split(",").map((h) => h.trim().toLowerCase());
    rows = lines.map((l) => Object.fromEntries(l.split(",").map((v, i) => [head[i], v.trim()])));
  }
  return rows.map((r, i) => {
    const raw = String(r.resource ?? r.type ?? "").trim();
    const resource = resources[raw] ? raw : RES_ALIASES[raw.toLowerCase()];
    if (!resource) throw new Error(`Row ${i + 1}: unknown resource "${raw}".`);
    const purity = String(r.purity ?? "normal").toLowerCase();
    if (!["impure", "normal", "pure"].includes(purity)) throw new Error(`Row ${i + 1}: purity must be impure, normal or pure.`);
    let x = Number(r.x), y = Number(r.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`Row ${i + 1}: x and y must be numbers.`);
    if (Math.abs(x) > 10000 || Math.abs(y) > 10000) { x /= 100; y /= 100; }
    return { id: `i${Date.now().toString(36)}${i}`, resource, purity, x: Math.round(x), y: Math.round(y) };
  });
}

function doImport(e) {
  e.preventDefault();
  try {
    const nodes = parseNodes($("#import-text").value, data.resources);
    state.nodes = $("#import-replace").checked ? nodes : [...state.nodes.filter((n) => !n.demo), ...nodes];
    save(); renderMapData(); updateMap();
    $("#import-dialog").close();
  } catch (err) {
    $("#import-error").textContent = err.message;
  }
}

function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

boot();
