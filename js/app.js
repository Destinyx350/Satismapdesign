import { solvePlan, defaultRecipeSet, allRecipeSet } from "./planner.js";
import { planLogistics, WORLD, PURITY } from "./logistics.js";
import { MapView, RESOURCE_COLORS, MODE_COLORS, modeName, fmt } from "./map.js";
import { DESIGNERS, planBlueprints, placementPlan, toBlueprint, writeBlueprintFiles, blueprintName, zip } from "./blueprint.js";
import { drawPlacement, drawModule, drawStation } from "./bpview.js";
import { planWorldMining, stationVariants, WORLD_CENTRE } from "./worldmine.js";
import { buildStation } from "./blueprint.js";
import { renderItemIndex, renderItem, renderMachineIndex, renderMachine, itemName } from "./db.js";
import { buildContext, askClaude, AI_MODEL } from "./ai.js";
import { setImages, icon, installFallback, mapImage, buildingId } from "./icons.js";
import { buildGuide, guideText, LOGI } from "./buildplan.js";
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
  factoryName: "HQ",
  designer: "mk3",
  planMode: "factory",
  world: { train: true, drone: true, hubMode: "best", hubName: "HUB", hub: null },
};
let worldPlan = null;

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
    fetch("data/blueprint-templates.json").then((r) => r.json()).then((t) => { T = t; if (plan) { computeBlueprints(); renderPlatform(); updateMap(); } if (worldPlan) { worldBp = null; renderWorld(); } }).catch(() => {});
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
  $("#design").addEventListener("click", () => (state.planMode === "world" ? planWorld() : design({ frame: true })));
  $$('input[name="planmode"]').forEach((r) => r.addEventListener("change", () => setPlanMode(r.value)));
  $("#vehicles-only").addEventListener("change", (e) => { state.tech.vehiclesOnly = e.target.checked; save(); });
  for (const m of ["train", "drone"]) $(`#w-${m}`).addEventListener("change", (e) => {
    state.world[m] = e.target.checked;
    if (!state.world.train && !state.world.drone) { state.world[m === "train" ? "drone" : "train"] = true; $(`#w-${m === "train" ? "drone" : "train"}`).checked = true; }
    save();
  });
  $$('input[name="hubmode"]').forEach((r) => r.addEventListener("change", () => {
    state.world.hubMode = r.value;
    syncHubHint();
    if (r.value === "custom") setTool("site");
    save();
  }));
  $("#hub-name").addEventListener("change", (e) => { state.world.hubName = e.target.value.trim() || "HUB"; save(); if (worldPlan) planWorld(); });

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
  $("#vehicles-only").checked = !!state.tech.vehiclesOnly;
  $(`input[name="planmode"][value="${state.planMode}"]`).checked = true;
  $("#w-train").checked = state.world.train;
  $("#w-drone").checked = state.world.drone;
  $(`input[name="hubmode"][value="${state.world.hubMode}"]`).checked = true;
  $("#hub-name").value = state.world.hubName;
  syncHubHint();
  setPlanMode(state.planMode, true);
}

function syncHubHint() {
  const t = { best: "The point with the shortest total haul for everything.", middle: "The middle of the map.", custom: state.world.hub ? `At x ${state.world.hub.x}, y ${state.world.hub.y}. Use Place hub on the map to move it.` : "Choose Place hub on the map and click where you want it." };
  $("#hub-hint").textContent = t[state.world.hubMode];
}

/* ---------- planner mode: factory or world mining ---------- */
function setPlanMode(mode, quiet = false) {
  state.planMode = mode;
  const world = mode === "world";
  document.body.classList.toggle("world", world);
  $("#world-inputs").hidden = !world;
  $("#factory-inputs").hidden = world;
  $("#design").textContent = world ? "Plan world mining" : "Design my factory";
  $('[data-tool="site"]').textContent = world ? "Place hub" : "Place factory";
  const show = world ? ["world", "nodes"] : ["summary", "flow", "steps", "transport", "platform", "ai", "nodes"];
  $$(".subtabs button").forEach((b) => { b.hidden = !show.includes(b.dataset.sub); });
  $("#design-card").hidden = true;
  if (!quiet) save();
  showSub(world ? "world" : "summary");
  updateMap();
}

function hubPoint() {
  if (state.world.hubMode === "middle") return WORLD_CENTRE;
  if (state.world.hubMode === "custom") return state.world.hub;
  return null;
}

function planWorld() {
  if (state.world.hubMode === "custom" && !state.world.hub) {
    showSub("world");
    $("#sub-world").innerHTML = '<p class="warn">Place the hub first: choose Place hub on the map and click where you want it.</p>';
    setTool("site");
    return;
  }
  state.hintSeen = true;
  $("#first-hint").hidden = true;
  worldPlan = planWorldMining(data, plannableNodes(), {
    modes: { train: state.world.train, drone: state.world.drone },
    hub: hubPoint(),
    minerTier: state.minerTier,
    maxClock: state.maxClock,
    hubName: state.world.hubName,
  });
  worldBp = null;
  renderWorld();
  showSub("world");
  updateMap();
  map.frame([worldPlan.hub, ...worldPlan.outposts], 40);
  map.onReveal = null;
  map.playReveal(3200);
}

let worldBp = null; // station variants with built blueprints
function worldVariants() {
  if (!worldBp && T && worldPlan) {
    worldBp = stationVariants(worldPlan).map((v) => ({ ...v, st: buildStation(T, v.platforms) }));
    // make every file name unique
    const seen = new Map();
    for (const v of worldBp) {
      const base = stationName(v);
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      v.fileName = n > 1 ? `${base} v${n}` : base;
    }
  }
  return worldBp || [];
}

function stationName(v) {
  if (v.fileName) return v.fileName;
  // One character per platform in order: belt Mk for freight, L for fluid.
  const seq = v.platforms.map((p) => (p.fluid ? "L" : beltMarkOf(p.rate))).join("");
  return blueprintName(state.world.hubName, `${v.load ? "Load" : "Unload"} ${seq}`, 0, 1);
}
function beltMarkOf(rate) { return rate <= 60 ? 1 : rate <= 120 ? 2 : rate <= 270 ? 3 : rate <= 480 ? 4 : rate <= 780 ? 5 : 6; }

function renderWorld() {
  const w = worldPlan;
  const el = $("#sub-world");
  if (!w) { el.innerHTML = '<p class="empty">Press <strong>Plan world mining</strong>.</p>'; return; }
  const c = w.counts;
  const res = Object.entries(w.resources).sort(([, a], [, b]) => b - a);
  const maxR = Math.max(...res.map(([, v]) => v));
  const variants = worldVariants();
  el.innerHTML = `
    <div class="kpis">
      <div class="kpi"><b>${c.nodes}</b><small>nodes mined</small></div>
      <div class="kpi"><b>${c.outposts}</b><small>outposts</small></div>
      <div class="kpi"><b>${(w.network.doubleTrack / 1000).toFixed(1)} km</b><small>railway (double track)</small></div>
      <div class="kpi"><b>${c.trains}</b><small>trains (${c.locomotives} locomotives)</small></div>
      <div class="kpi"><b>${c.freightCars + c.fluidCars}</b><small>freight cars (${c.fluidCars} for fluids)</small></div>
      <div class="kpi"><b>${c.drones}</b><small>drones (${c.dronePorts} ports)</small></div>
    </div>
    <h3>Arriving at ${esc(w.hubName)}</h3>
    ${res.map(([r, v]) => `<div class="res-row">${icon(r, 28)}<span>${esc(itemName(data, r))}</span><span class="num">${fmt(v)}<small>${data.items[r].liquid ? "m³" : ""}/min</small></span><span class="bar"><i style="width:${(v / maxR) * 100}%"></i></span></div>`).join("")}
    <h3>What to build</h3>
    <table class="wtable"><tbody>
      <tr><td>Train stations</td><td class="num">${c.trainStations} (${c.hubStations} at ${esc(w.hubName)})</td></tr>
      <tr><td>Freight platforms</td><td class="num">${c.platforms - c.fluidPlatforms}</td></tr>
      <tr><td>Fluid freight platforms</td><td class="num">${c.fluidPlatforms}</td></tr>
      <tr><td>Railway, double track</td><td class="num">${fmt(w.network.doubleTrack)} m</td></tr>
      <tr><td>Electric locomotives</td><td class="num">${c.locomotives}</td></tr>
      <tr><td>Freight cars</td><td class="num">${c.freightCars + c.fluidCars}</td></tr>
      <tr><td>Drone ports</td><td class="num">${c.dronePorts}</td></tr>
      <tr><td>Drones</td><td class="num">${c.drones}</td></tr>
      <tr><td>Miners and extractors</td><td class="num">${c.nodes}</td></tr>
    </tbody></table>
    <p class="fine">Trains run on a shared network: a spanning tree from the hub to every train outpost (${fmt(w.network.trackLength)} m of route, laid as double track so trains pass both ways). Each train has a locomotive at each end. Stations are sized for one train (up to 8 cars); routes that need more run several trains that take turns.</p>
    <h3>Station blueprints</h3>
    ${T ? (variants.length ? `<p class="hint-text" style="margin-top:0">${variants.length} different station layouts cover all ${c.trainStations} stations. Each has the Train Station, its platforms (set to Load or Unload) with their track, and an Industrial Storage Container belted to every freight platform.</p>
      <p><button class="btn accent small" id="w-bp-all">Download all ${variants.length} station blueprints</button></p>
      <p class="copy-msg" id="bp-msg" role="status"></p>
      ${variants.slice(0, 12).map((v, i) => `<figure class="stfig"><canvas class="stprev" data-v="${i}"></canvas><figcaption><b>${esc(stationName(v))}</b><br>${v.platforms.length} platforms, ${Math.ceil(v.st.size.x / 100)}×${Math.ceil(v.st.size.y / 100)} m${v.st.oversized ? " (bigger than any designer)" : ""}. Use for: ${v.uses.slice(0, 4).map((u) => esc(u.name)).join(", ")}${v.uses.length > 4 ? ` and ${v.uses.length - 4} more` : ""}.</figcaption></figure>`).join("")}
      ${variants.length > 12 ? `<p class="fine">${variants.length - 12} more layouts are in the download.</p>` : ""}` : "<p class=\"empty\">No train stations: drones only.</p>") : '<p class="warn">Blueprint data could not be loaded.</p>'}
    <h3>Outposts (${w.outposts.length})</h3>
    ${w.outposts.map((o) => `<details class="outpost ${o.mode}"><summary>${Object.keys(o.items).map((i) => icon(i, 20)).join("")}<b>${o.id}</b> ${esc(o.label)}<small>${o.mode === "train" ? `Train, ${(o.railPath / 1000).toFixed(1)} km` : `Drone, ${(o.direct / 1000).toFixed(1)} km`}</small></summary>
      <p>${esc(o.reason)} ${Object.entries(o.items).map(([i, v]) => `${fmt(v)}${data.items[i].liquid ? " m³" : ""}/min ${esc(itemName(data, i))}`).join(", ")} from ${o.extraction.length} node${o.extraction.length > 1 ? "s" : ""}.</p>
      ${o.mode === "train"
        ? `<p>Station "${esc(o.names.load)}" with ${o.platforms.length} platform${o.platforms.length > 1 ? "s" : ""} (${o.platforms.map((p) => `${shortName2(p.res)}${p.fluid ? " fluid" : ""}`).join(", ")}). At ${esc(w.hubName)}: "${esc(o.names.unload)}". ${o.trains} train${o.trains > 1 ? "s" : ""} named "${esc(o.names.train)}", each locomotive + ${o.platforms.length} cars + locomotive; round trip about ${Math.round(o.trip)} s.</p>`
        : `<p>${o.drones} drone${o.drones > 1 ? "s" : ""}: port "${esc(o.names.load)} n" here and "${esc(o.names.unload)} n" at ${esc(w.hubName)}; round trip about ${Math.round(o.trip)} s${o.packaged ? "; fluids travel packaged" : ""}. Feed Batteries into the outpost ports.</p>`}
    </details>`).join("")}`;
  $("#w-bp-all")?.addEventListener("click", (e) => downloadStations(e.target));
  if (!$("#sub-world").hidden) drawWorldCanvases();
}
function shortName2(r) { return itemName(data, r).replace(/ Ore$/, ""); }
function drawWorldCanvases() {
  const v = worldVariants();
  $$(".stprev").forEach((c) => drawStation(c, v[+c.dataset.v].st));
}
async function downloadStations(btn, list = null, zipName = null) {
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Building…";
  try {
    const { Parser } = await import("./vendor/satisfactory-file-parser.mjs");
    const items = list || worldVariants().map((v) => ({ name: stationName(v), st: v.st, desc: `Satismapdesign station: ${v.load ? "loading" : "unloading"}, ${v.platforms.length} platforms. Use for ${v.uses.map((u) => u.name).join(", ")}. Name the station in game; connect power and the track ends.` }));
    const files = [];
    for (const it of items) {
      const out = writeBlueprintFiles(Parser, toBlueprint(T, it.st, it.name, it.desc));
      files.push({ name: `${it.name}.sbp`, data: out.sbp }, { name: `${it.name}.sbpcfg`, data: out.sbpcfg });
    }
    const blob = new Blob([zip(files)], { type: "application/zip" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = zipName || `${state.world.hubName} station blueprints.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
    btn.textContent = "Downloaded";
  } catch (err) {
    btn.textContent = "Failed";
    const m = $("#bp-msg"); if (m) m.textContent = `Could not build the blueprints: ${err.message}`;
  } finally {
    setTimeout(() => { btn.textContent = label; btn.disabled = false; }, 1600);
  }
}

function showView(v) {
  $$(".tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.view === v));
  $$(".view").forEach((s) => { s.hidden = s.id !== `view-${v}`; });
  if (v === "planner") map.resize();
}
function showSub(s) {
  $$(".subtabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.sub === s));
  $$(".sub").forEach((d) => { d.hidden = d.id !== `sub-${s}`; });
  if (s === "platform" && lg) drawBpCanvases();
  if (s === "world" && worldPlan) drawWorldCanvases();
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
  openRoute = null;
  aiAdvice = null;
  map.aiSite = null;
  computeBlueprints();
  renderSummary();
  renderFlowTab();
  renderSteps();
  renderTransport();
  renderPlatform();
  renderAi();
  renderNodesTab();
  updateMap();
  if (frame) map.frame([lg.site, ...lg.extraction.map((e) => e.node)], 70);
  showDesignCard();
  map.playReveal();
}

/* The design checklist that fills in while the map animates. */
function showDesignCard(instant = false) {
  const card = $("#design-card");
  if (instant && card.hidden) return;
  const machines = plan.steps.reduce((s, x) => s + x.count, 0);
  const modes = {};
  for (const r of lg.routes) { const m = r.chosen || r.best.mode; modes[m] = (modes[m] || 0) + 1; }
  const modeText = Object.entries(modes).map(([m, n]) => `${n} ${modeName(m).toLowerCase()}${n > 1 ? "s" : ""}`).join(", ") || "belts only";
  const stations = guide ? guide.names.filter((n) => /Station|Drone Port/.test(n.kind)).length : 0;
  const modules = bp ? bp.bps.filter((b) => b.ok).reduce((s, b) => s + b.counts.length, 0) : 0;
  const steps = [
    [0.02, `${plan.steps.length} recipes chosen, ${machines} machines, ${fmt(lg.power.total)} MW`],
    [0.22, `${lg.extraction.length} nodes picked in ${lg.outposts.length} outpost${lg.outposts.length === 1 ? "" : "s"}`],
    [0.5, `${lg.routes.length} route${lg.routes.length === 1 ? "" : "s"} planned: ${modeText}`],
    [0.8, `Factory placed: ${bp ? `${bp.placement.floors.length} floor${bp.placement.floors.length > 1 ? "s" : ""} of ${bp.placement.side} m, ${modules} blueprint modules` : `${lg.platform.side} m platform`}`],
    [0.95, stations ? `${stations} station${stations === 1 ? "" : "s"} and ports named` : "No stations needed: everything arrives by belt or pipe"],
  ];
  card.innerHTML = `<header><b>Factory design</b><button class="remove" id="design-card-close" aria-label="Close">×</button></header>
    <ul>${steps.map(([at, t]) => `<li data-at="${at}">${esc(t)}</li>`).join("")}</ul>
    <div class="row"><button class="btn small" data-goto="platform">Blueprints</button><button class="btn small" data-goto="transport">Logistics</button></div>`;
  card.hidden = false;
  $("#design-card-close").addEventListener("click", () => { card.hidden = true; });
  card.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => showSub(b.dataset.goto)));
  map.onReveal = (p) => card.querySelectorAll("li").forEach((li) => li.classList.toggle("done", p >= +li.dataset.at));
  if (instant) map.onReveal(1);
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
      <div class="kpi"><b>${(bp?.placement || lg.platform).floors.length}×</b><small>${(bp?.placement || lg.platform).side} m floor${(bp?.placement || lg.platform).floors.length > 1 ? "s" : ""}</small></div>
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

/* ---------- logistics ---------- */
let guide = null;
let logiView = "overview";

function renderTransport() {
  guide = buildGuide(data, plan, lg, { name: state.factoryName || "HQ", nodes: allNodes() });
  const el = $("#sub-transport");
  const views = [["overview", "Overview"], ["routes", "Routes"], ["factory", "Factory belts"], ["materials", "Materials"], ["names", "Names"]];
  el.innerHTML = `
    <div class="logi-head">
      <label for="factory-name">Factory name</label>
      <input id="factory-name" maxlength="16" value="${esc(state.factoryName || "HQ")}" title="Used in every station and container name">
      <button class="btn small" id="copy-names">Copy names</button>
      <button class="btn small" id="copy-guide">Copy guide</button>
      <button class="btn small" id="dl-guide">Download</button>
    </div>
    <p class="copy-msg" id="copy-msg" role="status"></p>
    <div class="seg seg5" role="tablist" aria-label="Logistics views">${views.map(([k, l]) => `<label><input type="radio" name="logi-view" value="${k}" ${k === logiView ? "checked" : ""}><span>${l}</span></label>`).join("")}</div>
    <div id="logi-body"></div>`;
  $("#factory-name").addEventListener("change", (e) => { state.factoryName = e.target.value.trim() || "HQ"; save(); renderTransport(); });
  $$('input[name="logi-view"]').forEach((r) => r.addEventListener("change", () => { logiView = r.value; renderLogiBody(); }));
  $("#copy-names").addEventListener("click", () => copyText(guide.names.map((n) => `${n.kind}: ${n.name}`).join("\n"), "All names copied."));
  $("#copy-guide").addEventListener("click", () => copyText(guideText(data, guide), "Build guide copied."));
  $("#dl-guide").addEventListener("click", () => download(`${guide.name}-logistics-guide.txt`, guideText(data, guide), "text/plain"));
  renderLogiBody();
}

async function copyText(text, ok) {
  const msg = $("#copy-msg");
  try { await navigator.clipboard.writeText(text); msg.textContent = ok; } catch { msg.textContent = "Your browser blocked the clipboard. Use Download instead."; }
  setTimeout(() => { if (msg.textContent === ok) msg.textContent = ""; }, 2500);
}

function modeDot(m) {
  return `<i class="mode-dot" style="background:${MODE_COLORS[m] || "#888"}"></i>`;
}

function billRows(list) {
  return list.map((b) => `<tr><td><span class="ioi">${icon(buildingId(b.name), 26)} ${esc(b.name)}</span>${b.note ? `<br><small class="fine">${esc(b.note)}</small>` : ""}</td><td class="num"><b>${Math.round(b.qty).toLocaleString("en-US")}</b>${b.unit ? ` ${b.unit}` : ""}</td></tr>`).join("");
}

function renderLogiBody() {
  const body = $("#logi-body");
  const g = guide;
  const q = (n) => g.bill.filter((b) => b.name.startsWith(n)).reduce((s, b) => s + b.qty, 0);
  if (logiView === "overview") {
    const stations = q("Train Station") + q("Truck Station") + q("Drone Port");
    body.innerHTML = `
      <div class="kpis kpis4">
        <div class="kpi"><b>${stations}</b><small>stations and ports</small></div>
        <div class="kpi"><b>${q("Industrial Storage") + q("Storage Container")}</b><small>storage containers</small></div>
        <div class="kpi"><b>${q("Industrial Fluid Buffer") + q("Fluid Buffer")}</b><small>fluid buffers</small></div>
        <div class="kpi"><b>${q("Pipeline Pump")}</b><small>pipeline pumps</small></div>
        <div class="kpi"><b>${(q("Conveyor Belt") / 1000).toFixed(1)} km</b><small>of belts</small></div>
        <div class="kpi"><b>${(q("Pipeline Mk") / 1000).toFixed(1)} km</b><small>of pipes</small></div>
      </div>
      <h3>Routes</h3>
      ${g.routes.map((r) => `<button class="route-row" data-open-route="${r.id}">
        ${modeDot(r.onSite ? "belt" : r.mode)}<b>Outpost ${r.id}</b>
        <span class="route-items">${Object.keys(r.items).map((i) => icon(i, 22)).join("")}</span>
        <span>${r.onSite ? "Next to the factory" : `${modeName(r.mode)}, ${(r.distance / 1000).toFixed(2)} km`}</span>
        <small>${r.onSite ? "" : `${r.rise >= 0 ? "+" : ""}${r.rise} m`}</small>
      </button>`).join("")}
      ${g.water ? `<div class="route-row static">${icon("Desc_Water_C", 22)}<b>Water</b><span>${g.water.extractors} Water Extractor${g.water.extractors > 1 ? "s" : ""}, ${fmt(g.water.rate)} m³/min, ${g.water.lines}× Pipeline Mk.2</span></div>` : ""}
      <h3>How the names work</h3>
      <p class="hint-text" style="margin-top:0">Outposts are lettered <b>A</b>, <b>B</b>, <b>C</b> and so on, nearest first. Loading ends are named after the outpost (<i>B Copper Load</i>); the factory ends start with <b>${esc(g.name)}</b> (<i>${esc(g.name)} B Copper Unload</i>), so they sort together in the train timetable and on the map. Containers are <i>${esc(g.name)} Copper Buffer</i>. Change the factory name above to rename everything.</p>
      <p class="fine">Lengths include ${Math.round((LOGI.terrain - 1) * 100)}% extra for terrain. Heights come from the node data; the factory ground is taken as ${Math.round(g.siteZ)} m.</p>`;
    body.querySelectorAll("[data-open-route]").forEach((b) => b.addEventListener("click", () => { logiView = "routes"; openRoute = b.dataset.openRoute; renderTransport(); }));
  } else if (logiView === "routes") {
    body.innerHTML = g.routes.map((r) => {
      const lr = lg.routes.find((x) => x.from === r.id);
      const opts = lr ? `<h5>Other ways to move it</h5><table><thead><tr><th>Option</th><th>What it takes</th><th class="num">Effort</th><th></th></tr></thead><tbody>
        ${lr.options.map((x) => `<tr><td><span class="ioi">${modeDot(x.mode)}${modeName(x.mode)}</span></td><td><small>${esc(x.detail)}</small></td><td class="num">${Math.round(x.effort)}</td><td>${x.mode === r.mode ? "In use" : `<button class="link" data-route="${r.id}" data-mode="${x.mode}">Use</button>`}</td></tr>`).join("")}
        </tbody></table>` : "";
      return `<details class="routecard mode-${r.onSite ? "belt" : r.mode}" ${openRoute === r.id || (!openRoute && r === g.routes[0]) ? "open" : ""} id="route-${r.id}">
        <summary>${modeDot(r.onSite ? "belt" : r.mode)}<b>Outpost ${r.id}</b> ${esc(r.label.replace(/\+/g, ", "))}<span class="spacer"></span><small>${r.onSite ? "next to the factory" : `${modeName(r.mode)}, ${(r.distance / 1000).toFixed(2)} km, ${r.rise >= 0 ? "+" : ""}${r.rise} m`}</small></summary>
        ${lr && !lr.chosen ? `<p class="why">${esc(lr.best.reason || "")}</p>` : lr ? '<p class="why">Your choice.</p>' : ""}
        <div class="items">${Object.entries(r.items).map(([i, v]) => `<span class="ioi">${icon(i, 24)} ${fmt(v)}${data.items[i].liquid ? " m³" : ""}/min ${esc(itemName(data, i))}</span>`).join("")}</div>
        ${r.names.length ? `<h5>Names</h5><div class="names">${r.names.map((n) => `<button class="name-chip" data-copy="${esc(n.name)}" title="Copy">${icon(buildingId(n.kind === "Storage" ? "Industrial Storage Container" : n.kind === "Fluid Buffer" ? "Fluid Buffer" : n.kind === "Train" ? "Electric Locomotive" : n.kind), 22)}<span><small>${esc(n.kind)}${n.where ? `, at ${esc(n.where)}` : ""}</small>${esc(n.name)}</span></button>`).join("")}</div>` : ""}
        <h5>Build it</h5>
        <ol class="build-steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
        <h5>Parts for this route</h5>
        <table class="bill"><tbody>${billRows(r.parts.list())}</tbody></table>
        ${opts}
      </details>`;
    }).join("") + (g.water ? `<details class="routecard mode-pipe"><summary>${icon("Desc_Water_C", 22)}<b>Water</b><span class="spacer"></span><small>${fmt(g.water.rate)} m³/min</small></summary>
      <ol class="build-steps">
        <li>Build ${g.water.extractors} Water Extractor${g.water.extractors > 1 ? "s" : ""} on the nearest lake or coast (120 m³/min each at 100%).</li>
        <li>Connect them to ${g.water.lines}× Pipeline Mk.2 (600 m³/min each) running to the factory.</li>
        <li>${g.water.pumps.count ? `Water lies lower than the factory: add ${g.water.pumps.count} Pipeline Pump Mk.${g.water.pumps.mk} per pipe, right after the extractors and then every ${g.water.pumps.mk === 1 ? LOGI.pumpMk1 : LOGI.pumpMk2} m of height.` : "No pumps needed if the water is level with the factory."}</li>
        <li>End in an Industrial Fluid Buffer named "${esc(g.name)} Water Buffer", then pipe into the fluid manifold.</li>
      </ol></details>` : "");
    body.querySelectorAll("[data-route]").forEach((b) => b.addEventListener("click", () => {
      state.routeOverrides[b.dataset.route] = b.dataset.mode;
      lg.routes.find((x) => x.from === b.dataset.route).chosen = b.dataset.mode;
      openRoute = b.dataset.route;
      save(); renderTransport(); updateMap(); showDesignCard(true);
    }));
    body.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => copyText(b.dataset.copy, `Copied "${b.dataset.copy}".`)));
    if (openRoute) $(`#route-${openRoute}`)?.scrollIntoView({ block: "start" });
  } else if (logiView === "factory") {
    const f = g.factory;
    const byFloor = {};
    for (const row of f.rows) (byFloor[row.floor] ||= []).push(row);
    const line = (x, kind) => `<tr><td><span class="ioi">${icon(x.item, 22)} ${esc(itemName(data, x.item))}</span></td><td class="num">${fmt(x.rate)}</td>
      <td><span class="ioi">${icon(buildingId(x.fluid ? `Pipeline ${x.tier}` : `Conveyor Belt ${x.tier}`), 20)} ${x.lines > 1 ? `${x.lines}× ` : ""}${x.fluid ? "Pipe" : "Belt"} ${x.tier}</span></td>
      <td>${kind === "in" ? (x.fluid ? (x.pumps.count ? `${x.pumps.count}× Pump Mk.${x.pumps.mk}` : "pipe manifold") : `${x.splitters} splitter${x.splitters === 1 ? "" : "s"}${x.lifts ? `, ${x.lifts} lift${x.lifts > 1 ? "s" : ""} from floor ${x.fromFloors.join("/")}` : ""}`) : (x.fluid ? "pipe out" : `${x.mergers} merger${x.mergers === 1 ? "" : "s"}`)}</td></tr>`;
    body.innerHTML = `<p class="hint-text" style="margin-top:0">Every row is a manifold: the input belt runs past the machines with a splitter in front of each one except the last, and a merger collects each machine's output. Lifts carry items between floors (${LOGI.floorHeight} m apart).</p>` +
      Object.entries(byFloor).map(([fl, rows]) => `<h3>Floor ${fl}</h3>${rows.map((row) => `
        <section class="frow">
          <header>${icon(row.step.machine, 30)}<b>${esc(row.step.name)}</b><small>${row.step.count}× ${esc(data.machines[row.step.machine].name)} at ${Math.round(row.step.clock * 100)}%</small></header>
          <table><thead><tr><th>In</th><th class="num">/min</th><th>Line</th><th>Fittings</th></tr></thead><tbody>${row.inputs.map((x) => line(x, "in")).join("")}</tbody>
          <thead><tr><th>Out</th><th class="num">/min</th><th>Line</th><th>Fittings</th></tr></thead><tbody>${row.outputs.map((x) => line(x, "out")).join("")}</tbody></table>
        </section>`).join("")}`).join("") +
      `<h3>Products</h3>${f.products.map((p) => `<div class="route-row static">${icon(p.item, 22)}<b>${esc(itemName(data, p.item))}</b><span>${fmt(p.rate)}/min on ${p.lines > 1 ? `${p.lines}× ` : ""}${p.fluid ? "Pipe" : "Belt"} ${p.tier} into an ${p.fluid ? "Industrial Fluid Buffer" : "Industrial Storage Container"} named "${esc(g.name)} ${esc(itemName(data, p.item))} Output"</span></div>`).join("")}`;
  } else if (logiView === "materials") {
    body.innerHTML = `<table class="bill"><thead><tr><th>Building</th><th class="num">Amount</th></tr></thead><tbody>${billRows(g.bill)}</tbody></table>
      <p class="fine">Belt and pipe lengths are estimates: route length plus ${Math.round((LOGI.terrain - 1) * 100)}% for terrain, about 30 m from each extractor, and each factory row's length plus 16 m. Conveyor lifts are listed as Mk.1; build them at the same tier as their belt.</p>`;
  } else {
    const groups = {};
    for (const n of g.names) (groups[n.kind] ||= []).push(n);
    body.innerHTML = Object.entries(groups).map(([k, list]) => `<h3>${esc(k)}${list.length > 1 ? "s" : ""}</h3>
      <div class="names">${list.map((n) => `<button class="name-chip" data-copy="${esc(n.name)}" title="Copy">${icon(buildingId(k === "Storage" ? "Industrial Storage Container" : k === "Train" ? "Electric Locomotive" : k), 22)}<span><small>${n.where ? `at ${esc(n.where)}` : "train"}${n.route ? `, ${esc(n.route)}` : ""}</small>${esc(n.name)}</span></button>`).join("")}</div>`).join("") +
      '<p class="fine">Click a name to copy it, then paste it when you name the building in game.</p>';
    body.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => copyText(b.dataset.copy, `Copied "${b.dataset.copy}".`)));
  }
}
let openRoute = null;

/* ---------- blueprints ---------- */
let T = null;            // blueprint templates
let bp = null;           // { bps, placement, designer }
let bpHighlight = null;

function computeBlueprints() {
  bp = null;
  if (!T || !plan) return;
  const designer = state.designer || "mk3";
  try {
    const bps = planBlueprints(data, T, plan, designer);
    bp = { bps, placement: placementPlan(data, bps), designer };
  } catch (err) {
    console.error(err);
  }
}

function bpName(b, v) {
  return blueprintName(state.factoryName || "HQ", `${b.step.name} ${v.n}x`, 0, 1);
}

function bpDescription(b, v) {
  const m = data.machines[b.step.machine].name;
  return `Satismapdesign module: ${v.n}x ${m} making ${b.step.name} at ${Math.round(b.step.clock * 100)}%. ` +
    `Inputs enter on the west edge, products leave on the east edge. Place ${v.times} of these side by side and join each belt line with a 2 m belt. ` +
    `Connect power to the free slot on the first or last power pole.`;
}

async function blueprintFiles(list) {
  const { Parser } = await import("./vendor/satisfactory-file-parser.mjs");
  const files = [];
  for (const [b, v] of list) {
    const name = bpName(b, v);
    const out = writeBlueprintFiles(Parser, toBlueprint(T, v.mod, name, bpDescription(b, v)));
    files.push({ name: `${name}.sbp`, data: out.sbp }, { name: `${name}.sbpcfg`, data: out.sbpcfg });
  }
  return files;
}

async function downloadBlueprints(list, zipName, btn, stations = []) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Building…";
  try {
    const files = await blueprintFiles(list);
    if (stations.length) {
      const { Parser } = await import("./vendor/satisfactory-file-parser.mjs");
      for (const it of stations) {
        const out = writeBlueprintFiles(Parser, toBlueprint(T, it.st, it.name, it.desc));
        files.push({ name: `${it.name}.sbp`, data: out.sbp }, { name: `${it.name}.sbpcfg`, data: out.sbpcfg });
      }
    }
    const blob = new Blob([zip(files)], { type: "application/zip" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = zipName;
    a.click();
    URL.revokeObjectURL(a.href);
    btn.textContent = "Downloaded";
  } catch (err) {
    btn.textContent = "Failed";
    $("#bp-msg").textContent = `Could not build the blueprints: ${err.message}`;
  } finally {
    setTimeout(() => { btn.textContent = label; btn.disabled = false; }, 1600);
  }
}

function renderPlatform() {
  const el = $("#platform-info");
  if (!T) { el.innerHTML = '<p class="warn">Blueprint data could not be loaded.</p>'; return; }
  if (!bp) computeBlueprints();
  if (!bp) { el.innerHTML = '<p class="empty">Design a factory first.</p>'; return; }
  const { bps, placement } = bp;
  const ok = bps.filter((b) => b.ok);
  const files = ok.reduce((s, b) => s + b.variants.length, 0);
  const modules = ok.reduce((s, b) => s + b.counts.length, 0);
  const machinesBp = ok.reduce((s, b) => s + b.step.count, 0);
  const machinesAll = bps.reduce((s, b) => s + b.step.count, 0);
  const D = DESIGNERS[bp.designer];
  if (floor >= placement.floors.length) floor = 0;
  el.innerHTML = `
    <div class="logi-head">
      <label for="designer">Designer</label>
      <select id="designer">${Object.entries(DESIGNERS).map(([k, d]) => `<option value="${k}" ${k === bp.designer ? "selected" : ""}>${d.name.replace("Blueprint Designer ", "")} (${d.size / 100} m)</option>`).join("")}</select>
      <button class="btn accent small" id="bp-all" ${files ? "" : "disabled"}>Download all (${files} blueprint${files === 1 ? "" : "s"})</button>
    </div>
    <p class="copy-msg" id="bp-msg" role="status"></p>
    <div class="kpis">
      <div class="kpi"><b>${modules}</b><small>modules to place</small></div>
      <div class="kpi"><b>${machinesBp}/${machinesAll}</b><small>machines in blueprints</small></div>
      <div class="kpi"><b>${placement.floors.length}×${placement.side} m</b><small>${placement.foundations} foundations</small></div>
    </div>
    <h3>Placement plan</h3>
    <p class="hint-text" style="margin-top:0">Lay ${placement.floors.length > 1 ? `${placement.floors.length} floors of ` : ""}${placement.side / 8}×${placement.side / 8} foundations (8 m each) and place the modules exactly as drawn: one row per recipe, west edge to the left. Amber modules are blueprints; grey ones are built by hand. Blue marks where the input belts enter, green where products leave.</p>
    ${placement.floors.length > 1 ? `<div class="floorpick" role="group" aria-label="Floor">${placement.floors.map((_, i) => `<button class="btn small" data-floor="${i}" aria-pressed="${i === floor}">Floor ${i + 1}</button>`).join("")}</div>` : ""}
    <canvas id="placement" aria-label="Placement plan for floor ${floor + 1}"></canvas>
    <h3>Modules</h3>
    ${bps.map((b, i) => `
      <section class="bprow ${b.ok ? "" : "manual"}" data-recipe="${b.step.recipe}">
        <header>${icon(b.step.machine, 30)}<div><b>${esc(b.step.name)}</b><small>${b.step.count}× ${esc(data.machines[b.step.machine].name)} at ${Math.round(b.step.clock * 100)}%</small></div>
          ${b.ok ? `<button class="btn small" data-bp="${i}">Download</button>` : ""}</header>
        ${b.ok ? `<p class="hint-text" style="margin:2px 0 6px">${b.counts.length} module${b.counts.length > 1 ? "s" : ""}: ${b.variants.map((v) => `${v.times}× the ${v.n}-machine blueprint`).join(", ")}.</p>
          <div class="bpvariants">${b.variants.map((v, j) => `<figure><canvas class="bpprev" data-row="${i}" data-var="${j}"></canvas>
            <figcaption><b>${esc(bpName(b, v))}</b><br>${Math.ceil(v.mod.size.x / 100)}×${Math.ceil(v.mod.size.y / 100)} m, ${v.mod.counts.Build_ConveyorAttachmentSplitter_C || 0} splitters, ${v.mod.counts.Build_ConveyorAttachmentMerger_C || 0} mergers, ${Object.entries(v.mod.counts).filter(([k]) => k.startsWith("Build_ConveyorBelt")).reduce((s, [, n]) => s + n, 0)} belts, ${v.mod.counts.Build_PowerPoleMk2_C || 0} poles. Place ${v.times}×.</figcaption></figure>`).join("")}</div>`
          : `<p class="hint-text" style="margin:2px 0 0">${esc(b.reason)}</p>`}
      </section>`).join("")}
    ${trainStationsHtml()}
    <h3>Use them in game</h3>
    <ol class="build-steps">
      <li>Unzip the download into <code>%LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames\\blueprints\\&lt;your session name&gt;\\</code> (on Steam Deck or Linux, the same path inside the game's Proton prefix).</li>
      <li>Restart the game or reload the save. The blueprints appear under Blueprints in the build menu (Q).</li>
      <li>Lay the foundation floor shown above, then place each module on it facing the same way: west edge left, as in the plan.</li>
      <li>Join neighbouring modules with a 2 m belt on every belt line, and wire the first or last power pole of each module to your grid.</li>
      <li>Feed each row's west input belts from the storage buffers named in the Logistics tab; send the east output belts to the next row or to product storage.</li>
    </ol>
    <p class="fine">Blueprints are written in the game's 1.0 format, which later versions also load. They contain machines with recipes and clock speeds set, splitters, mergers, belts, Power Pole Mk.2s and power lines; no foundations, so they snap onto your floor. Generated files are not checked in game by this site: if one fails to load, please report it.</p>`;
  $("#designer").addEventListener("change", (e) => { state.designer = e.target.value; save(); computeBlueprints(); renderPlatform(); updateMap(); });
  $("#bp-all").addEventListener("click", (e) => downloadBlueprints(ok.flatMap((b) => b.variants.map((v) => [b, v])), `${state.factoryName || "HQ"} blueprints.zip`, e.target, factoryStations()));
  el.querySelectorAll("[data-bp]").forEach((btn) => btn.addEventListener("click", () => {
    const b = bps[+btn.dataset.bp];
    downloadBlueprints(b.variants.map((v) => [b, v]), `${state.factoryName || "HQ"} ${b.step.name} blueprints.zip`, btn);
  }));
  el.querySelectorAll("[data-floor]").forEach((b) => b.addEventListener("click", () => { floor = +b.dataset.floor; renderPlatform(); }));
  el.querySelectorAll("[data-st-route]").forEach((btn) => btn.addEventListener("click", () => {
    const list = factoryStations().filter((x) => x.route === btn.dataset.stRoute);
    downloadStations(btn, list, `${state.factoryName || "HQ"} ${btn.dataset.stRoute} station blueprints.zip`);
  }));
  el.querySelectorAll(".bprow").forEach((sec) => {
    sec.addEventListener("mouseenter", () => { bpHighlight = sec.dataset.recipe; drawPlacement($("#placement"), data, placement, floor, bpHighlight); });
    sec.addEventListener("mouseleave", () => { bpHighlight = null; drawPlacement($("#placement"), data, placement, floor); });
  });
  if (!$("#sub-platform").hidden) drawBpCanvases();
}

/** Station blueprints for every train route of the factory plan. */
let stationCache = null;
function factoryStations() {
  if (!T || !guide) return [];
  const key = JSON.stringify(guide.routes.filter((r) => r.mode === "train").map((r) => [r.id, r.platforms?.map((p) => [p.fluid, Math.round(p.rate)])]));
  if (stationCache?.key === key) return stationCache.list;
  const list = [];
  for (const r of guide.routes.filter((x) => x.mode === "train" && x.platforms)) {
    const names = r.names.filter((n) => n.kind === "Train Station").map((n) => n.name);
    for (const load of [true, false]) {
      const st = buildStation(T, r.platforms.map((p) => ({ fluid: p.fluid, load, rate: p.rate })));
      const name = blueprintName("", names[load ? 0 : 1] || `${r.id} ${load ? "Load" : "Unload"}`, 0, 1);
      list.push({ route: r.id, load, st, name, desc: `Satismapdesign station "${names[load ? 0 : 1]}": ${r.platforms.length} platform(s), set to ${load ? "Load" : "Unload"}. Name the station in game; connect power and the track ends.` });
    }
  }
  stationCache = { key, list };
  return list;
}

function trainStationsHtml() {
  const list = factoryStations();
  if (!list.length) return "";
  const routes = [...new Set(list.map((x) => x.route))];
  return `<h3>Train stations</h3>
    <p class="hint-text" style="margin-top:0">Every train route gets two station blueprints: Train Station, freight platforms (set to Load at the outpost, Unload at ${esc(state.factoryName || "HQ")}) with their track, and an Industrial Storage Container belted to each freight platform. Drone ports and truck stations aren't blueprinted: place them by hand.</p>
    ${routes.map((id) => {
      const two = list.filter((x) => x.route === id);
      return `<section class="bprow"><header>${icon("bld:Train Station", 30)}<div><b>Outpost ${id}</b><small>${two[0].st.platforms} platform${two[0].st.platforms > 1 ? "s" : ""} at each end</small></div><button class="btn small" data-st-route="${id}">Download</button></header>
        <div class="bpvariants">${two.map((x, i) => `<figure><canvas class="stprev2" data-route="${id}" data-i="${i}"></canvas><figcaption><b>${esc(x.name)}</b><br>${Math.ceil(x.st.size.x / 100)}×${Math.ceil(x.st.size.y / 100)} m${x.st.oversized ? ", bigger than any designer" : ""}${x.st.notes.length ? `. ${esc(x.st.notes.join(" "))}` : ""}</figcaption></figure>`).join("")}</div></section>`;
    }).join("")}`;
}

function drawBpCanvases() {
  if (!bp) return;
  const sl = factoryStations();
  $$(".stprev2").forEach((c) => { const x = sl.filter((y) => y.route === c.dataset.route)[+c.dataset.i]; if (x) drawStation(c, x.st); });
  drawPlacement($("#placement"), data, bp.placement, floor, bpHighlight);
  $$(".bpprev").forEach((c) => drawModule(c, data, bp.bps[+c.dataset.row].variants[+c.dataset.var].mod));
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
  if (map.tool === "site" && state.planMode === "world") {
    state.world.hub = { x: Math.round(w.x), y: Math.round(w.y) };
    state.world.hubMode = "custom";
    $('input[name="hubmode"][value="custom"]').checked = true;
    syncHubHint();
    save();
    setTool("select");
    planWorld();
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
  const worldOn = state.planMode === "world" && worldPlan;
  map.world = worldOn ? worldPlan : null;
  map.used = new Map(((worldOn ? worldPlan.extraction : lg?.extraction) || []).map((e) => [e.node.id, e]));
  map.excluded = new Set(state.excluded);
  map.hidden = new Set(state.hidden);
  map.onlyUsed = state.onlyUsed;
  map.logistics = lg;
  map.site = state.site;
  map.placement = bp?.placement || null;
  map.guide = lg ? guide : null;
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

function download(name, text, type = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

boot();
