import { solvePlan, defaultRecipeSet, allRecipeSet } from "./planner.js";
import { planLogistics, WORLD, PURITY } from "./logistics.js";
import { MapView, RESOURCE_COLORS, MODE_COLORS, modeName, fmt, drawPlatform } from "./map.js";
import { renderItemIndex, renderItem, renderMachineIndex, renderMachine, itemName } from "./db.js";
import { buildContext, askClaude, AI_MODEL } from "./ai.js";
import { setImages, icon, installFallback, mapImage } from "./icons.js";
import { renderFlow } from "./flow.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STORE = "satismapdesign-v1";
const QUICK = ["Desc_IronPlateReinforced_C", "Desc_ModularFrame_C", "Desc_Rotor_C", "Desc_Motor_C", "Desc_Computer_C", "Desc_ModularFrameHeavy_C", "Desc_Plastic_C", "Desc_MotorLightweight_C"];

let data;
let worldNodes = [];
let map;
let plan = null;
let lg = null;
let aiAdvice = null;
let floor = 0;
let producible = [];

const state = {
  targets: [],
  recipeMode: "standard",
  converter: false,
  alts: [],
  mode: "resources",
  minerTier: 3,
  maxClock: 2.5,
  tech: { truck: true, train: true, drone: true },
  customNodes: [],
  excluded: [],
  hidden: [],
  onlyUsed: false,
  site: null,
  autoSite: true,
  routeOverrides: {},
  rememberKey: false,
  apiKey: "",
  item: null,
  machine: null,
  hintSeen: false,
};

/* ---------- persistence ---------- */
function save() {
  const copy = { ...state };
  if (!state.rememberKey) copy.apiKey = "";
  try { localStorage.setItem(STORE, JSON.stringify(copy)); } catch { /* storage blocked */ }
}
function load() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) || "{}"); } catch { /* ignore */ }
  // Earlier versions kept user and demo nodes in `nodes`; keep the user's own.
  if (Array.isArray(saved.nodes)) {
    saved.customNodes = saved.nodes.filter((n) => !n.demo);
    delete saved.nodes;
  }
  Object.assign(state, saved);
  if (location.hash.startsWith("#plan=")) {
    try {
      const shared = JSON.parse(decodeURIComponent(escape(atob(location.hash.slice(6)))));
      Object.assign(state, shared, { apiKey: state.apiKey, rememberKey: state.rememberKey });
      history.replaceState(null, "", location.pathname);
    } catch { /* bad link */ }
  }
}
function shareLink() {
  const { apiKey, rememberKey, item, machine, hintSeen, ...rest } = state;
  return `${location.origin}${location.pathname}#plan=${btoa(unescape(encodeURIComponent(JSON.stringify(rest))))}`;
}

function allNodes() {
  return [...worldNodes, ...state.customNodes];
}
function plannableNodes() {
  const ex = new Set(state.excluded);
  return allNodes().filter((n) => !ex.has(n.id));
}

/* ---------- boot ---------- */
async function boot() {
  load();
  installFallback();
  try {
    const [d, im, wn] = await Promise.all([
      fetch("data/game-data.json").then((r) => r.json()),
      fetch("data/images.json").then((r) => r.json()).catch(() => ({ images: {} })),
      fetch("data/world-nodes.json").then((r) => r.json()).catch(() => []),
    ]);
    data = d;
    worldNodes = wn;
    setImages(im, data);
  } catch {
    document.querySelector("main").innerHTML = '<p style="padding:24px">Could not load the game data. Serve this folder over HTTP (for example <code>python3 -m http.server</code>) instead of opening the file directly.</p>';
    return;
  }
  producible = Object.keys(data.items)
    .filter((id) => Object.values(data.recipes).some((r) => r.out.some(([o]) => o === id)) || data.resources[id])
    .sort((a, b) => data.items[a].name.localeCompare(data.items[b].name));
  $("#dataver").textContent = `Game data ${data.version}: ${Object.keys(data.items).length} items, ${Object.keys(data.recipes).length} recipes, ${worldNodes.length} nodes and wells`;
  $("#node-res").innerHTML = Object.keys(data.resources).filter((r) => r !== "Desc_Water_C")
    .map((r) => `<option value="${r}">${esc(data.items[r].name)}</option>`).join("");

  map = new MapView($("#map"), { onClick: onMapClick, onHover: onMapHover });
  map.setMapImage(mapImage());

  bindInputs();
  renderQuick();
  renderLegend();
  renderChips();
  renderTargets();
  renderAltList();
  syncInputs();
  renderNodesTab();
  renderSummaryEmpty();
  renderAi();
  updateMap();
  $("#first-hint").hidden = state.hintSeen;
  if (state.targets.length) design({ frame: true });

  renderItemIndex(data, $("#item-index"), "", state.item);
  renderItem(data, $("#item-detail"), state.item || "Desc_ModularFrameHeavy_C");
  renderMachineIndex(data, $("#machine-index"), state.machine);
  renderMachine(data, $("#machine-detail"), state.machine || "Desc_ConstructorMk1_C");
}

/* ---------- inputs ---------- */
function bindInputs() {
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $$(".subtabs button").forEach((b) => b.addEventListener("click", () => showSub(b.dataset.sub)));

  bindPicker();
  $("#add-target").addEventListener("submit", (e) => {
    e.preventDefault();
    const sel = $("#picker-list li[aria-selected='true']");
    const typed = $("#target-item").value.trim().toLowerCase();
    const id = sel?.dataset.id || producible.find((k) => data.items[k].name.toLowerCase() === typed);
    if (!id) { $("#target-item").focus(); showPicker(); return; }
    chooseItem(id);
  });

  $$('input[name="recipes"]').forEach((r) => r.addEventListener("change", () => {
    state.recipeMode = r.value;
    $("#custom-recipes").hidden = r.value !== "custom";
    save();
  }));
  $$('input[name="mode"]').forEach((r) => r.addEventListener("change", () => { state.mode = r.value; save(); }));
  $("#converter").addEventListener("change", (e) => { state.converter = e.target.checked; save(); });
  $("#miner-tier").addEventListener("change", (e) => { state.minerTier = +e.target.value; save(); });
  $("#max-clock").addEventListener("change", (e) => { state.maxClock = +e.target.value; save(); });
  for (const t of ["truck", "train", "drone"]) $(`#tech-${t}`).addEventListener("change", (e) => { state.tech[t] = e.target.checked; save(); });
  $("#alt-filter").addEventListener("input", renderAltList);
  $("#design").addEventListener("click", () => design({ frame: true }));

  $$(".maptools [data-tool]").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));
  $("#zoom-in").addEventListener("click", () => map.zoom(1.4));
  $("#zoom-out").addEventListener("click", () => map.zoom(1 / 1.4));
  $("#zoom-fit").addEventListener("click", () => map.fit());
  $("#layers-btn").addEventListener("click", () => {
    const open = $("#layers").hidden;
    $("#layers").hidden = !open;
    $("#layers-btn").setAttribute("aria-expanded", open);
  });
  $("#only-used").addEventListener("change", (e) => { state.onlyUsed = e.target.checked; save(); updateMap(); });
  $("#import-ok").addEventListener("click", doImport);
  $("#flow-close").addEventListener("click", () => $("#flow-dialog").close());

  $("#item-search").addEventListener("input", (e) => renderItemIndex(data, $("#item-index"), e.target.value, state.item));
  document.addEventListener("click", (e) => {
    const it = e.target.closest("[data-item]");
    if (it && !it.closest(".picker-list")) { showItem(it.dataset.item); return; }
    const m = e.target.closest("[data-machine]");
    if (m) { state.machine = m.dataset.machine; renderMachine(data, $("#machine-detail"), state.machine); renderMachineIndex(data, $("#machine-index"), state.machine); save(); return; }
    const p = e.target.closest("[data-plan-item]");
    if (p) { addTarget(p.dataset.planItem, 10); showView("planner"); }
  });
}

/* Item picker: a searchable list with pictures. */
function bindPicker() {
  const input = $("#target-item");
  const list = $("#picker-list");
  input.addEventListener("input", showPicker);
  input.addEventListener("focus", showPicker);
  input.addEventListener("keydown", (e) => {
    const items = [...list.querySelectorAll("li")];
    let i = items.findIndex((li) => li.getAttribute("aria-selected") === "true");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (list.hidden) showPicker();
      i = e.key === "ArrowDown" ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
      items.forEach((li, j) => li.setAttribute("aria-selected", j === i));
      items[i]?.scrollIntoView({ block: "nearest" });
      if (items[i]) input.setAttribute("aria-activedescendant", items[i].id);
    } else if (e.key === "Escape") {
      hidePicker();
    }
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li");
    if (!li) return;
    e.preventDefault();
    chooseItem(li.dataset.id);
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".picker")) hidePicker(); });
}
function showPicker() {
  const q = $("#target-item").value.trim().toLowerCase();
  const starts = producible.filter((id) => data.items[id].name.toLowerCase().startsWith(q));
  const contains = producible.filter((id) => !starts.includes(id) && data.items[id].name.toLowerCase().includes(q));
  const hits = [...starts, ...contains].slice(0, 60);
  const list = $("#picker-list");
  list.innerHTML = hits.length
    ? hits.map((id, i) => `<li role="option" id="pk-${i}" data-id="${id}" aria-selected="${i === 0 && q ? "true" : "false"}">${icon(id, 30)}<span>${esc(data.items[id].name)}</span><small>${data.resources[id] ? "resource" : ""}</small></li>`).join("")
    : `<li class="empty" aria-disabled="true">No item matches "${esc(q)}"</li>`;
  list.hidden = false;
  $("#target-item").setAttribute("aria-expanded", "true");
}
function hidePicker() {
  $("#picker-list").hidden = true;
  $("#target-item").setAttribute("aria-expanded", "false");
}
function chooseItem(id) {
  const rate = parseFloat($("#target-rate").value);
  addTarget(id, rate > 0 ? rate : 10);
  $("#target-item").value = "";
  hidePicker();
}

function renderQuick() {
  $("#quick").innerHTML = QUICK.filter((id) => data.items[id]).map((id) => `<button type="button" data-quick="${id}" title="Add 10 ${esc(data.items[id].name)} per minute">${icon(id, 22)}${esc(data.items[id].name)}</button>`).join("");
  $$("#quick [data-quick]").forEach((b) => b.addEventListener("click", () => addTarget(b.dataset.quick, 10)));
  $("#quick").hidden = state.targets.length > 0;
}

function syncInputs() {
  $(`input[name="recipes"][value="${state.recipeMode}"]`).checked = true;
  $(`input[name="mode"][value="${state.mode}"]`).checked = true;
  $("#custom-recipes").hidden = state.recipeMode !== "custom";
  $("#converter").checked = state.converter;
  $("#miner-tier").value = state.minerTier;
  $("#max-clock").value = state.maxClock;
  $("#only-used").checked = state.onlyUsed;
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
  if (t) t.rate = Math.round((t.rate + rate) * 100) / 100; else state.targets.push({ item: id, rate });
  save();
  renderTargets();
}

function renderTargets() {
  const el = $("#targets");
  $("#quick").hidden = state.targets.length > 0;
  if (!state.targets.length) {
    el.innerHTML = '<p class="hint-text">Search for an item below or pick a common one to start.</p>';
    return;
  }
  el.innerHTML = state.targets.map((t, i) => `
    <div class="target">
      ${icon(t.item, 40)}
      <span class="name">${esc(itemName(data, t.item))}<small>${data.items[t.item].liquid ? "m³ per minute" : "per minute"}</small></span>
      <span class="stepper">
        <button type="button" data-step="-1" data-i="${i}" aria-label="Less">−</button>
        <input type="number" min="0.1" step="0.1" value="${t.rate}" data-i="${i}" aria-label="${esc(itemName(data, t.item))} per minute">
        <button type="button" data-step="1" data-i="${i}" aria-label="More">+</button>
      </span>
      <button class="remove" data-remove="${i}" aria-label="Remove ${esc(itemName(data, t.item))}">×</button>
    </div>`).join("");
  el.querySelectorAll("input").forEach((inp) => inp.addEventListener("change", () => {
    const v = parseFloat(inp.value);
    if (v > 0) { state.targets[+inp.dataset.i].rate = v; save(); }
  }));
  el.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => {
    const t = state.targets[+b.dataset.i];
    const step = t.rate < 20 ? 1 : t.rate < 100 ? 5 : 10;
    t.rate = Math.max(0.5, Math.round((t.rate + step * +b.dataset.step) * 100) / 100);
    save();
    renderTargets();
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
  $("#alt-list").innerHTML = alts.map(([id, r]) => `<label><input type="checkbox" value="${id}" ${state.alts.includes(id) ? "checked" : ""}>${icon(r.out[0][0], 20)}<span>${esc(r.name)} <small>${esc(r.out.map(([o]) => itemName(data, o)).join(", "))}</small></span></label>`).join("");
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
function design({ frame = false } = {}) {
  if (!state.targets.length) {
    showSub("summary");
    $("#sub-summary").innerHTML = '<p class="warn">Add at least one item to make first.</p>';
    return;
  }
  state.hintSeen = true;
  $("#first-hint").hidden = true;
  const targets = Object.fromEntries(state.targets.map((t) => [t.item, t.rate]));
  const result = solvePlan(data, { targets, recipes: recipeSet(), mode: state.mode });
  if (!result.ok) {
    plan = null; lg = null;
    let msg = "The solver could not find a plan.";
    if (result.status === "unreachable") msg = `${result.unreachable.map((i) => itemName(data, i)).join(", ")} cannot be made with the recipes you allowed. Choose All alternates or allow Converter swaps, then try again.`;
    if (result.status === "infeasible") msg = "These targets need more of some resource than the whole map produces. Lower the rates.";
    showSub("summary");
    $("#sub-summary").innerHTML = `<p class="warn">${esc(msg)}</p>`;
    updateMap();
    return;
  }
  plan = result;
  lg = planLogistics(data, plan, {
    nodes: plannableNodes(),
    site: state.site,
    autoSite: state.autoSite || !state.site,
    minerTier: state.minerTier,
    maxClock: state.maxClock,
    tech: state.tech,
  });
  for (const r of lg.routes) if (state.routeOverrides[r.from] && r.options.some((o) => o.mode === state.routeOverrides[r.from])) r.chosen = state.routeOverrides[r.from];
  if (state.autoSite || !state.site) state.site = lg.site;
  save();
  floor = 0;
  aiAdvice = null;
  map.aiSite = null;
  renderSummary();
  renderFlowTab();
  renderSteps();
  renderTransport();
  renderPlatform();
  renderAi();
  renderNodesTab();
  updateMap();
  if (frame) map.frame([lg.site, ...lg.extraction.map((e) => e.node)], 70);
}

function renderSummaryEmpty() {
  $("#sub-summary").innerHTML = `<p class="empty">Add something to make and press <strong>Design my factory</strong>. You'll get the recipes, machines, power, the factory site on the map and how to move every resource there.</p>`;
}

function renderSummary() {
  const machines = plan.steps.reduce((s, x) => s + x.count, 0);
  const warn = [];
  for (const [r, v] of Object.entries(lg.shortages)) warn.push(`Not enough ${itemName(data, r)} nodes are available: ${fmt(v)}/min short. Include excluded nodes, unlock a better miner or a higher clock, or lower the targets.`);
  const gens = [["Desc_GeneratorCoal_C", 75], ["Desc_GeneratorFuel_C", 250], ["Desc_GeneratorNuclear_C", 2500]]
    .map(([g, mw]) => `<span class="ioi">${icon(g, 22)} ${Math.ceil(lg.power.total / mw)}× ${esc(data.generators[g].name)}</span>`).join(" or ");
  const raw = Object.entries(plan.raw).sort(([, a], [, b]) => b - a);
  const maxRaw = Math.max(...raw.map(([, v]) => v), 1);
  $("#sub-summary").innerHTML = `
    ${warn.map((w) => `<p class="warn">${esc(w)}</p>`).join("")}
    <div class="kpis">
      <div class="kpi"><b>${machines}</b><small>machines</small></div>
      <div class="kpi"><b>${fmt(lg.power.total)}</b><small>MW of power</small></div>
      <div class="kpi"><b>${lg.platform.floors.length}×</b><small>${lg.platform.side} m floor${lg.platform.floors.length > 1 ? "s" : ""}</small></div>
    </div>
    <h3>Makes</h3>
    <div class="outputs">${Object.entries(plan.targets).map(([i, r]) => `<div class="out">${icon(i, 32)}<span><button class="link" data-item="${i}">${esc(itemName(data, i))}</button><br><b>${fmt(r)}</b> ${data.items[i].liquid ? "m³" : ""}/min</span></div>`).join("")}</div>
    <h3>Raw resources</h3>
    ${raw.map(([r, v]) => {
      const nodes = lg.extraction.filter((e) => e.resource === r).length;
      const lim = data.resources[r].limit;
      const where = r === "Desc_Water_C" ? `${lg.water.extractors} water extractor${lg.water.extractors > 1 ? "s" : ""}` : `${nodes} node${nodes === 1 ? "" : "s"}`;
      return `<div class="res-row">${icon(r, 28)}<span>${esc(itemName(data, r))}<br><small class="fine">${where}${lim < 1e12 ? `, ${((v / lim) * 100).toFixed(1)}% of the world` : ""}</small></span>
        <span class="num">${fmt(v)}<small>${data.items[r].liquid ? "m³" : ""}/min</small></span><span class="bar"><i style="width:${(v / maxRaw) * 100}%"></i></span></div>`;
    }).join("")}
    ${Object.keys(plan.byproducts).length ? `<h3>Byproducts to deal with</h3>
      ${Object.entries(plan.byproducts).map(([i, v]) => `<div class="res-row">${icon(i, 28)}<span>${esc(itemName(data, i))}<br><small class="fine">${data.items[i].liquid ? "package, burn or store" : "sink or store"}</small></span><span class="num">${fmt(v)}<small>/min</small></span></div>`).join("")}` : ""}
    <h3>Power</h3>
    <table><tbody>
      <tr><td>Factory machines</td><td class="num">${fmt(lg.power.factory)} MW</td></tr>
      <tr><td>Miners and extractors</td><td class="num">${fmt(lg.power.extraction)} MW</td></tr>
      <tr><td><strong>Total</strong></td><td class="num"><strong>${fmt(lg.power.total)} MW</strong></td></tr>
    </tbody></table>
    <p class="hint-text">Covered by ${gens}.</p>
    <h3>Factory site</h3>
    <p>x ${Math.round(lg.site.x)} m, y ${Math.round(lg.site.y)} m. ${state.autoSite ? "Placed where total hauling is shortest." : "Placed by you."}
    ${state.autoSite ? "" : '<button class="link" id="auto-site">Let the planner place it</button>'}</p>
    <div class="row" style="margin-top:14px">
      <button class="btn" id="copy-link">Copy share link</button>
      <button class="btn" id="export-plan">Download plan (JSON)</button>
    </div>`;
  $("#auto-site")?.addEventListener("click", () => { state.autoSite = true; save(); design({ frame: true }); });
  $("#copy-link").addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText(shareLink()); e.target.textContent = "Link copied"; } catch { e.target.textContent = "Your browser blocked the clipboard"; }
  });
  $("#export-plan").addEventListener("click", () => download("satismapdesign-plan.json", JSON.stringify({ plan: buildContext(data, plan, lg, state) }, null, 2)));
}

function renderFlowTab() {
  const svg = renderFlow(data, plan);
  $("#sub-flow").innerHTML = `<p class="hint-text" style="margin:0 0 10px">Raw resources on the left, your products on the right. Thicker links carry more; dashed links are fluids. Hover a link or box for numbers.</p>
    <p><button class="btn accent" id="flow-open">Open large view</button></p>
    <div class="flowwrap">${svg}</div>`;
  $("#flow-open").addEventListener("click", () => {
    $("#flow-big").innerHTML = svg;
    $("#flow-dialog").showModal();
  });
}

function ioList(list) {
  return list.map((x) => `<span class="ioi">${icon(x.item, 20)}${fmt(x.rate)} ${esc(itemName(data, x.item))}</span>`).join("");
}

function renderSteps() {
  const byType = Object.entries(plan.machinesByType).map(([m, n]) => `<span class="ioi">${icon(m, 22)} ${n}× ${esc(data.machines[m].name)}</span>`).join(" ");
  $("#sub-steps").innerHTML = `<div class="io" style="margin-bottom:12px">${byType}</div>
    ${plan.steps.map((s) => `
    <div class="step">
      ${icon(s.machine, 44)}
      <div>
        <h4>${esc(s.name)} ${s.alt ? '<span class="tag alt">Alternate</span>' : ""}</h4>
        <p class="meta">${s.count}× ${esc(data.machines[s.machine].name)} at ${(s.clock * 100).toFixed(1)}%, ${fmt(s.power)} MW</p>
        <div class="io">${ioList(s.inputs)}<span class="arrow">→</span>${ioList(s.outputs)}</div>
      </div>
    </div>`).join("")}
    <p class="fine">Machines in a group share one clock speed so the total is exact. Rates are per minute.</p>`;
}

function renderTransport() {
  const remote = lg.outposts.filter((o) => !o.onSite);
  const html = lg.outposts.map((o) => {
    const r = lg.routes.find((x) => x.from === o.id);
    const nodes = `<table><thead><tr><th>Node</th><th>Extractor</th><th class="num">Rate</th><th class="num">Clock</th></tr></thead><tbody>
      ${o.extraction.map((e) => `<tr><td><span class="ioi">${icon(e.resource, 20)} ${esc(itemName(data, e.resource))}, ${e.node.purity}</span></td><td>${esc(data.extractors[e.extractor].name)}</td><td class="num">${fmt(e.rate)}</td><td class="num">${Math.round(e.clock * 100)}%</td></tr>`).join("")}</tbody></table>`;
    const items = `<div class="items">${Object.entries(o.items).map(([i, v]) => `<span class="ioi">${icon(i, 22)} ${fmt(v)}/min ${esc(itemName(data, i))}</span>`).join("")}</div>`;
    if (!r) return `<section class="route mode-belt"><h4>${o.id}: next to the factory</h4><p class="why">Belt straight in.</p>${items}${nodes}</section>`;
    const mode = r.chosen || r.best.mode;
    const opt = r.options.find((x) => x.mode === mode);
    return `<section class="route mode-${mode}">
      <h4>${o.id} to the factory: ${modeName(mode)}, ${(r.distance / 1000).toFixed(2)} km</h4>
      <p class="why">${r.chosen && r.chosen !== r.best.mode ? "Your choice." : esc(r.best.reason || "")}</p>
      ${items}
      <p class="what">${esc(opt.detail)}</p>
      ${nodes}
      <table><thead><tr><th>Option</th><th>What it takes</th><th class="num">Effort</th><th></th></tr></thead><tbody>
      ${r.options.map((x) => `<tr><td><span class="ioi"><i style="display:inline-block;width:12px;height:4px;background:${MODE_COLORS[x.mode]};border-radius:2px"></i>${modeName(x.mode)}</span></td><td><small>${esc(x.detail)}</small></td><td class="num">${Math.round(x.effort)}</td><td>${x.mode === mode ? "In use" : `<button class="link" data-route="${o.id}" data-mode="${x.mode}">Use</button>`}</td></tr>`).join("")}
      </tbody></table>
    </section>`;
  }).join("");
  const water = lg.water.extractors ? `<p class="note">Water: ${lg.water.extractors} Water Extractor${lg.water.extractors > 1 ? "s" : ""} (${fmt(lg.water.rate)} m³/min) on the nearest lake or coast, piped in.</p>` : "";
  $("#sub-transport").innerHTML = `${water}${remote.length ? "" : '<p class="note">Every node the plan uses is next to the factory: belts only.</p>'}${html}<p class="fine">Effort is a rough build-cost score for comparing options. Assumptions are in the wiki.</p>`;
  $("#sub-transport").querySelectorAll("[data-route]").forEach((b) => b.addEventListener("click", () => {
    state.routeOverrides[b.dataset.route] = b.dataset.mode;
    lg.routes.find((x) => x.from === b.dataset.route).chosen = b.dataset.mode;
    save(); renderTransport(); updateMap();
  }));
}

function renderPlatform() {
  const p = lg.platform;
  $("#platform-info").innerHTML = `
    <div class="kpis">
      <div class="kpi"><b>${p.floors.length}</b><small>floor${p.floors.length > 1 ? "s" : ""}</small></div>
      <div class="kpi"><b>${p.side} m</b><small>${p.side / 8}×${p.side / 8} foundations</small></div>
      <div class="kpi"><b>${p.foundations}</b><small>foundations</small></div>
    </div>
    <p class="hint-text">Each row is one recipe: machines side by side with a belt corridor (blue) for the input manifold. Feed raw resources in on the bottom floor and send products up. Floors are about ${p.floorHeight} m apart.</p>
    ${p.floors.length > 1 ? `<div class="floorpick" role="group" aria-label="Floor">${p.floors.map((_, i) => `<button class="btn small" data-floor="${i}" aria-pressed="${i === floor}">Floor ${i + 1}</button>`).join("")}</div>` : ""}`;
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
    <textarea id="ai-question" rows="2" style="width:100%;margin:4px 0 10px" placeholder="For example: I only have Mk.4 belts and want to avoid trains"></textarea>
    <button class="primary" id="ask-ai" ${plan ? "" : "disabled"}>Ask Claude to review the plan</button>
    ${plan ? "" : '<p class="hint-text">Design a factory first.</p>'}
    <p class="fine">Your key goes only to the Anthropic API, straight from this page.</p>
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
    ${moved ? '<button class="btn" id="use-ai-site">Move the factory there</button>' : ""}
    ${a.warnings.length ? `<h4>Watch out for</h4><ul>${a.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
    <h4>Build order</h4><ol>${a.build_order.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
    ${a.routes.length ? `<h4>Transport</h4><ul>${a.routes.map((r) => `<li><strong>${esc(r.outpost)}: ${modeName(r.mode)}</strong>. ${esc(r.reason)} ${lg.routes.some((x) => x.from === r.outpost && x.options.some((o) => o.mode === r.mode) && (x.chosen || x.best.mode) !== r.mode) ? `<button class="link" data-ai-route="${esc(r.outpost)}" data-mode="${r.mode}">Use this</button>` : ""}</li>`).join("")}</ul>` : ""}
    ${a.platform_tips.length ? `<h4>Platform tips</h4><ul>${a.platform_tips.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}`;
  $("#use-ai-site")?.addEventListener("click", () => { state.site = { x: a.site.x, y: a.site.y }; state.autoSite = false; save(); design({ frame: true }); });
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
    state.customNodes.push({ id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, resource: $("#node-res").value, purity: $("#node-purity").value, kind: "node", x: Math.round(w.x), y: Math.round(w.y), custom: true });
    save(); renderNodesTab(); updateMap();
    return;
  }
  if (map.tool === "site") {
    state.site = { x: Math.round(w.x), y: Math.round(w.y) };
    state.autoSite = false;
    save();
    if (state.targets.length) design(); else updateMap();
    setTool("select");
    return;
  }
  if (node) { map.selected = node; map.draw(); renderNodesTab(); showSub("nodes"); return; }
  if (siteHit && lg) { showSub("platform"); return; }
  if (map.selected) { map.selected = null; map.draw(); renderNodesTab(); }
}

function nodeKind(n) {
  if (n.custom) return "Custom node";
  return n.kind === "well" ? "Resource well satellite" : data.items[n.resource]?.liquid ? "Oil node" : "Miner node";
}

function onMapHover(w, node, p) {
  const tip = $("#tooltip");
  const inside = w && w.x >= WORLD.minX && w.x <= WORLD.maxX && w.y >= WORLD.minY && w.y <= WORLD.maxY;
  $("#coords").textContent = inside ? `x ${Math.round(w.x)} m, y ${Math.round(w.y)} m` : "";
  if (!node || !p) { tip.hidden = true; tipNode = null; return; }
  if (tipNode !== node) { tipNode = node; fillTip(tip, node); }
  tip.hidden = false;
  const wrap = $(".mapwrap").getBoundingClientRect();
  const x = Math.min(p.x + 16, wrap.width - tip.offsetWidth - 8);
  const y = Math.min(p.y + 16, wrap.height - tip.offsetHeight - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

let tipNode = null;
function fillTip(tip, node) {
  const used = map.used.get(node.id);
  const excluded = state.excluded.includes(node.id);
  tip.innerHTML = `${icon(node.resource, 32, { eager: true })}<b>${esc(itemName(data, node.resource))}, ${node.purity}</b>
    <span>${nodeKind(node)}${node.z !== undefined ? `, height ${node.z} m` : ""}</span>
    ${used ? `<span>Used: ${esc(data.extractors[used.extractor].name)} at ${Math.round(used.clock * 100)}%, ${fmt(used.rate)}/min</span>` : ""}
    ${excluded ? "<span>Excluded from plans</span>" : ""}
    <span>Click to select</span>`;
}

function updateMap() {
  tipNode = null;
  map.nodes = allNodes();
  map.used = new Map((lg?.extraction || []).map((e) => [e.node.id, e]));
  map.excluded = new Set(state.excluded);
  map.hidden = new Set(state.hidden);
  map.onlyUsed = state.onlyUsed;
  map.logistics = lg;
  map.site = state.site;
  map.draw();
}

function renderLegend() {
  $("#legend").innerHTML =
    Object.entries(MODE_COLORS).map(([m, c]) => `<span><i style="border-color:${c}"></i>${modeName(m)}</span>`).join("") +
    `<span><i style="border-color:#ffb547;border-top-width:9px"></i>Factory</span>`;
}

function renderChips() {
  const res = Object.keys(data.resources).filter((r) => r !== "Desc_Water_C");
  $("#res-chips").innerHTML = res.map((r) => `<button class="chip" data-res="${r}" aria-pressed="${!state.hidden.includes(r)}"><i style="width:10px;height:10px;border-radius:50%;background:${RESOURCE_COLORS[r]};display:inline-block;margin-left:4px"></i>${esc(data.items[r].name)}</button>`).join("") +
    `<button class="chip" id="chips-all" aria-pressed="true">Show all</button>`;
  $$("#res-chips [data-res]").forEach((b) => b.addEventListener("click", () => {
    const r = b.dataset.res;
    state.hidden = state.hidden.includes(r) ? state.hidden.filter((x) => x !== r) : [...state.hidden, r];
    b.setAttribute("aria-pressed", !state.hidden.includes(r));
    save(); updateMap();
  }));
  $("#chips-all").addEventListener("click", () => { state.hidden = []; save(); renderChips(); updateMap(); });
}

function renderNodesTab() {
  const el = $("#sub-nodes");
  const sel = map?.selected && allNodes().find((n) => n.id === map.selected.id);
  const counts = {};
  for (const n of worldNodes) {
    const c = (counts[n.resource] ||= { n: 0, ex: 0 });
    c.n++;
    if (state.excluded.includes(n.id)) c.ex++;
  }
  const used = sel && map.used.get(sel.id);
  const excluded = sel && state.excluded.includes(sel.id);
  el.innerHTML = `
    ${sel ? `<div class="node-card">${icon(sel.resource, 48)}<div>
      <h4>${esc(itemName(data, sel.resource))}, ${sel.purity}</h4>
      <p>${nodeKind(sel)} at x ${sel.x} m, y ${sel.y} m${sel.z !== undefined ? `, height ${sel.z} m` : ""}.
      ${used ? `The plan uses it: ${esc(data.extractors[used.extractor].name)} at ${Math.round(used.clock * 100)}%, ${fmt(used.rate)}/min.` : "Not used by the current plan."}</p>
      <div class="row">
        <button class="btn" id="toggle-ex">${excluded ? "Include in plans" : "Exclude from plans"}</button>
        ${sel.custom ? '<button class="btn ghost" id="del-node">Delete node</button>' : ""}
      </div></div></div>` : `<p class="hint-text" style="margin-top:0">Click a node on the map to see it here. Exclude nodes you have already used elsewhere and the planner will pick others.</p>`}
    <h3>World nodes</h3>
    <div class="count-grid">${Object.entries(counts).sort(([a], [b]) => itemName(data, a).localeCompare(itemName(data, b))).map(([r, c]) => `<div>${icon(r, 22)}${esc(itemName(data, r))}<b>${c.n - c.ex}${c.ex ? `/${c.n}` : ""}</b></div>`).join("")}</div>
    <p class="fine">${worldNodes.length} nodes and wells from the game files. Water comes from Water Extractors on any lake, so water nodes are not listed.</p>
    ${state.excluded.length ? `<p><button class="btn" id="clear-ex">Include all ${state.excluded.length} excluded nodes again</button></p>` : ""}
    <h3>Custom nodes (${state.customNodes.length})</h3>
    <p class="hint-text" style="margin-top:0">For modded worlds or testing: add nodes with <em>Add node</em> on the map, or import a list.</p>
    <div class="row" style="margin-top:8px">
      <button class="btn" id="nd-import">Import</button>
      <button class="btn" id="nd-export" ${state.customNodes.length ? "" : "disabled"}>Export</button>
      <button class="btn ghost" id="nd-clear" ${state.customNodes.length ? "" : "disabled"}>Remove all custom nodes</button>
    </div>`;
  $("#toggle-ex")?.addEventListener("click", () => {
    state.excluded = excluded ? state.excluded.filter((x) => x !== sel.id) : [...state.excluded, sel.id];
    save();
    if (plan) design(); else { renderNodesTab(); updateMap(); }
  });
  $("#del-node")?.addEventListener("click", () => {
    state.customNodes = state.customNodes.filter((n) => n.id !== sel.id);
    map.selected = null; save(); renderNodesTab(); updateMap();
  });
  $("#clear-ex")?.addEventListener("click", () => { state.excluded = []; save(); if (plan) design(); else { renderNodesTab(); updateMap(); } });
  $("#nd-import").addEventListener("click", () => { $("#import-error").textContent = ""; $("#import-dialog").showModal(); });
  $("#nd-export").addEventListener("click", () => download("satismapdesign-nodes.json", JSON.stringify(state.customNodes.map(({ id, custom, ...n }) => ({ ...n, resource: itemName(data, n.resource) })), null, 1)));
  $("#nd-clear").addEventListener("click", (e) => {
    if (e.target.dataset.armed !== "1") { e.target.dataset.armed = "1"; e.target.textContent = `Click again to remove ${state.customNodes.length} nodes`; return; }
    state.customNodes = []; map.selected = null; save(); renderNodesTab(); updateMap();
  });
}

/* ---------- import ---------- */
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
    if (!PURITY[purity]) throw new Error(`Row ${i + 1}: purity must be impure, normal or pure.`);
    let x = Number(r.x), y = Number(r.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`Row ${i + 1}: x and y must be numbers.`);
    if (Math.abs(x) > 10000 || Math.abs(y) > 10000) { x /= 100; y /= 100; }
    return { id: `i${Date.now().toString(36)}${i}`, resource, purity, kind: "node", x: Math.round(x), y: Math.round(y), custom: true };
  });
}

function doImport(e) {
  e.preventDefault();
  try {
    const nodes = parseNodes($("#import-text").value, data.resources);
    state.customNodes = [...state.customNodes, ...nodes];
    save(); renderNodesTab(); updateMap();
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
