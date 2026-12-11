import { solvePlan, defaultRecipeSet, allRecipeSet } from "./planner.js";
import { planLogistics, nodeCapacity, WORLD, PURITY } from "./logistics.js";
import { MapView, RESOURCE_COLORS, MODE_COLORS, modeName, fmt } from "./map.js";
import { DESIGNERS, planBlueprints, placementPlan, toBlueprint, writeBlueprintFiles, blueprintName, zip } from "./blueprint.js";
import { drawPlacement, drawModule, drawStation } from "./bpview.js";
import { planWorldMining, stationVariants, selectWorldNodes, WORLD_CENTRE } from "./worldmine.js";
import { buildStation } from "./blueprint.js";
import { renderItemIndex, renderItem, renderMachineIndex, renderMachine, itemName } from "./db.js";
import { buildContext, askClaude, AI_MODEL } from "./ai.js";
import { setImages, icon, installFallback, mapImage, buildingId, galleryHtml, iconUrl } from "./icons.js";
import { buildGuide, guideText, billCost, LOGI } from "./buildplan.js";
import { renderFlow } from "./flow.js";
import { unlocksFromSchematics } from "./savefile.js";
import { decodeTerrain, elevationGrid, routePath, nearestWater } from "./terrain.js";
import { planPower, POWER_TYPES } from "./power.js";
import { viewBlueprint, readBlueprint } from "./bpviewer.js";
import { factoryProgress, worldProgress } from "./progress.js";
import { currentStage, ratesFor, missingUnlocks, suggestMilestones } from "./stages.js";
import { railScale, drawLine, drawJunction, drawStation as drawRailStation, legDirections } from "./railview.js";
import { RAIL, trainLength } from "./rail.js";
import { kitPieces, layoutPiece, buildPiece, designerFor, pieceFileName, KIT_DEFAULTS } from "./railkit.js";
import { drawIso, drawTop, drawSection } from "./kitview.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const STORE = "satismapdesign-v1";
const REPO = "https://github.com/Destinyx350/Satismapdesign";
const QUICK = ["Desc_IronPlateReinforced_C", "Desc_ModularFrame_C", "Desc_Rotor_C", "Desc_Motor_C", "Desc_Computer_C", "Desc_ModularFrameHeavy_C", "Desc_Plastic_C", "Desc_MotorLightweight_C"];

let data;
let worldNodes = [];
let map;
let plan = null;
let lg = null;
let pw = null;          // the active factory's power plant, see js/power.js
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
  world: { train: true, drone: true, hubMode: "best", hubName: "HUB", hub: null, sel: { mode: "filter", resources: null, purities: null, off: [], on: [] } },
  mapOpts: { layer: "map", grid: true, labels: true, icons: true, animate: true, trackColours: "direction" },
  saveOpts: { avoidUsed: true, show: true },
  power: { type: "coal" }, // power plant for the active factory: coal, fuel, turbofuel, nuclear or none
  stage: { phase: null, hours: 4 }, // game-stage planner: phase to plan (null: from the save) and hours to deliver in
  source: "nodes",        // the active factory's raw resources: "nodes" or "hub" (a world-mining hub)
  factories: [],          // every factory; the active one is mirrored in the fields above
  active: 0,
};
const FACTORY_FIELDS = ["targets", "site", "autoSite", "routeOverrides", "factoryName", "source"];
const FACTORY_COLOURS = ["#ffb547", "#4cd08a", "#e056c9", "#3ec1d3", "#f28c28", "#c9a0ff", "#ff8fa3", "#9ad14f"];
let others = []; // plans of the factories that are not being edited: { i, name, colour, plan, lg }
const SAVE_STORE = "satismapdesign-save-v1";
let terrain = null;     // { grid, elev } for routing railways and roads over the ground
let stages = null;      // Space Elevator phases and milestones, see js/stages.js
let saveSummary = null; // summary of the player's own save, see js/savefile.js
let schematicTable = null;
const WORLD_DEFAULT = JSON.parse(JSON.stringify(state.world));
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
  fixWorldState();
  if (location.hash.startsWith("#plan=")) {
    try {
      const shared = JSON.parse(decodeURIComponent(escape(atob(location.hash.slice(6)))));
      Object.assign(state, shared, { apiKey: state.apiKey, rememberKey: state.rememberKey });
      history.replaceState(null, "", location.pathname);
      fixWorldState();
    } catch { /* bad link */ }
  }
}
/** A link that opens a new GitHub discussion with fields filled in. */
function discussionUrl(category, title, fields = {}) {
  const q = new URLSearchParams({ category, title });
  for (const [k, v] of Object.entries(fields)) if (v) q.set(k, v);
  return `${REPO}/discussions/new?${q.toString()}`;
}

/** Share the current plan in Discussions (Show and tell). */
function shareDiscussionUrl() {
  let link = shareLink();
  if (link.length > 5000) link = ""; // too long for a URL: paste it by hand
  let title, design;
  if (state.planMode === "world" && worldPlan) {
    const c = worldPlan.counts;
    title = `World mining: ${c.nodes} nodes to ${worldPlan.hubName}`;
    design = [`${c.nodes} nodes in ${c.outposts} outposts, by ${[state.world.train && "train", state.world.drone && "drone"].filter(Boolean).join(" and ")}.`,
      `Arriving: ${Object.entries(worldPlan.resources).map(([r, v]) => `${fmt(v)}/min ${itemName(data, r)}`).join(", ")}.`,
      `${c.trains} trains, ${c.freightCars + c.fluidCars} freight cars, ${c.drones} drones, ${(worldPlan.network.doubleTrack / 1000).toFixed(1)} km of track${worldPlan.network.rail ? `, ${worldPlan.network.rail.pathSignals} path and ${worldPlan.network.rail.blockSignals} block signals` : ""}.`].join("\n");
  } else if (plan && lg) {
    const machines = plan.steps.reduce((a, x) => a + x.count, 0);
    title = `Factory: ${Object.entries(plan.targets).map(([i, r]) => `${fmt(r)} ${itemName(data, i)}/min`).join(", ")}`;
    design = [`Makes ${Object.entries(plan.targets).map(([i, r]) => `${fmt(r)}/min ${itemName(data, i)}`).join(", ")}.`,
      `${machines} machines, ${fmt(lg.power.total)} MW, ${lg.routes.length} routes (${[...new Set(lg.routes.map((r) => modeName(r.chosen || r.best.mode)))].join(", ") || "all on site"}).`,
      `Site x ${Math.round(lg.site.x)}, y ${Math.round(lg.site.y)} m. Game data ${data.version}.`].join("\n");
  } else return discussionUrl("show-and-tell", "Factory: ");
  return discussionUrl("show-and-tell", title, { link, design, body: `${link ? `Plan: ${link}\n\n` : ""}${design}` });
}

function fixWorldState() {
  state.world = { ...JSON.parse(JSON.stringify(WORLD_DEFAULT)), ...(state.world || {}) };
  state.world.sel = { ...WORLD_DEFAULT.sel, ...(state.world.sel || {}) };
  state.mapOpts = { layer: "map", grid: true, labels: true, icons: true, animate: true, trackColours: "direction", ...(state.mapOpts || {}) };
  state.saveOpts = { avoidUsed: true, show: true, ...(state.saveOpts || {}) };
  state.power = { type: "coal", ...(state.power || {}) };
  state.stage = { phase: null, hours: 4, ...(state.stage || {}) };
  if (!Array.isArray(state.factories) || !state.factories.length) {
    state.factories = [Object.fromEntries(FACTORY_FIELDS.map((k) => [k, JSON.parse(JSON.stringify(state[k] ?? null))]))];
    state.active = 0;
  }
  state.active = Math.min(Math.max(0, state.active | 0), state.factories.length - 1);
  if (!state.source) state.source = "nodes";
}

function shareLink() {
  const { apiKey, rememberKey, item, machine, hintSeen, ...rest } = state;
  return `${location.origin}${location.pathname}#plan=${btoa(unescape(encodeURIComponent(JSON.stringify(rest))))}`;
}

function allNodes() {
  return [...worldNodes, ...state.customNodes];
}
function saveUsedIds() {
  return saveSummary && state.saveOpts.avoidUsed ? saveSummary.used.map((u) => u.id) : [];
}
function plannableNodes() {
  const ex = new Set([...state.excluded, ...saveUsedIds()]);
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
    fetch("data/stages.json").then((r) => r.json()).then((st) => { stages = st; renderStage(); }).catch(() => {});
    fetch("data/terrain.json").then((r) => r.json()).then((tj) => {
      const grid = decodeTerrain(tj);
      terrain = { grid, elev: elevationGrid(grid, worldNodes) };
      if (worldPlan) planWorld(true);
      else if (lg) { routeLogistics(); updateMap(); }
    }).catch(() => {});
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

  map = new MapView($("#map"), { onClick: onMapClick, onHover: onMapHover, onBox: onMapBox, onView: placePopup });
  map.setMapImage(mapImage());
  bindMapStyle();
  bindSearch();
  bindSave();
  bindFactoryBar();
  if (new URLSearchParams(location.search).has("debug")) window.smd = { map, state, get lg() { return lg; }, get worldPlan() { return worldPlan; } };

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
  setPane("plan");
  $$(".phonenav [data-pane]").forEach((b) => b.addEventListener("click", () => setPane(b.dataset.pane)));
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
  $("#hub-name").addEventListener("change", (e) => { state.world.hubName = e.target.value.trim() || "HUB"; save(); if (worldPlan) planWorld(true); });
  bindWorldSel();

  $$(".maptools [data-tool]").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));
  $("#zoom-in").addEventListener("click", () => map.zoom(1.6, undefined, undefined, true));
  $("#zoom-out").addEventListener("click", () => map.zoom(1 / 1.6, undefined, undefined, true));
  $("#zoom-fit").addEventListener("click", () => map.fit());
  $("#measure-clear").addEventListener("click", () => { map.measure = []; map.draw(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && popHit && !e.target.closest("input, textarea, dialog")) closePopup(); });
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
  renderWorldSel();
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

function planWorld(quiet = false) {
  if (state.world.hubMode === "custom" && !state.world.hub) {
    showSub("world");
    $("#sub-world").innerHTML = '<p class="warn">Place the hub first: choose Place hub on the map and click where you want it.</p>';
    setTool("site");
    return;
  }
  state.hintSeen = true;
  $("#first-hint").hidden = true;
  const picked = worldNodesPicked();
  if (!picked.length) {
    worldPlan = null; worldBp = null;
    showSub("world");
    $("#sub-world").innerHTML = '<p class="warn">No nodes are chosen. Tick at least one resource, or pick nodes on the map.</p>';
    updateMap();
    return;
  }
  worldPlan = planWorldMining(data, picked, {
    terrain,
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
  if (quiet) return;
  if (isPhone()) { setPane("map"); map.resize(); }
  map.frame([worldPlan.hub, ...worldPlan.outposts], isPhone() ? 20 : 40);
  map.onReveal = null;
  map.playReveal(3200);
}

/* ---------- world mining: which nodes ---------- */
const FLUID_RES = ["Desc_LiquidOil_C", "Desc_NitrogenGas_C"];
function mineableResources() {
  return Object.keys(data.resources).filter((r) => r !== "Desc_Water_C" && worldNodes.some((n) => n.resource === r));
}
function worldNodesPicked() {
  return selectWorldNodes(plannableNodes(), state.world.sel);
}
function worldPickedSet() {
  return new Set(worldNodesPicked().map((n) => n.id));
}
/** Add or skip one node in world mining. */
function toggleWorldNode(node, want = null) {
  const sel = state.world.sel;
  const inNow = worldPickedSet().has(node.id);
  const on = want ?? !inNow;
  if (on === inNow) return;
  if (sel.mode === "pick") sel.on = on ? [...sel.on, node.id] : sel.on.filter((x) => x !== node.id);
  else if (on) {
    sel.off = sel.off.filter((x) => x !== node.id);
    // a node of an unticked resource or purity: tick it back on by moving to "pick" would surprise; add the filters instead
    if (sel.resources && !sel.resources.includes(node.resource)) {
      sel.resources = [...sel.resources, node.resource];
      sel.off = [...new Set([...sel.off, ...allNodes().filter((n) => n.resource === node.resource && n.id !== node.id).map((n) => n.id)])];
    }
    if (sel.purities && !sel.purities.includes(node.purity)) {
      sel.purities = [...sel.purities, node.purity];
      sel.off = [...new Set([...sel.off, ...allNodes().filter((n) => n.purity === node.purity && n.id !== node.id).map((n) => n.id)])];
    }
  } else sel.off = [...sel.off, node.id];
}
let replanTimer = 0;
function worldSelectionChanged() {
  save();
  renderWorldSel();
  if (map) { map.pickSet = worldPickedSet(); map.draw(); }
  if (worldPlan) { clearTimeout(replanTimer); replanTimer = setTimeout(() => planWorld(true), 250); }
  else updateMap();
}
function renderWorldSel() {
  const sel = state.world.sel;
  $(`input[name="wsel"][value="${sel.mode}"]`).checked = true;
  $("#w-filter").hidden = sel.mode === "pick";
  const picked = worldNodesPicked();
  const count = {};
  for (const n of picked) count[n.resource] = (count[n.resource] || 0) + 1;
  const total = {};
  for (const n of allNodes()) if (n.resource !== "Desc_Water_C") total[n.resource] = (total[n.resource] || 0) + 1;
  $("#w-res").innerHTML = mineableResources().map((r) => {
    const on = !sel.resources || sel.resources.includes(r);
    return `<button type="button" class="wr" data-r="${r}" aria-pressed="${on}" title="${esc(itemName(data, r))}: ${count[r] || 0} of ${total[r] || 0} nodes">${icon(r, 26)}<span>${esc(shortName2(r))}</span><small>${count[r] || 0}/${total[r] || 0}</small></button>`;
  }).join("");
  $$("[data-wpur]").forEach((c) => { c.checked = !sel.purities || sel.purities.includes(c.dataset.wpur); });
  const nTotal = Object.values(total).reduce((a, b) => a + b, 0);
  $("#w-sel-sum").innerHTML = picked.length
    ? `<b>${picked.length}</b> of ${nTotal} nodes chosen${sel.mode === "filter" && sel.off.length ? `, ${sel.off.length} skipped by hand` : ""}.`
    : `<b>No nodes chosen.</b> ${sel.mode === "pick" ? "Click nodes on the map to pick them." : "Tick a resource."}`;
  $("#w-res").querySelectorAll(".wr").forEach((b) => b.addEventListener("click", () => {
    const r = b.dataset.r;
    const cur = sel.resources || mineableResources();
    sel.resources = cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r];
    if (sel.resources.length === mineableResources().length) sel.resources = null;
    worldSelectionChanged();
  }));
}
function bindWorldSel() {
  const sel = () => state.world.sel;
  $$('input[name="wsel"]').forEach((r) => r.addEventListener("change", () => {
    const s = sel();
    if (r.value === "pick" && !s.on.length) s.on = worldNodesPicked().length < 60 ? worldNodesPicked().map((n) => n.id) : [];
    s.mode = r.value;
    worldSelectionChanged();
  }));
  $$("[data-wres]").forEach((b) => b.addEventListener("click", () => {
    const s = sel();
    const all = mineableResources();
    s.resources = { all: null, none: [], ores: all.filter((r) => !FLUID_RES.includes(r)), fluids: all.filter((r) => FLUID_RES.includes(r)) }[b.dataset.wres];
    worldSelectionChanged();
  }));
  $$("[data-wpur]").forEach((c) => c.addEventListener("change", () => {
    const s = sel();
    const on = $$("[data-wpur]").filter((x) => x.checked).map((x) => x.dataset.wpur);
    s.purities = on.length === 3 ? null : on;
    worldSelectionChanged();
  }));
  $("#w-sel-reset").addEventListener("click", () => {
    state.world.sel = JSON.parse(JSON.stringify(WORLD_DEFAULT.sel));
    worldSelectionChanged();
  });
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
    ${worldCostHtml(w)}
    ${w.network.rail ? railSectionHtml(w) : ""}
    ${worldProgressHtml()}
    <p class="fine">Trains run on a shared network: a spanning tree from the hub to every train outpost (${fmt(w.network.trackLength)} m of route), laid as double track so trains pass both ways, with more track pairs where one pair can't carry the traffic. Each train has a locomotive at each end. Stations are sized for one train (up to 8 cars); routes that need more run several trains that take turns, with waiting bays in front of the station.</p>
    <div class="row" style="margin-top:12px">
      <button class="btn" id="w-copy-link">Copy share link</button>
      <a class="btn" href="${esc(shareDiscussionUrl())}" target="_blank" rel="noopener" title="Post this plan in Show and tell on GitHub Discussions">Share on GitHub</a>
    </div>
    <h3>Station blueprints</h3>
    ${T ? (variants.length ? `<p class="hint-text" style="margin-top:0">${variants.length} different station layouts cover all ${c.trainStations} stations. Each has the Train Station, its platforms (set to Load or Unload) with their track, and an Industrial Storage Container belted to every freight platform.</p>
      <p><button class="btn accent small" id="w-bp-all">Download all ${variants.length} station blueprints</button></p>
      <p class="copy-msg" id="bp-msg" role="status"></p>
      ${variants.slice(0, 12).map((v, i) => `<figure class="stfig"><canvas class="stprev" data-v="${i}"></canvas><figcaption><b>${esc(stationName(v))}</b><br>${v.platforms.length} platforms, ${Math.ceil(v.st.size.x / 100)}×${Math.ceil(v.st.size.y / 100)} m${v.st.oversized ? " (bigger than any designer)" : ""}. Use for: ${v.uses.slice(0, 4).map((u) => esc(u.name)).join(", ")}${v.uses.length > 4 ? ` and ${v.uses.length - 4} more` : ""}.</figcaption></figure>`).join("")}
      ${variants.length > 12 ? `<p class="fine">${variants.length - 12} more layouts are in the download.</p>` : ""}` : "<p class=\"empty\">No train stations: drones only.</p>") : '<p class="warn">Blueprint data could not be loaded.</p>'}
    <h3>Outposts (${w.outposts.length})</h3>
    ${w.outposts.map((o) => `<details class="outpost ${o.mode}" id="wo-${o.id}"><summary>${Object.keys(o.items).map((i) => icon(i, 20)).join("")}<b>${o.id}</b> ${esc(o.label)}<small>${o.mode === "train" ? `Train, ${(o.railPath / 1000).toFixed(1)} km` : `Drone, ${(o.direct / 1000).toFixed(1)} km`}</small></summary>
      <p>${esc(o.reason)} ${Object.entries(o.items).map(([i, v]) => `${fmt(v)}${data.items[i].liquid ? " m³" : ""}/min ${esc(itemName(data, i))}`).join(", ")} from ${o.extraction.length} node${o.extraction.length > 1 ? "s" : ""}.</p>
      ${o.mode === "train"
        ? `<p>Station "${esc(o.names.load)}" with ${o.platforms.length} platform${o.platforms.length > 1 ? "s" : ""} (${o.platforms.map((p) => `${shortName2(p.res)}${p.fluid ? " fluid" : ""}`).join(", ")}). At ${esc(w.hubName)}: "${esc(o.names.unload)}". ${o.trains} train${o.trains > 1 ? "s" : ""} named "${esc(o.names.train)}", each locomotive + ${o.platforms.length} cars + locomotive; round trip about ${Math.round(o.trip)} s.</p>`
        : `<p>${o.drones} drone${o.drones > 1 ? "s" : ""}: port "${esc(o.names.load)} n" here and "${esc(o.names.unload)} n" at ${esc(w.hubName)}; round trip about ${Math.round(o.trip)} s${o.packaged ? "; fluids travel packaged" : ""}. Feed Batteries into the outpost ports.</p>`}
    </details>`).join("")}`;
  $("#w-bp-all")?.addEventListener("click", (e) => downloadStations(e.target));
  $("#w-copy-link")?.addEventListener("click", async (e) => {
    try { await navigator.clipboard.writeText(shareLink()); e.target.textContent = "Link copied"; } catch { e.target.textContent = "Your browser blocked the clipboard"; }
  });
  if (!$("#sub-world").hidden) drawWorldCanvases();
}
function railSectionHtml(w) {
  const r = w.network.rail;
  const k = r.kinds;
  return `<h3>Rail network</h3>
    <div class="kpis kpis4 small">
      <div class="kpi"><b>${(r.track / 1000).toFixed(1)} km</b><small>track in all</small></div>
      <div class="kpi"><b>${r.pathSignals}</b><small>path signals (P)</small></div>
      <div class="kpi"><b>${r.blockSignals}</b><small>block signals (B)</small></div>
      <div class="kpi"><b>${Math.round(r.busiest * 100)}%</b><small>busiest track used</small></div>
    </div>
    <table class="wtable"><tbody>
      <tr><td>Trunk lines into ${esc(w.hubName)} (at most 2 track pairs each)</td><td class="num">${w.network.edges.filter((e) => e.from === 0).length}</td></tr>
      <tr><td>T junctions</td><td class="num">${k.T || 0}</td></tr>
      <tr><td>Four-way interchanges</td><td class="num">${k.cross || 0}</td></tr>
      <tr><td>Roundabouts (5 or more ways)</td><td class="num">${k.roundabout || 0}</td></tr>
      <tr><td>Extra track pairs on busy stretches</td><td class="num">${r.extraPairs}</td></tr>
      <tr><td>Waiting bays in front of stations</td><td class="num">${r.bays}</td></tr>
      ${r.routed ? `<tr><td>Track on bridges over water</td><td class="num">${fmt(r.bridges)} m</td></tr>` : ""}
    </tbody></table>
    ${r.routed ? '<p class="hint-text">Lines follow the ground: they go around the sea, lakes and rivers and prefer gentle slopes, and cross water on a bridge only where that saves a long detour. Heights are estimated from the resource nodes, so check steep stretches in game.</p>' : ""}
    <p class="hint-text">Click a junction or a stretch of rail on the map for its layout, signals and traffic. Path signals (P) stand where trains enter a junction, block signals (B) where they leave it and along the line, at least one train length apart, so many trains can share the network without crashing or locking up.</p>`;
}

/** Buildings and parts to craft for a world mining plan. */
function worldBill(w) {
  const c = w.counts;
  const bill = [];
  const add = (name, qty, unit = "") => { if (qty) bill.push({ name, qty, unit }); };
  const ex = {};
  for (const e of w.extraction) { const n = data.extractors[e.extractor].name; ex[n] = (ex[n] || 0) + 1; }
  for (const [n, q] of Object.entries(ex)) add(n, q);
  add("Power Shard", w.extraction.reduce((a, e) => a + Math.max(0, Math.ceil((e.clock - 1) / 0.5 - 1e-9)), 0));
  add("Train Station", c.trainStations);
  add("Freight Platform", c.platforms - c.fluidPlatforms);
  add("Fluid Freight Platform", c.fluidPlatforms);
  add("Industrial Storage Container", c.platforms - c.fluidPlatforms);
  add("Industrial Fluid Buffer", c.fluidPlatforms);
  add("Electric Locomotive", c.locomotives);
  add("Freight Car", c.freightCars + c.fluidCars);
  add("Railway", Math.round(w.network.doubleTrack), "m");
  add("Path Signal", w.network.rail?.pathSignals || 0);
  add("Block Signal", w.network.rail?.blockSignals || 0);
  add("Drone Port", c.dronePorts);
  add("Drone", c.drones);
  return bill;
}
function worldCostHtml(w) {
  const bill = worldBill(w);
  return `<details class="costfold"><summary>Everything to build, and the parts to craft</summary>
    <table class="bill"><tbody>${billRows(bill)}</tbody></table>
    <p class="fine">Signals from the rail design: a path signal on every track entering a junction or waiting bay, a block signal on every track leaving one and at every block boundary along the line.</p>
    ${costHtml(bill)}</details>`;
}

function shortName2(r) { return itemName(data, r).replace(/ (Ore|Gas)$/, "").replace(/^Raw /, ""); }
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
  if (v === "railkit") renderRailKit();
  if (v === "viewer") renderViewer();
  if (v === "planner") map.resize();
}
/* ---------- phone layout: one screen at a time ---------- */
const phoneQuery = window.matchMedia("(max-width: 760px)");
function isPhone() { return phoneQuery.matches; }
function setPane(p) {
  document.body.dataset.pane = p;
  $$(".phonenav [data-pane]").forEach((b) => b.setAttribute("aria-current", b.dataset.pane === p));
  if (p === "map") requestAnimationFrame(() => map.resize());
}
/** Open a details tab; on a phone, also switch to the Details screen. */
function goSub(s) {
  showSub(s);
  if (isPhone()) { setPane("details"); closePopup(); }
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
/* ---------- rail kit: prebuilt corridor pieces ---------- */
let kitOpts = { ...KIT_DEFAULTS };
let kitView = {}; // piece id -> "iso" | "top" | "section"
let kitStation = { platforms: 2, cargo: "solid" };
const kitList = () => kitPieces(kitStation);

function renderRailKit() {
  const el = $("#railkit");
  const pieces = kitList();
  const groups = [...new Set(pieces.map((p) => p.group))];
  const opt = (k, label) => `<label class="check"><input type="checkbox" data-kitopt="${k}" ${kitOpts[k] ? "checked" : ""}> ${label}</label>`;
  el.innerHTML = `
    <h1>Rail kit</h1>
    <p class="lede">Prebuilt railway corridors to build 1:1 in game: double track on foundations, with a service lane carrying a hypertube for you to travel, street lights and a power line, and a street on top if you like. Place the pieces end to end to build a whole line.</p>
    <div class="kitopts">
      ${opt("street", "Street on top")}
      ${opt("tube", "Hypertube")}
      ${opt("lights", "Street lights")}
      ${opt("power", "Power line")}
      <button class="btn accent" id="kit-all">Download all ${pieces.length} pieces</button>
    </div>
    <p class="copy-msg" id="kit-msg" role="status"></p>
    ${groups.map((g) => `<h2>${esc(g)}</h2>${g === "Stations" ? stationKitIntro() : ""}<div class="kitgrid${g === "Stations" ? " wide" : ""}">${pieces.filter((p) => p.group === g).map((p) => kitCard(p)).join("")}</div>`).join("")}
    <h2>Junctions and stations</h2>
    <p class="hint-text" style="margin-top:0">Junctions need switches and signals, which a blueprint can't carry safely, so build these by hand where your corridor pieces meet. The pictures show where every track and signal goes, in the same colours as the map: orange runs towards the hub, blue away from it; <span class="sigdot p">P</span> is a path signal, <span class="sigdot b">B</span> a block signal.</p>
    <div class="kitgrid">${JUNCTION_GUIDES.map((j) => `<figure class="kitcard"><canvas class="kitpic" data-jguide="${j.id}" height="230"></canvas><figcaption><b>${esc(j.name)}</b><ol class="build-steps small">${j.steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol></figcaption></figure>`).join("")}</div>
    <h2>Building with the kit</h2>
    <ul class="kitnotes">
      <li>Every piece is 24 m wide: a service lane (8 m) and two tracks (8 m each). Pieces start and end square, so they line up end to end; turn by putting a curve between straights.</li>
      <li>Trains keep right: on the map's colours, the orange track carries loaded trains towards the hub.</li>
      <li>Each piece has one Power Pole Mk.2 feeding its lights. Run one power line from each pole to the next piece's pole, and one from your grid to the first.</li>
      <li>The street sits 9 m above the deck: enough room for trains underneath. Foundations don't need support in Satisfactory, but you can add pillars for looks.</li>
      <li>These blueprints are generated, not tested in game yet. Track and hypertube ends of neighbouring pieces should meet exactly; if one doesn't join, add a short piece of track or tube between them, and please <a href="${REPO}/discussions/categories/q-a" target="_blank" rel="noopener">tell us in Q&amp;A</a>.</li>
    </ul>`;
  $$("[data-kitopt]").forEach((c) => c.addEventListener("change", () => { kitOpts[c.dataset.kitopt] = c.checked; renderRailKit(); }));
  $$("[data-kitst]").forEach((c) => c.addEventListener("change", () => { kitStation[c.dataset.kitst] = c.dataset.kitst === "platforms" ? +c.value : c.value; renderRailKit(); }));
  $$("[data-kitview]").forEach((b) => b.addEventListener("click", () => { kitView[b.dataset.piece] = b.dataset.kitview; drawKitCards(); $$(`[data-piece="${b.dataset.piece}"][data-kitview]`).forEach((x) => x.setAttribute("aria-pressed", x === b)); }));
  $$("[data-kitdl]").forEach((b) => b.addEventListener("click", () => downloadKit([pieces.find((p) => p.id === b.dataset.kitdl)], b)));
  $("#kit-all").addEventListener("click", (e) => downloadKit(pieces, e.target));
  $$("[data-kitopen]").forEach((b) => b.addEventListener("click", () => openKitInViewer(pieces.find((p) => p.id === b.dataset.kitopen))));
  requestAnimationFrame(drawKitCards);
}

function stationKitIntro() {
  return `<p class="hint-text" style="margin-top:0">A station beside the corridor. Both main tracks run straight through, so trains that don't stop here pass by (the game also adds 100 m to any route that drives through a station, so trains prefer the bypass). Stopping trains leave the outer track at the far end, stop with the locomotive at the Train Station (<b>S</b>) and rejoin at the near end. A hypertube links the platform side to the service lane (or the street on top). The dashed yellow tracks are the two switches: build them by hand, with the signals shown (<span class="sigdot p">P</span> path, <span class="sigdot b">B</span> block).</p>
    <div class="kitopts">
      <label>Platforms <select data-kitst="platforms">${[1, 2, 3, 4, 5, 6, 7, 8].map((k) => `<option ${k === kitStation.platforms ? "selected" : ""}>${k}</option>`).join("")}</select></label>
      <label>Cargo <select data-kitst="cargo"><option value="solid" ${kitStation.cargo === "solid" ? "selected" : ""}>Items (Industrial Storage Containers)</option><option value="fluid" ${kitStation.cargo === "fluid" ? "selected" : ""}>Fluids (Industrial Fluid Buffers)</option></select></label>
    </div>`;
}

function kitCard(p) {
  const lay = layoutPiece(p, kitOpts);
  const d = designerFor(lay);
  const e = lay.extent;
  const v = kitView[p.id] || "iso";
  const c = lay.counts;
  const n = (k) => c[k] || 0;
  const parts = [
    ["Build_Foundation_Concrete_8x4_C", "bld:Foundation 4m (FICSIT)", n("Build_Foundation_Concrete_8x4_C") + n("Build_Foundation_ConcretePolished_8x4_C") + n("Build_Foundation_8x1_01_C"), "foundations"],
    ["Build_RailroadTrack_C", "bld:Railway", n("Build_RailroadTrack_C"), "tracks"],
    ["Build_PipeHyper_C", "bld:Hypertube Support", n("Build_PipeHyperSupport_C"), "hypertube supports"],
    ["Build_PipeHyperStart_C", "bld:Hypertube Entrance", n("Build_PipeHyperStart_C"), "hypertube entrance"],
    ["Build_StreetLight_C", "bld:Street Light", n("Build_StreetLight_C"), "street lights"],
    ["Build_PowerPoleMk2_C", "bld:Power Pole Mk.2", n("Build_PowerPoleMk2_C"), "power pole"],
    ["Build_Foundation_Asphalt_8x1_C", "bld:Foundation 4m (FICSIT)", n("Build_Foundation_Asphalt_8x1_C"), "street tiles"],
    ["Build_TrainStation_C", "bld:Train Station", n("Build_TrainStation_C"), "train station"],
    ["Build_TrainDockingStation_C", "bld:Freight Platform", n("Build_TrainDockingStation_C"), "freight platforms"],
    ["Build_TrainDockingStationLiquid_C", "bld:Fluid Freight Platform", n("Build_TrainDockingStationLiquid_C"), "fluid freight platforms"],
    ["Build_StorageContainerMk2_C", "bld:Industrial Storage Container", n("Build_StorageContainerMk2_C"), "industrial storage containers"],
    ["Build_IndustrialTank_C", "bld:Industrial Fluid Buffer", n("Build_IndustrialTank_C"), "industrial fluid buffers"],
  ].filter((x) => x[2]);
  const station = p.shape === "station";
  return `<figure class="kitcard">
    <canvas class="kitpic${p.shape === "station" ? " tall" : ""}" data-kitpic="${p.id}" height="${p.shape === "station" ? 300 : 210}" aria-label="${esc(p.name)}: ${v === "iso" ? "3D view" : v === "top" ? "top view" : "cross-section"}"></canvas>
    <div class="kitviews" role="group" aria-label="Picture">
      ${[["iso", "3D"], ["top", "Top"], ["section", "Section"]].map(([k, l]) => `<button class="tool" data-piece="${p.id}" data-kitview="${k}" aria-pressed="${v === k}">${l}</button>`).join("")}
    </div>
    <figcaption>
      <b>${esc(p.name)}</b>
      <small>${Math.round((e.maxX - e.minX) / 100)} × ${Math.round((e.maxY - e.minY) / 100)} m · ${p.shape === "curve" ? `radius ${p.radius / 100} m · ` : ""}${d ? DESIGNERS[d].name.replace("Blueprint Designer ", "Designer ") : station ? "bigger than a designer: place it straight from the blueprint list" : "too big for a designer"}</small>
      ${station ? `<small>${p.fluid ? (p.load ? "Pipe your fluid into the buffers, and each buffer to its platform (by hand); the platforms fill the train." : "The platforms empty the train; pipe each platform to its buffer (by hand) and on to your factory.") : p.load ? "Belt your items into the containers; the platforms fill the train." : "The platforms empty the train into the containers; belt the items out."} Trains up to ${p.platforms} freight car${p.platforms > 1 ? "s" : ""} with one locomotive.</small>` : ""}
      <div class="kitparts">${parts.map(([, ic, q, label]) => `<span title="${esc(label)}">${icon(ic, 20)}${q}</span>`).join("")}</div>
      <button class="btn small" data-kitdl="${p.id}">Download blueprint</button> <button class="btn small ghost" data-kitopen="${p.id}">View</button>
    </figcaption>
  </figure>`;
}

function drawKitCards() {
  for (const c of $$("[data-kitpic]")) {
    const p = kitList().find((x) => x.id === c.dataset.kitpic);
    const lay = layoutPiece(p, kitOpts);
    const v = kitView[p.id] || "iso";
    if (v === "iso") drawIso(c, lay, { cutaway: true });
    else if (v === "top") drawTop(c, lay);
    else drawSection(c, lay);
  }
  for (const c of $$("[data-jguide]")) drawJunctionGuide(c, c.dataset.jguide);
}

async function downloadKit(list, btn) {
  if (!T) { $("#kit-msg").textContent = "Blueprint data is still loading. Try again in a moment."; return; }
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Building…";
  try {
    const { Parser } = await import("./vendor/satisfactory-file-parser.mjs");
    const files = [];
    for (const p of list) {
      const lay = layoutPiece(p, kitOpts);
      const mod = buildPiece(T, lay);
      const name = pieceFileName(p, kitOpts);
      const desc = p.shape === "station"
        ? `Satismapdesign rail kit: ${p.name}. Double-track corridor with a station track beside it (bypass on the main tracks), containers or fluid buffers behind the platforms and a hypertube from the platform to the service lane. Build the two switches and the signals by hand (see the Rail kit page). Connect power to the Train Station.`
        : `Satismapdesign rail kit: ${p.name}. Double track on foundations with a service lane (hypertube, street lights, power pole)${kitOpts.street && !p.bridge ? " and a street on top" : ""}. Place end to end; connect each power pole to the next.`;
      const out = writeBlueprintFiles(Parser, toBlueprint(T, mod, name, desc));
      files.push({ name: `${name}.sbp`, data: out.sbp }, { name: `${name}.sbpcfg`, data: out.sbpcfg });
    }
    const blob = new Blob([zip(files)], { type: "application/zip" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = list.length > 1 ? "Satismapdesign rail kit.zip" : `${pieceFileName(list[0], kitOpts)}.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
    btn.textContent = "Downloaded";
    $("#kit-msg").textContent = "Copy the .sbp and .sbpcfg files into your game's blueprints folder (see the Blueprints wiki page), then open the Blueprint Designer's list in game.";
  } catch (err) {
    btn.textContent = "Failed";
    $("#kit-msg").textContent = `Could not build the blueprint: ${err.message}`;
  } finally {
    setTimeout(() => { btn.textContent = label; btn.disabled = false; }, 1600);
  }
}

/** Pictures and steps for the parts a blueprint can't carry: junctions, roundabouts, stations, signals. */
const JUNCTION_GUIDES = [
  { id: "T", name: "T junction", steps: [
    "Stop the corridor pieces 60 m short of the junction on all three sides.",
    "Lay the curves: every arriving track joins every other leaving track (6 curves).",
    "Path signal (P) on each arriving track, block signal (B) on each leaving track. The green part is one block.",
  ] },
  { id: "cross", name: "Four-way interchange", steps: [
    "Four corridors meet; keep 60 m clear around the centre.",
    "12 curves: each way in to each other way out. Where curves cross, they cross flat.",
    "Path signals on the 4 arriving tracks, block signals on the 4 leaving tracks.",
  ] },
  { id: "roundabout", name: "Roundabout (5 or more lines)", steps: [
    "A one-way ring, about 70 m across, trains going anticlockwise.",
    "Each line merges into the ring and splits off it just before.",
    "Path signal before every merge, block signal after every split.",
  ] },
  { id: "station", name: "Station with waiting bay", steps: [
    "Trains arrive on the blue track, stop at the platforms (one per car) with the locomotive at the Train Station, turn on a loop and leave loaded on the orange track.",
    "A waiting bay (a parallel track as long as a train) holds the next train while the platforms are busy, so it never blocks the main line.",
    "Path signal at the entry and at the end of each bay; block signal after the platforms and where the loop rejoins.",
  ] },
  { id: "signals", name: "Signals on a straight", steps: [
    "Block signals on both tracks at least one train length apart (200 m for 8 cars).",
    "Signals stand on the right of the track they guard.",
    "Shorter blocks let more trains follow each other; never shorter than a train.",
  ] },
];

function drawJunctionGuide(canvas, id) {
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 300, H = canvas.clientHeight || 230;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#151b21"; ctx.fillRect(0, 0, W, H);
  const S = railScale(0.55);
  const C = { x: W / 2, y: H / 2 };
  const R = Math.min(W, H) * 0.24;
  const dir = (deg) => ({ x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) });
  const lineOut = (u, key) => drawLine(ctx, C, { x: C.x + u.x * Math.max(W, H), y: C.y + u.y * Math.max(W, H) }, { ra: R, rb: 0, pairs: 1, blocks: 3, key, colourMode: "direction", inboundSign: -1 }, S);
  if (id === "T" || id === "cross" || id === "roundabout") {
    const angles = id === "T" ? [180, 0, 90] : id === "cross" ? [180, 0, 90, 270] : [180, 252, 324, 36, 108];
    const legs = angles.map((a) => ({ u: dir(a), pairs: 1 }));
    legs.forEach((l, i) => lineOut(l.u, `${id}${i}`));
    const conn = [];
    if (id !== "roundabout") for (let a = 0; a < legs.length; a++) for (let b = 0; b < legs.length; b++) if (a !== b) conn.push({ from: a, fromPair: 0, to: b, toPair: 0 });
    drawJunction(ctx, C, legs, R, S, { conn, kind: id === "roundabout" ? "roundabout" : "cross" });
  } else if (id === "station") {
    // the line arrives from the left; the station, its waiting bay and the turning loop to the right
    const S2 = railScale(1.05);
    const J0 = { x: 26, y: H * 0.42 };
    const legs = [{ u: dir(180), pairs: 1 }, { u: dir(0), pairs: 1, station: true }];
    drawLine(ctx, J0, { x: -20, y: J0.y }, { ra: 6, rb: 0, pairs: 1, blocks: 1, key: "st", colourMode: "direction", inboundSign: -1 }, S2);
    const cars = [{ colour: "#b7c2d0" }, { colour: "#b7c2d0" }, { colour: "#5a2f73", fluid: true }];
    const k = Math.min(1, (W - 40) / 320);
    const Sg = { ...S2, z: S2.z * k };
    const geo = drawRailStation(ctx, J0, legs[1], 6, Sg, { length: 64, platforms: 3, cars, bays: 1 });
    ctx.fillStyle = "#cfd6dc"; ctx.font = "600 11px Barlow, sans-serif";
    ctx.fillText("arrive", 4, J0.y + 26); ctx.fillText("leave loaded", 4, J0.y - 16);
    ctx.textAlign = "center";
    ctx.fillText("waiting bay", J0.x + (geo.merge.x - J0.x) * 0.45, J0.y + 40);
    ctx.fillText("platforms", geo.merge.x + (geo.end.x - geo.merge.x) * 0.35, J0.y + 40);
    ctx.fillText("loop", geo.end.x - 10, J0.y - 22);
    ctx.textAlign = "left";
  } else {
    drawLine(ctx, { x: 10, y: C.y }, { x: W - 10, y: C.y }, { ra: 0, rb: 0, pairs: 1, blocks: 4, key: "sig", colourMode: "direction", inboundSign: -1 }, S);
    ctx.fillStyle = "#cfd6dc"; ctx.font = "600 11px Barlow, sans-serif"; ctx.textAlign = "center";
    for (let k = 0; k < 4; k++) ctx.fillText(`block ${k + 1}`, 10 + ((W - 20) * (k + 0.5)) / 4, C.y - 26);
    ctx.fillText("≥ one train length (200 m)", W / 2, C.y + 40);
    ctx.textAlign = "left";
  }
}


/** A list of label/value pairs, as in the map's cards. */
function statRow(pairs) {
  return `<dl class="pstats">${pairs.filter(Boolean).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
}

/** The power plant for the active factory, on nodes nobody else uses. */
function planPowerPlant(reserved) {
  pw = null;
  const type = state.power?.type || "coal";
  if (type === "none" || !lg) return;
  const free = plannableNodes().filter((n) => !reserved.has(n.id));
  pw = planPower(data, {
    type, demand: lg.power.total, factory: lg.site, nodes: free, recipes: recipeSet(),
    minerTier: state.minerTier, maxClock: state.maxClock,
    waterAt: terrain ? (p) => nearestWater(terrain.grid, p) : null,
  });
  if (pw.ok) for (const e of pw.extraction) reserved.add(e.node.id);
}

function powerHtml() {
  const opts = [["none", "No plant"], ...Object.entries(POWER_TYPES).map(([k, v]) => [k, v.label])];
  const pick = `<label class="inline">Power plant <select data-power="type">${opts.map(([k, l]) => `<option value="${k}" ${k === (state.power?.type || "coal") ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  if (!pw) return `<div class="powerplan">${pick}</div>`;
  if (!pw.ok) return `<div class="powerplan">${pick}<p class="warn">${esc(pw.reason)}</p></div>`;
  const short = Object.entries(pw.shortages);
  return `<div class="powerplan">${pick}
    <div class="pitems"><span class="ioi">${icon(pw.generator, 28)} <b>${pw.count}×</b> ${esc(data.buildings[pw.generator].name)}: ${fmt(pw.capacity)} MW</span>
      <span class="ioi">${icon(pw.fuel.item, 24)} ${fmt(pw.fuel.rate)}${data.items[pw.fuel.item].liquid ? " m³" : ""}/min ${esc(itemName(data, pw.fuel.item))}</span>
      ${pw.water.rate ? `<span class="ioi">${icon("Desc_Water_C", 24)} ${fmt(pw.water.rate)} m³/min water, ${pw.water.pumps} Water Extractor${pw.water.pumps > 1 ? "s" : ""}</span>` : ""}</div>
    ${short.length ? `<p class="warn">Not enough free ${short.map(([r]) => esc(itemName(data, r))).join(", ")} nodes for the plant. Pick another plant type or free some nodes.</p>` : ""}
    ${statRow([
      ["Plant site", `x ${pw.site.x}, y ${pw.site.y} m, ${pw.extraction.length} node${pw.extraction.length === 1 ? "" : "s"} beside it`],
      ["Power line", pw.line.length ? `${fmt(pw.line.length)} m to the factory, ${pw.line.poles} Power Poles Mk.3` : "at the factory"],
      ["Plant's own use", `${fmt(pw.ownUse)} MW (miners, pumps, refineries)`],
    ])}
    <p class="plabel">Buildings</p>
    <div class="kitparts">${pw.bill.map((b) => `<span title="${esc(b.name)}">${icon(iconUrl(b.id) ? b.id : buildingId(b.name), 22)}${b.n}</span>`).join("")}</div>
    <ol class="build-steps small">${pw.steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
    <button class="btn small" data-power="show">Show on the map</button></div>`;
}

function bindPower() {
  $$('[data-power="type"]').forEach((sel) => sel.addEventListener("change", (e) => { state.power = { ...state.power, type: e.target.value }; save(); design(); }));
  $$('[data-power="show"]').forEach((b) => b.addEventListener("click", () => { if (pw?.ok) { if (isPhone()) setPane("map"); map.frame([pw.site, lg.site, ...pw.extraction.map((x) => x.node)], 80); } }));
}


/* ---------- blueprint viewer ---------- */
const viewer = { list: [], at: 0, mode: "iso", msg: "" };

/** A plain .sbpcfg for a blueprint dropped without one. */
async function plainConfig(Parser) {
  const mod = { objects: [], buildRecipes: [], costs: [], designer: "mk1" };
  return writeBlueprintFiles(Parser, toBlueprint(T, mod, "viewer", "")).sbpcfg;
}

async function openBlueprintFiles(files) {
  const { Parser } = await import("./vendor/satisfactory-file-parser.mjs");
  const by = new Map();
  for (const f of files) {
    const m = f.name.match(/^(.*)\.(sbp|sbpcfg)$/i);
    if (!m) continue;
    const e = by.get(m[1]) || {};
    e[m[2].toLowerCase()] = f;
    by.set(m[1], e);
  }
  if (!by.size) { viewer.msg = "Choose .sbp files (and their .sbpcfg files) from your blueprints folder."; renderViewer(); return; }
  let added = 0;
  const errors = [];
  for (const [name, e] of by) {
    if (!e.sbp) { errors.push(`${name}: the .sbp file is missing`); continue; }
    try {
      const sbp = await e.sbp.arrayBuffer();
      const cfg = e.sbpcfg ? await e.sbpcfg.arrayBuffer() : null;
      const fallback = !cfg && T ? (await plainConfig(Parser)).buffer : null;
      const bp = readBlueprint(Parser, name, sbp, cfg, fallback);
      viewer.list.push({ name, v: viewBlueprint(bp, data), noCfg: !cfg });
      added++;
    } catch (err) { errors.push(`${name}: ${err.message || "could not be read"}`); }
  }
  viewer.at = Math.max(0, viewer.list.length - 1);
  viewer.msg = errors.length ? `Could not open ${errors.join("; ")}.` : added ? "" : viewer.msg;
  renderViewer();
}

/** Show one of our own pieces in the viewer (built in memory, then read back like a file). */
async function openKitInViewer(def) {
  if (!T) return;
  const { Parser } = await import("./vendor/satisfactory-file-parser.mjs");
  const name = pieceFileName(def, kitOpts);
  const out = writeBlueprintFiles(Parser, toBlueprint(T, buildPiece(T, layoutPiece(def, kitOpts)), name, def.name));
  const bp = readBlueprint(Parser, name, out.sbp.buffer, out.sbpcfg.buffer);
  viewer.list.push({ name, v: viewBlueprint(bp, data) });
  viewer.at = viewer.list.length - 1;
  showView("viewer");
}

function renderViewer() {
  const el = $("#bpview");
  const cur = viewer.list[viewer.at];
  const v = cur?.v;
  const fits = v ? Object.entries(DESIGNERS).find(([, d]) => v.size.x <= d.size / 100 + 0.01 && v.size.y <= d.size / 100 + 0.01) : null;
  const dimM = v?.designer ? `${v.designer.x * 8} × ${v.designer.y * 8} m` : "";
  el.innerHTML = `
    <h1>Blueprint viewer</h1>
    <p class="lede">Open any Satisfactory blueprint, ours or someone else's, and see it before you build it: a 3D picture and a top view, its size, every building in it, what it costs and the power it draws. Nothing is uploaded; the files are read in your browser.</p>
    <label class="dropzone" id="bp-drop"><input type="file" id="bp-file" accept=".sbp,.sbpcfg" multiple hidden>
      <b>Drop .sbp and .sbpcfg files here</b><span>or click to choose them. On Windows they are in %LOCALAPPDATA%\\FactoryGame\\Saved\\SaveGames\\blueprints\\(session name).</span></label>
    <p class="copy-msg" role="status">${esc(viewer.msg)}</p>
    ${viewer.list.length > 1 ? `<div class="kitopts">${viewer.list.map((x, i) => `<button class="tool" data-bpat="${i}" aria-pressed="${i === viewer.at}">${esc(x.name)}</button>`).join("")}</div>` : ""}
    ${v ? `<div class="bpvwrap">
      <figure class="kitcard bpvpic">
        <canvas class="kitpic tall" id="bpv-canvas" height="420" aria-label="${esc(cur.name)}"></canvas>
        <div class="kitviews" role="group" aria-label="Picture">${[["iso", "3D"], ["top", "Top"]].map(([k, l]) => `<button class="tool" data-bpmode="${k}" aria-pressed="${viewer.mode === k}">${l}</button>`).join("")}</div>
      </figure>
      <div class="bpvinfo">
        <h2>${esc(cur.name)}</h2>
        ${v.description ? `<p>${esc(v.description)}</p>` : ""}
        ${cur.noCfg ? '<p class="hint-text">Opened without its .sbpcfg: the description and icon are missing.</p>' : ""}
        ${statRow([
          ["Size", `${fmt(v.size.x)} × ${fmt(v.size.y)} m, ${fmt(v.size.z)} m tall`],
          ["Designer", `${dimM ? `saved for ${dimM}` : "unknown"}; ${fits ? `fits the ${esc(DESIGNERS[fits[0]].name)}` : "bigger than any designer"}`],
          ["Buildings", `${v.entities} pieces, ${v.counts.length} kinds`],
          ["Power", v.power ? `about ${fmt(v.power)} MW when everything runs at 100%` : "draws no power"],
        ])}
        <p class="plabel">In it</p>
        <div class="pitems">${v.counts.map((c) => `<span class="ioi">${icon(iconUrl(c.desc) ? c.desc : buildingId(c.name), 22)} <b>${c.n}×</b> ${esc(c.name)}</span>`).join("")}</div>
        ${v.costs.length ? `<p class="plabel">Cost to build</p><div class="pitems">${v.costs.map((c) => `<span class="ioi">${icon(c.id, 22)} <b>${fmt(c.n)}</b> ${esc(itemName(data, c.id))}</span>`).join("")}</div>` : ""}
      </div></div>` : `<p class="empty">No blueprint open yet. You can also open any Rail kit piece here with its <b>View</b> button.</p>`}`;
  const input = $("#bp-file"), drop = $("#bp-drop");
  input.addEventListener("change", () => openBlueprintFiles([...input.files]));
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); openBlueprintFiles([...e.dataTransfer.files]); });
  $$("[data-bpat]").forEach((b) => b.addEventListener("click", () => { viewer.at = +b.dataset.bpat; renderViewer(); }));
  $$("[data-bpmode]").forEach((b) => b.addEventListener("click", () => { viewer.mode = b.dataset.bpmode; renderViewer(); }));
  if (v) requestAnimationFrame(() => { const c = $("#bpv-canvas"); if (viewer.mode === "top") drawTop(c, v); else drawIso(c, v, { cutaway: true }); });
}


/* ---------- progress from the player's save ---------- */
function progressBar(share) {
  return `<span class="pbar"><i style="width:${Math.round(share * 100)}%"></i></span>`;
}
function progressHtml(pr, note) {
  return `<div class="progress">
    <div class="pmain"><b>${Math.round(pr.share * 100)}%</b> built ${progressBar(pr.share)} <small>${pr.done} of ${pr.need} things</small></div>
    ${note ? `<p class="hint-text">${note}</p>` : ""}
    ${pr.groups.map((g) => `<details ${g.share < 1 && g.rows.length <= 12 ? "open" : ""}><summary><b>${esc(g.group)}</b> ${progressBar(g.share)} <small>${g.done} / ${g.need}</small></summary>
      <ul class="prows">${g.rows.map((r) => `<li class="${r.done >= r.need ? "done" : r.done ? "part" : ""}">${icon(r.icon, 20)}<span>${esc(r.label)}</span><small>${r.done} / ${r.need}</small></li>`).join("")}</ul></details>`).join("")}
  </div>`;
}
function factoryProgressHtml() {
  if (!saveSummary || !plan || !lg) return "";
  const g = buildGuide(data, plan, lg, { name: state.factoryName || "HQ", nodes: allNodes() });
  const pr = factoryProgress(data, plan, lg, g, pw, saveSummary);
  const notes = [];
  if (!pr.area.buildings) notes.push(`None of your save's machines stand on this factory's site (x ${Math.round(pr.area.site.x)}, y ${Math.round(pr.area.site.y)}). Place the factory where you are building it (Place factory on the map) to count what's there.`);
  else notes.push(`Counting the ${pr.area.buildings} machines and generators of your save within ${Math.round(pr.area.half)} m of the factory site.`);
  if (state.saveOpts.avoidUsed) notes.push("Nodes you already mine are skipped by this plan, so mined nodes aren't counted here; turn off <i>Skip the nodes I already mine</i> under Your save to track them.");
  return `<h3>Progress in your save</h3>${progressHtml(pr, notes.join(" "))}<p class="hint-text">From <b>${esc(saveSummary.name)}</b> (${esc(saveSummary.file || "your save")}). Load a newer save under <i>Your save</i> to update it.</p>`;
}
function worldProgressHtml() {
  if (!saveSummary || !worldPlan) return "";
  const pr = worldProgress(data, worldPlan, saveSummary);
  return `<h3>Progress in your save</h3>${progressHtml(pr, state.saveOpts.avoidUsed ? "Nodes you already mine are left out of this plan; turn off <i>Skip the nodes I already mine</i> under Your save to count them." : "")}`;
}


/* ---------- game-stage planner ---------- */
function renderStage() {
  const el = $("#stage-info");
  if (!el || !stages || !data) return;
  const st0 = state.stage || { phase: null, hours: 4 };
  const fromSave = saveSummary ? currentStage(stages, saveSummary.schematics) : null;
  const cur = currentStage(stages, saveSummary?.schematics || null, st0.phase != null ? st0.phase - 1 : fromSave ? null : 0);
  const next = stages.phases.find((p) => p.phase === (st0.phase ?? cur.nextPhase)) || stages.phases[0];
  const hours = Math.max(0.5, +st0.hours || 4);
  const rates = ratesFor(next.parts, hours);
  // what the player can't make yet with their unlocks (only known with a save)
  const u = saveUnlocks();
  let missing = [];
  if (u && schematicTable) {
    const inTable = new Set(Object.values(schematicTable.schematics).flatMap((x) => x.recipes));
    const have = new Set(u.recipes);
    const unlocked = { has: (r) => have.has(r) || !inTable.has(r) };
    missing = missingUnlocks(data, stages, Object.keys(next.parts), unlocked).filter((m) => m.milestone);
  }
  const ms = [...new Map(missing.map((m) => [m.milestone.id, m.milestone])).values()];
  const sugg = fromSave ? suggestMilestones(cur.open, 5) : [];
  el.innerHTML = `
    ${fromSave ? `<p class="hint-text" style="margin-top:0">From your save: Space Elevator phase ${fromSave.phasesDone} delivered, ${fromSave.open.length} milestone${fromSave.open.length === 1 ? "" : "s"} still to buy in the tiers you have open.</p>`
      : '<p class="hint-text" style="margin-top:0">Pick the Space Elevator phase you are working on (or load your save) and how fast you want to deliver it. The planner makes a factory for those parts.</p>'}
    <div class="stagepick">
      <label>Phase <select id="stage-phase">${stages.phases.map((p) => `<option value="${p.phase}" ${p.phase === next.phase ? "selected" : ""}>${p.phase}: ${esc(p.name)}</option>`).join("")}</select></label>
      <label>in <input id="stage-hours" type="number" min="0.5" max="200" step="0.5" value="${hours}"> h</label>
    </div>
    <ul class="stageparts">${Object.entries(next.parts).map(([id, n]) => `<li>${icon(id, 24)}<span><b>${fmt(n)}×</b> ${esc(itemName(data, id))}</span><small>${fmt(rates[id])}/min</small></li>`).join("")}</ul>
    <p class="hint-text">Delivering it opens ${next.unlocksTiers.length ? `tier${next.unlocksTiers.length > 1 ? "s" : ""} ${next.unlocksTiers.join(" and ")}` : "the launch of Project Assembly"}.</p>
    ${ms.length ? `<p class="warn">Your save can't make all of this yet. Buy first: ${ms.map((m) => `<b>${esc(m.name)}</b> (tier ${m.tier})`).join(", ")}, for ${[...new Set(missing.map((m) => itemName(data, m.item)))].slice(0, 6).map(esc).join(", ")}.</p>` : ""}
    <button class="btn small accent" id="stage-plan">Plan a factory for phase ${next.phase}</button>
    ${sugg.length ? `<p class="plabel">Milestones to buy next</p>
      <ul class="stagems">${sugg.map((m) => `<li><span><b>${esc(m.name)}</b> <small>tier ${m.tier}${m.buildings.length ? ` · ${esc(m.buildings.slice(0, 3).join(", ").replace(/([a-z])([A-Z])/g, "$1 $2"))}` : ""}</small></span>
        <span class="mcost">${Object.entries(m.cost).map(([i, n]) => `<span title="${esc(itemName(data, i))}">${icon(i, 18)}${fmt(n)}</span>`).join("")}</span>
        <button class="btn small ghost" data-msplan="${esc(m.id)}">Plan parts</button></li>`).join("")}</ul>` : ""}`;
  $("#stage-phase").addEventListener("change", (e) => { state.stage = { ...st0, phase: +e.target.value }; save(); renderStage(); });
  $("#stage-hours").addEventListener("change", (e) => { state.stage = { ...st0, hours: Math.max(0.5, +e.target.value || 4) }; save(); renderStage(); });
  $("#stage-plan").addEventListener("click", () => planStageFactory(`Phase ${next.phase}`, rates));
  $$("[data-msplan]").forEach((b) => b.addEventListener("click", () => {
    const m = stages.milestones.find((x) => x.id === b.dataset.msplan);
    if (m) planStageFactory(m.name.slice(0, 16), ratesFor(m.cost, 1));
  }));
}

/** A factory making these parts (rates per minute), designed straight away: the open one if it is empty, else a new one. */
function planStageFactory(name, rates) {
  if (state.planMode !== "factory") setPlanMode("factory", true);
  storeActive();
  if (state.targets.length) {
    state.factories.push({ targets: [], site: null, autoSite: true, routeOverrides: {}, factoryName: name.slice(0, 16), source: "nodes" });
    switchFactory(state.factories.length - 1);
  }
  state.factoryName = name.slice(0, 16);
  state.targets = Object.entries(rates).filter(([, r]) => r > 0).map(([item, rate]) => ({ item, rate }));
  storeActive();
  save();
  renderFactoryBar(); renderTargets(); renderQuick();
  design({ frame: true });
  flash(`${name}: a factory for ${state.targets.length} part${state.targets.length === 1 ? "" : "s"}.`);
}

/* ---------- several factories ---------- */
function activeFactory() {
  return Object.fromEntries(FACTORY_FIELDS.map((k) => [k, JSON.parse(JSON.stringify(state[k] ?? null))]));
}
function storeActive() {
  state.factories[state.active] = activeFactory();
}
function factoryColour(i) { return FACTORY_COLOURS[i % FACTORY_COLOURS.length]; }

/** A world-mining plan in the background, for factories that take their resources from its hub. */
function ensureWorldPlan() {
  if (worldPlan) return worldPlan;
  const picked = worldNodesPicked();
  if (!picked.length) return null;
  worldPlan = planWorldMining(data, picked, { terrain, modes: { train: state.world.train, drone: state.world.drone }, hub: hubPoint(), minerTier: state.minerTier, maxClock: state.maxClock, hubName: state.world.hubName });
  return worldPlan;
}

/** Nodes and hub supply one factory may use, given what the factories before it took. */
function factoryInputs(f, reserved, budget) {
  const hub = f.source === "hub" ? ensureWorldPlan() : null;
  const worldMined = hub ? new Set(hub.extraction.map((e) => e.node.id)) : null;
  return {
    nodes: plannableNodes().filter((n) => !reserved.has(n.id) && !(worldMined && worldMined.has(n.id))),
    supply: hub ? { name: hub.hubName, at: hub.hub, items: budget } : null,
  };
}
function reserve(l, reserved, budget) {
  for (const e of l.extraction) reserved.add(e.node.id);
  for (const [r, v] of Object.entries(l.supply?.items || {})) budget[r] = Math.max(0, (budget[r] || 0) - v);
}

/** Plan a factory that isn't being edited (for the map and to reserve its nodes). */
function planOther(i, reserved, budget) {
  const f = state.factories[i];
  if (!f?.targets?.length) return;
  const res = solvePlan(data, { targets: Object.fromEntries(f.targets.map((t) => [t.item, t.rate])), recipes: recipeSet(), mode: state.mode });
  if (!res.ok) return;
  const inp = factoryInputs(f, reserved, budget);
  const l = planLogistics(data, res, { nodes: inp.nodes, supply: inp.supply, site: f.site, autoSite: f.autoSite || !f.site, minerTier: state.minerTier, maxClock: state.maxClock, tech: state.tech });
  if (f.autoSite || !f.site) f.site = l.site;
  if (terrain) for (const r of l.routes) if (r.distance > 150) r.route = routePath(terrain.grid, terrain.elev, r.fromXY, r.toXY);
  for (const r of l.routes) if (f.routeOverrides?.[r.from] && r.options.some((o) => o.mode === f.routeOverrides[r.from])) r.chosen = f.routeOverrides[r.from];
  reserve(l, reserved, budget);
  others.push({ i, name: f.factoryName || `Factory ${i + 1}`, colour: factoryColour(i), plan: res, lg: l });
}

function renderFactoryBar() {
  storeActive();
  $("#fchips").innerHTML = state.factories.map((f, i) => `<button type="button" role="tab" class="fchip" data-f="${i}" aria-selected="${i === state.active}" style="--fc:${factoryColour(i)}">
      <i class="fdot"></i><span>${esc(f.factoryName || `Factory ${i + 1}`)}</span>${(f.targets || []).slice(0, 3).map((t) => icon(t.item, 18)).join("")}
      ${i === state.active && state.factories.length > 1 ? `<span class="fdel" data-fdel="${i}" role="button" title="Delete this factory" aria-label="Delete ${esc(f.factoryName || "factory")}">×</span>` : ""}
    </button>`).join("");
  $("#f-name").value = state.factoryName || "HQ";
  const hubReady = !!(worldPlan || worldNodesPicked().length);
  $("#f-source").innerHTML = `<p class="fsrc-h">Raw resources from</p>
    <div class="seg seg2" role="radiogroup" aria-label="Where raw resources come from">
      <label><input type="radio" name="fsource" value="nodes" ${state.source !== "hub" ? "checked" : ""}><span>Nodes on the map</span></label>
      <label title="${hubReady ? "" : "Plan world mining first"}"><input type="radio" name="fsource" value="hub" ${state.source === "hub" ? "checked" : ""} ${hubReady ? "" : "disabled"}><span>World-mining hub</span></label>
    </div>
    ${state.source === "hub" ? `<p class="hint-text">Built beside ${esc(state.world.hubName)}: ores and oil come from the hub's trains and drones; only what the hub doesn't bring comes from other nodes.</p>` : ""}`;
  $$("#fchips [data-f]").forEach((b) => b.addEventListener("click", (e) => {
    if (e.target.closest("[data-fdel]")) return;
    switchFactory(+b.dataset.f);
  }));
  $("#fchips [data-fdel]")?.addEventListener("click", (e) => {
    const el = e.target;
    if (el.dataset.armed !== "1") { el.dataset.armed = "1"; el.textContent = "Delete?"; el.classList.add("armed"); return; }
    deleteFactory(+el.dataset.fdel);
  });
  $$('input[name="fsource"]').forEach((r) => r.addEventListener("change", () => {
    state.source = r.value;
    if (r.value === "hub") { state.autoSite = true; ensureWorldPlan(); }
    save(); renderFactoryBar();
    if (state.targets.length) design({ frame: true }); else updateMap();
  }));
}

function bindFactoryBar() {
  $("#f-add").addEventListener("click", () => {
    storeActive();
    const n = state.factories.length + 1;
    state.factories.push({ targets: [], site: null, autoSite: true, routeOverrides: {}, factoryName: `F${n}`, source: "nodes" });
    switchFactory(state.factories.length - 1);
  });
  $("#f-name").addEventListener("change", (e) => {
    state.factoryName = e.target.value.trim() || `F${state.active + 1}`;
    save(); renderFactoryBar();
    if (lg) renderTransport();
  });
  renderFactoryBar();
}

function switchFactory(i) {
  if (i === state.active) return;
  storeActive();
  state.active = i;
  Object.assign(state, JSON.parse(JSON.stringify(state.factories[i])));
  state.routeOverrides ||= {};
  plan = null; lg = null; bp = null; guide = null; aiAdvice = null;
  closePopup();
  save();
  renderFactoryBar(); renderTargets(); renderQuick();
  if (state.targets.length) design({ frame: true });
  else { design(); renderSummaryEmpty(); }
  flash(`Editing ${state.factoryName || `factory ${i + 1}`}.`);
}

function deleteFactory(i) {
  if (state.factories.length < 2) return;
  state.factories.splice(i, 1);
  state.active = Math.max(0, Math.min(i, state.factories.length - 1));
  Object.assign(state, JSON.parse(JSON.stringify(state.factories[state.active])));
  plan = null; lg = null; bp = null;
  save();
  renderFactoryBar(); renderTargets(); renderQuick();
  if (state.targets.length) design({ frame: true }); else { design(); renderSummaryEmpty(); }
}

function design({ frame = false } = {}) {
  // factories listed before this one take their nodes first; those after it plan around it
  storeActive();
  others = [];
  const reserved = new Set();
  const budget = worldPlan ? { ...worldPlan.resources } : {};
  for (let i = 0; i < state.active; i++) planOther(i, reserved, budget);
  const after = () => { for (let i = state.active + 1; i < state.factories.length; i++) planOther(i, reserved, budget); };
  if (!state.targets.length) {
    after();
    plan = null; lg = null;
    showSub("summary");
    $("#sub-summary").innerHTML = state.factories.length > 1 ? '<p class="hint-text">Add what this factory should make and press <strong>Design my factory</strong>. Your other factories stay on the map.</p>' : '<p class="warn">Add at least one item to make first.</p>';
    updateMap();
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
  const inputs = factoryInputs(state, reserved, budget);
  lg = planLogistics(data, plan, {
    nodes: inputs.nodes,
    supply: inputs.supply,
    site: state.site,
    autoSite: state.autoSite || !state.site,
    minerTier: state.minerTier,
    maxClock: state.maxClock,
    tech: state.tech,
  });
  for (const r of lg.routes) if (state.routeOverrides[r.from] && r.options.some((o) => o.mode === state.routeOverrides[r.from])) r.chosen = state.routeOverrides[r.from];
  routeLogistics();
  if (state.autoSite || !state.site) state.site = lg.site;
  reserve(lg, reserved, budget);
  planPowerPlant(reserved);
  after();
  storeActive();
  renderFactoryBar();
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
  if (frame && isPhone()) { setPane("map"); map.resize(); }
  if (frame) map.frame([lg.site, ...lg.extraction.map((e) => e.node)], isPhone() ? 30 : 70);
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
    [0.22, lg.supply && Object.keys(lg.supply.items).length
      ? `${Object.keys(lg.supply.items).length} resource${Object.keys(lg.supply.items).length > 1 ? "s" : ""} from ${lg.supply.name}${lg.extraction.length ? `, ${lg.extraction.length} more nodes` : ""}`
      : `${lg.extraction.length} nodes picked in ${lg.outposts.length} outpost${lg.outposts.length === 1 ? "" : "s"}`],
    [0.5, `${lg.routes.length} route${lg.routes.length === 1 ? "" : "s"} planned: ${modeText}`],
    [0.8, `Factory placed: ${bp ? `${bp.placement.floors.length} floor${bp.placement.floors.length > 1 ? "s" : ""} of ${bp.placement.side} m, ${modules} blueprint modules` : `${lg.platform.side} m platform`}`],
    [0.95, stations ? `${stations} station${stations === 1 ? "" : "s"} and ports named` : "No stations needed: everything arrives by belt or pipe"],
  ];
  card.innerHTML = `<header><b>Factory design</b><button class="remove" id="design-card-close" aria-label="Close">×</button></header>
    <ul>${steps.map(([at, t]) => `<li data-at="${at}">${esc(t)}</li>`).join("")}</ul>
    <div class="row"><button class="btn small" data-goto="platform">Blueprints</button><button class="btn small" data-goto="transport">Logistics</button></div>`;
  card.hidden = false;
  $("#design-card-close").addEventListener("click", () => { card.hidden = true; });
  card.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => goSub(b.dataset.goto)));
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
      const fromHub = lg.supply?.items[r] || 0;
      const where = r === "Desc_Water_C" ? `${lg.water.extractors} water extractor${lg.water.extractors > 1 ? "s" : ""}`
        : fromHub ? `${fmt(fromHub)}/min from ${esc(lg.supply.name)}${nodes ? `, rest from ${nodes} node${nodes === 1 ? "" : "s"}` : ""}`
        : `${nodes} node${nodes === 1 ? "" : "s"}`;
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
    ${powerHtml()}
    ${factoryProgressHtml()}
    ${lg.supply && Object.keys(lg.supply.items).length ? `<h3>From ${esc(lg.supply.name)}</h3>
      ${Object.entries(lg.supply.items).map(([r, v]) => `<div class="res-row">${icon(r, 28)}<span>${esc(itemName(data, r))}<br><small class="fine">delivered by the world-mining hub</small></span><span class="num">${fmt(v)}<small>/min</small></span></div>`).join("")}
      <p class="fine">The factory stands ${fmt(lg.supply.distance)} m from ${esc(lg.supply.name)}: belt the hub's unload buffers straight into its input manifolds.</p>` : ""}
    ${others.length ? `<h3>Your other factories</h3>${others.map((o) => `<button class="route-row" data-ofactory="${o.i}"><i class="mode-dot" style="background:${o.colour}"></i><b>${esc(o.name)}</b><span>${Object.entries(o.plan.targets).map(([i, r]) => `${fmt(r)}/min ${esc(itemName(data, i))}`).join(", ")}</span><small>${o.lg.extraction.length} nodes</small></button>`).join("")}
      <p class="fine">Factories are planned in list order: each one only uses nodes the ones before it left free.</p>` : ""}
    <h3>Factory site</h3>
    <p>x ${Math.round(lg.site.x)} m, y ${Math.round(lg.site.y)} m. ${state.autoSite ? "Placed where total hauling is shortest." : "Placed by you."}
    ${state.autoSite ? "" : '<button class="link" id="auto-site">Let the planner place it</button>'}</p>
    <div class="row" style="margin-top:14px">
      <button class="btn" id="copy-link">Copy share link</button>
      <button class="btn" id="export-plan">Download plan (JSON)</button>
      <a class="btn" href="${esc(shareDiscussionUrl())}" target="_blank" rel="noopener" title="Post this plan in Show and tell on GitHub Discussions">Share on GitHub</a>
    </div>
    <p class="fine">Questions or ideas? <a href="${REPO}/discussions" target="_blank" rel="noopener">Join the discussions</a>.</p>`;
  $("#auto-site")?.addEventListener("click", () => { state.autoSite = true; save(); design({ frame: true }); });
  bindPower();
  $$("[data-ofactory]").forEach((b) => b.addEventListener("click", () => switchFactory(+b.dataset.ofactory)));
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
  $("#factory-name").addEventListener("change", (e) => { state.factoryName = e.target.value.trim() || "HQ"; save(); renderTransport(); renderFactoryBar(); });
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

/** The buildings of one route, from the nodes to the factory, as pictures. */
function chainHtml(r) {
  if (!r.chain) return "";
  return `<ol class="chain">${r.chain.map((c, i) => `<li>${i ? '<span class="arrow" aria-hidden="true">→</span>' : ""}<span class="cnode">${icon(buildingId(c.name), 40)}<b>${esc(c.label)}</b>${c.sub ? `<small>${esc(c.sub)}</small>` : ""}</span></li>`).join("")}</ol>`;
}

/** Trip time, what each trip carries, how full it is, and how long the buffer lasts. */
function timetableHtml(r) {
  const t = r.timetable;
  if (!t) return "";
  const pct = (f) => `<span class="fillbar ${f > 0.95 ? "hot" : f < 0.35 ? "low" : ""}"><i style="width:${Math.min(100, f * 100)}%"></i></span><span class="num">${Math.round(f * 100)}%</span>`;
  const vehicle = !r.onSite && ["train", "truck", "drone"].includes(r.mode);
  return `<div class="tt">
    ${vehicle ? `<div class="kpis kpis4 small">
      <div class="kpi"><b>${Math.round(t.trip)} s</b><small>round trip</small></div>
      <div class="kpi"><b>${t.vehicles}</b><small>${r.mode === "train" ? "trains" : r.mode === "truck" ? "trucks" : "drones"}</small></div>
      <div class="kpi"><b>${Math.round(t.tripsPerHour)}</b><small>deliveries an hour</small></div>
      <div class="kpi"><b>${t.fill != null ? Math.round(t.fill * 100) + "%" : "–"}</b><small>fullest load</small></div>
    </div>` : ""}
    <table class="ttable"><thead><tr><th>Item</th><th class="num">${vehicle ? "Each trip" : "Flow"}</th><th>Carried by</th><th>Full</th><th class="num" title="How long the buffer at the factory keeps the machines running if deliveries stop">Buffer</th></tr></thead><tbody>
    ${t.rows.map((x) => `<tr><td><span class="ioi">${icon(x.item, 22)} ${esc(shortName2(x.item))}</span></td>
      <td class="num">${vehicle ? fmt(x.perTrip) + (x.fluid ? " m³" : "") : fmt(x.rate) + (x.fluid ? " m³" : "") + "/min"}</td>
      <td><small>${esc(x.holder || "")}</small></td><td class="fillcell">${x.fill != null ? pct(x.fill) : ""}</td>
      <td class="num">${x.bufferMin >= 600 ? "10+ h" : x.bufferMin >= 60 ? (x.bufferMin / 60).toFixed(1) + " h" : Math.round(x.bufferMin) + " min"}</td></tr>`).join("")}
    </tbody></table>
    ${r.power ? `<p class="powerline">${icon("bld:Power Pole Mk.2", 20)} Power: <b>${fmt(r.power.total)} MW</b> (${fmt(r.power.miners)} MW miners${r.power.stations ? `, ${fmt(r.power.stations)} MW stations and pumps` : ""})${r.power.locomotivePeak ? `; locomotives draw up to ${fmt(r.power.locomotivePeak)} MW while moving` : ""}.</p>` : ""}
  </div>`;
}

/** Parts to craft for a bill of buildings. */
function costHtml(bill, title = "Parts to craft") {
  const c = billCost(data, bill);
  const list = Object.entries(c.items).sort(([, a], [, b]) => b - a);
  if (!list.length) return "";
  return `<h3>${esc(title)}</h3><div class="costgrid">${list.map(([i, q]) => `<button class="costcell" data-item="${i}" title="${esc(itemName(data, i))}">${icon(i, 34)}<b>${Math.round(q).toLocaleString("en-US")}</b><small>${esc(itemName(data, i))}</small></button>`).join("")}</div>
    <p class="fine">From each building's build recipe in game data ${esc(data.version)}. Belts and pipes are counted at about 0.5 parts a metre and railway at one Steel Pipe and one Steel Beam per 12 m, so lengths are estimates.${c.missing.length ? ` Not counted: ${c.missing.map(esc).join(", ")}.` : ""}</p>`;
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
        <div class="kpi"><b>${q("Electric Locomotive") + q("Truck") + q("Fluid Truck") + q("Drone")}</b><small>vehicles</small></div>
        <div class="kpi"><b>${fmt(g.routes.reduce((a, r) => a + (r.power?.stations || 0), 0))} MW</b><small>stations and pumps</small></div>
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
        <h5>From node to factory</h5>
        ${chainHtml(r)}
        <h5>${!r.onSite && ["train", "truck", "drone"].includes(r.mode) ? "Timetable and loads" : "Throughput"}</h5>
        ${timetableHtml(r)}
        ${!r.onSite ? `<p class="mapjump"><button class="link" data-map-route="${r.id}">Show on the map</button></p>` : ""}
        ${r.names.length ? `<h5>Names</h5><div class="names">${r.names.map((n) => `<button class="name-chip" data-copy="${esc(n.name)}" title="Copy">${icon(buildingId(n.kind === "Storage" ? "Industrial Storage Container" : n.kind === "Fluid Buffer" ? "Fluid Buffer" : n.kind === "Train" ? "Electric Locomotive" : n.kind), 22)}<span><small>${esc(n.kind)}${n.where ? `, at ${esc(n.where)}` : ""}</small>${esc(n.name)}</span></button>`).join("")}</div>` : ""}
        <h5>Build it</h5>
        <ol class="build-steps">${r.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
        <h5>Parts for this route</h5>
        <table class="bill"><tbody>${billRows(r.parts.list())}</tbody></table>
        <details class="costfold"><summary>What these parts cost to craft</summary>${costHtml(r.parts.list(), "")}</details>
        ${!r.onSite && ["train", "truck", "drone"].includes(r.mode) ? galleryHtml(buildingId(stationBuilding(r.mode)), { max: 6, title: `${stationBuilding(r.mode)} in game (Satisfactory Wiki)` }) : ""}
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
    body.querySelectorAll("[data-map-route]").forEach((b) => b.addEventListener("click", () => {
      const r = lg.routes.find((x) => x.from === b.dataset.mapRoute);
      if (!r) return;
      map.frame([r.fromXY, r.toXY], 90);
      openPopup({ type: "route", key: r.from, data: r }, r.fromXY);
    }));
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
      ${costHtml(g.bill, "Parts to craft for all of it")}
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
    <p class="fine">Blueprints are written in the game's 1.0 format, which later versions also load. They contain machines with recipes and clock speeds set, splitters, mergers, belts, Power Pole Mk.2s and power lines; no foundations, so they snap onto your floor. Generated files are not checked in game by this site: if one fails to load, please <a href="${esc(discussionUrl("q-a", "Blueprint problem: ", { area: "Blueprints", link: shareLink().length <= 5000 ? shareLink() : "" }))}" target="_blank" rel="noopener">report it in Q&amp;A</a>.</p>`;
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
  if (t !== "select") closePopup();
  map.tool = t;
  $$(".maptools [data-tool]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tool === t));
  $("#node-opts").hidden = t !== "node";
  $("#measure-opts").hidden = t !== "measure";
  $("#map").className = `tool-${t}`;
  if (t !== "measure" && map.measure.length) { map.measure = []; map.draw(); }
  const hints = {
    box: state.planMode === "world" ? "Drag over nodes to mine them. Hold Alt or Shift to skip them instead." : "Drag over nodes to let the planner use them. Hold Alt or Shift to exclude them.",
    measure: "Click points to measure. Double-click removes the last point; right-click or Esc clears.",
    site: state.planMode === "world" ? "Click where the hub should go." : "Click where the factory should go.",
    node: "Click the map to add a custom node.",
  };
  const h = $("#tool-hint");
  h.textContent = hints[t] || "";
  h.hidden = !hints[t];
}

/* ---------- clicking the map ---------- */
function onMapClick(w, hit, p, e) {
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
  if (map.tool === "box") return;
  if (!hit) { closePopup(); if (map.selected) { map.selected = null; renderNodesTab(); map.draw(); } return; }
  if (hit.type === "node") {
    map.selected = hit.data;
    // world mining: in "pick" mode, or with Shift/Ctrl, a click adds or skips the node
    if (state.planMode === "world" && (state.world.sel.mode === "pick" || e?.shiftKey || e?.ctrlKey || e?.metaKey)) {
      toggleWorldNode(hit.data);
      worldSelectionChanged();
      flash(`${itemName(data, hit.data.resource)} node ${worldPickedSet().has(hit.data.id) ? "added" : "skipped"}.`);
    }
    renderNodesTab();
  }
  openPopup(hit, w);
}

/** Box select: mine/use or skip/exclude every visible node inside. */
function onMapBox(rect, remove) {
  const inside = allNodes().filter((n) => n.resource !== "Desc_Water_C" && map.visible(n) && n.x >= rect.minX && n.x <= rect.maxX && n.y >= rect.minY && n.y <= rect.maxY);
  if (!inside.length) return;
  if (state.planMode === "world") {
    for (const n of inside) toggleWorldNode(n, !remove);
    worldSelectionChanged();
    flash(`${inside.length} node${inside.length > 1 ? "s" : ""} ${remove ? "skipped" : "added"}.`);
  } else {
    const ids = new Set(inside.map((n) => n.id));
    state.excluded = remove ? [...new Set([...state.excluded, ...ids])] : state.excluded.filter((x) => !ids.has(x));
    save();
    flash(`${inside.length} node${inside.length > 1 ? "s" : ""} ${remove ? "excluded" : "included"}.`);
    if (plan) design(); else { renderNodesTab(); updateMap(); }
  }
}

function flash(text) {
  const el = $("#map-flash");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => { el.hidden = true; }, 2200);
}

function nodeKind(n) {
  if (n.custom) return "Custom node";
  return n.kind === "well" ? "Resource well satellite" : data.items[n.resource]?.liquid ? "Oil node" : "Miner node";
}

/** What a node gives at your miner tier and clock. */
function nodeOutput(n) {
  const liquid = !!data.items[n.resource]?.liquid;
  return nodeCapacity(data, n, state.minerTier, state.maxClock, liquid);
}

function onMapHover(w, hit, p) {
  const tip = $("#tooltip");
  const inside = w && w.x >= WORLD.minX && w.x <= WORLD.maxX && w.y >= WORLD.minY && w.y <= WORLD.maxY;
  $("#coords").textContent = inside ? `x ${Math.round(w.x)} m, y ${Math.round(w.y)} m` : "";
  if (!hit || !p || (popHit && popHit.type === hit.type && popHit.key === hit.key)) { tip.hidden = true; tipKey = null; return; }
  const key = `${hit.type}:${hit.key}`;
  if (tipKey !== key) { tipKey = key; fillTip(tip, hit); }
  tip.hidden = false;
  const wrap = $(".mapwrap").getBoundingClientRect();
  const x = Math.min(p.x + 16, wrap.width - tip.offsetWidth - 8);
  const y = Math.min(p.y + 16, wrap.height - tip.offsetHeight - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}

let tipKey = null;
function fillTip(tip, hit) {
  const t = (img, title, ...lines) => { tip.innerHTML = `${img}<b>${title}</b>${lines.filter(Boolean).map((l) => `<span>${l}</span>`).join("")}`; };
  if (hit.type === "node") {
    const node = hit.data;
    const used = map.used.get(node.id);
    const world = state.planMode === "world";
    const picked = world && map.pickSet?.has(node.id);
    t(icon(node.resource, 32, { eager: true }), `${esc(itemName(data, node.resource))}, ${node.purity}`,
      `${nodeKind(node)}${node.z !== undefined ? `, height ${node.z} m` : ""}`,
      used ? `Used: ${esc(data.extractors[used.extractor].name)} at ${Math.round(used.clock * 100)}%, ${fmt(used.rate)}/min` : `Up to ${fmt(nodeOutput(node).cap)}/min with your miners`,
      state.excluded.includes(node.id) ? "Excluded from plans" : "",
      saveSummary?.used.some((u) => u.id === node.id) ? `Already mined in your save (${esc(itemName(data, saveSummary.used.find((u) => u.id === node.id).by))})` : "",
      world ? (picked ? "Mined" : "Skipped") + (state.world.sel.mode === "pick" ? ": click to change" : ": Shift-click to change, click for details") : "Click for details");
  } else if (hit.type === "route") {
    const r = lg.routes.find((x) => x.from === hit.key);
    if (!r) { tip.innerHTML = ""; return; }
    const mode = r.chosen || r.best.mode;
    t(Object.keys(r.items).slice(0, 3).map((i) => icon(i, 22)).join(""), `Outpost ${esc(r.from)}: ${modeName(mode)}`,
      `${Object.entries(r.items).map(([i, v]) => `${fmt(v)}/min ${esc(shortName2(i))}`).join(", ")}`, `${(r.distance / 1000).toFixed(2)} km to the factory`, "Click for the route");
  } else if (hit.type === "station") {
    const d = hit.data;
    t(icon(buildingId(stationBuilding(d.route.mode)), 30), esc(d.name || "Station"), `${stationBuilding(d.route.mode)} at the ${d.end === "factory" ? "factory" : `outpost ${esc(d.route.id)}`}`, "Click to copy the name and more");
  } else if (hit.type === "factory") {
    t(icon("bld:Foundation 4m (FICSIT)", 30), esc(state.factoryName || "HQ"), lg ? `${bp?.placement ? `${bp.placement.side}×${bp.placement.side} m` : `${lg.platform.side}×${lg.platform.side} m`}, ${plan.steps.reduce((a, x) => a + x.count, 0)} machines` : "", "Click for the factory");
  } else if (hit.type === "woutpost") {
    const o = hit.data;
    t(Object.keys(o.items).slice(0, 3).map((i) => icon(i, 22)).join(""), `Outpost ${esc(o.id)}: ${o.mode === "train" ? "Train" : "Drones"}`,
      Object.entries(o.items).map(([i, v]) => `${fmt(v)}${data.items[i].liquid ? " m³" : ""}/min ${esc(shortName2(i))}`).join(", "),
      `${o.extraction.length} node${o.extraction.length > 1 ? "s" : ""}, ${((o.mode === "train" ? o.railPath : o.direct) / 1000).toFixed(1)} km`, "Click for the outpost");
  } else if (hit.type === "rail") {
    const e = hit.data;
    t(icon("bld:Railway", 30), `Railway, ${fmt(e.length)} m`, `${e.tracks > 1 ? `${e.tracks} track pairs` : "Double track"}, ${Math.round(e.trainsPerHour)} trains an hour each way`, `${Math.round(e.use * 100)}% of its capacity`, "Click for signals and details");
  } else if (hit.type === "power") {
    const p = hit.data;
    t(icon(p.generator, 30), `Power plant: ${p.count}× ${esc(data.buildings[p.generator].name)}`, `${fmt(p.capacity)} MW from ${fmt(p.fuel.rate)}${data.items[p.fuel.item].liquid ? " m³" : ""}/min ${esc(itemName(data, p.fuel.item))}`, `${fmt(p.line.length)} m of power line to the factory`, "Click for the plant");
  } else if (hit.type === "wstation") {
    const o = hit.data;
    t(icon("bld:Train Station", 30), esc(o.names.load), `${o.platforms.length} platform${o.platforms.length > 1 ? "s" : ""}: ${o.platforms.map((p) => esc(shortName2(p.res))).join(", ")}`, `${o.trains} train${o.trains > 1 ? "s" : ""}, one at the platforms at a time`, "Click for the station");
  } else if (hit.type === "junction") {
    const j = hit.data;
    t(icon("bld:Path Signal", 30), `${junctionName(j)}${j.id === "hub" ? ` at ${esc(worldPlan.hubName)}` : ` at outpost ${esc(j.id)}`}`, `${j.legs} ways, ${j.pathSignals} path and ${j.blockSignals} block signals`, "Click for the layout");
  } else if (hit.type === "otherfactory") {
    const o = others.find((x) => x.i === hit.key);
    if (o) t(icon(Object.keys(o.plan.targets)[0], 30), esc(o.name), Object.entries(o.plan.targets).map(([i, r]) => `${fmt(r)}/min ${esc(itemName(data, i))}`).join(", "), "Click to see it or switch to it");
  } else if (hit.type === "savefactory") {
    const f = hit.data;
    t(icon(topMachine(f), 30), `Your factory ${f.id}`, `${f.size} buildings: ${Object.entries(f.counts).sort(([, a], [, b]) => b - a).slice(0, 3).map(([k, v]) => `${v}× ${esc(itemName(data, k))}`).join(", ")}`, "Click for details");
  } else if (hit.type === "savestation") {
    t(icon("bld:Train Station", 30), esc(hit.data.name), "Train station in your save", `x ${hit.data.x}, y ${hit.data.y} m`);
  } else if (hit.type === "hub") {
    t(icon("bld:Train Station", 30), esc(worldPlan.hubName), `${worldPlan.counts.hubStations} train stations, ${worldPlan.counts.dronePorts / 2} drone ports`, "Click for the hub");
  }
}

function junctionName(j) {
  return { T: "T junction", cross: "Four-way interchange", roundabout: "Roundabout", end: "Station entry", split: "Branch junction", yard: "Hub yard" }[j.kind] || "Junction";
}

/** How to build a junction, in order. */
function junctionSteps(j) {
  const steps = [];
  if (j.kind === "roundabout") {
    steps.push(`Lay a one-way ring of about ${Math.round(RAIL.junctionRadius * 0.6 * 2)} m across; trains go round it anticlockwise (keeping right).`);
    steps.push(`Join each of the ${j.legs} lines to the ring: the arriving track merges into the ring, the leaving track splits off just before it.`);
    steps.push("Put a path signal (P) on every track just before it joins the ring, and a block signal (B) on every track just after it leaves.");
  } else if (j.kind === "yard") {
    steps.push(`Every line runs straight into the hub yard: ${j.station.stations} train stations side by side, one per outpost, each with its own track off the line that serves it.`);
    steps.push("Path signal (P) on every arriving track at the yard edge, block signal (B) on every leaving track. Trains from different lines never cross each other.");
  } else if (j.kind === "split") {
    steps.push(`The line towards the hub has ${j.legInfo[0].pairs} track pairs. Each pair carries on to one branch (straight through, no crossing), and the outermost pair also serves this outpost's station.`);
    steps.push("Path signal (P) on every arriving track where it splits or merges, block signal (B) on every leaving track.");
  } else if (j.kind === "end") {
    steps.push("Bring both tracks of the double track together into the station track with a crossover (two curves).");
    steps.push("Path signal (P) on the arriving track before the crossover; block signal (B) on the leaving track after it.");
  } else {
    steps.push(`Lay the ${j.legs} lines up to the junction as double track, trains keeping right.`);
    steps.push(`Connect every arriving track to every other leaving track with a curve (${j.legs * (j.legs - 1)} curves), as in the picture. Where curves cross, they cross flat.`);
    steps.push("Put a path signal (P) on every arriving track at the edge of the junction and a block signal (B) on every leaving track. The whole junction is one green block: a train enters only when its own path through is clear, so trains on other paths keep moving.");
  }
  if (j.station.bays) steps.push(`In front of the station, build ${j.station.bays} waiting bay${j.station.bays > 1 ? "s" : ""}: parallel tracks as long as a train, each entered through a path signal and left through a block signal, so a train waiting for the platform doesn't block the main line.`);
  else if (!j.station.hub) steps.push("One train serves this station, so it needs no waiting bay.");
  steps.push("Block signals on the open line: one at least every train length (see each rail segment), so the next train can follow as soon as the one ahead has left the block.");
  return steps;
}

/** The junction's layout, drawn large with the same style as the map. */
function drawJunctionDiagram(canvas, j) {
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 300, H = canvas.clientHeight || 230;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#11161b"; ctx.fillRect(0, 0, W, H);
  const net = worldPlan.network;
  const C = { x: W / 2, y: H / 2 };
  const info = j.legInfo;
  const others = info.filter((l) => l.edge != null).map((l) => { const e = net.edges[l.edge]; return e.from === j.point ? e.b : e.a; }).map((p) => ({ x: C.x + (p.x - j.at.x), y: C.y + (p.y - j.at.y) }));
  const dirs = legDirections(C, others);
  let n = 0;
  const legs = info.map((l) => ({ u: l.edge != null ? dirs.legs[n++] : dirs.station, pairs: l.pairs, role: l.role }));
  const maxPairs = Math.max(...legs.map((l) => l.pairs));
  const S = railScale(maxPairs > 3 ? 0.32 : 0.55);
  const R = Math.min(W, H) * (j.kind === "yard" ? 0.3 : 0.24);
  for (const [i, leg] of legs.entries()) {
    if (leg.role === "station" || leg.role === "yard") continue;
    const end = { x: C.x + leg.u.x * Math.max(W, H), y: C.y + leg.u.y * Math.max(W, H) };
    drawLine(ctx, C, end, { ra: R, rb: 0, pairs: leg.pairs, blocks: 3, key: `d${j.point}:${i}` }, S);
  }
  if (j.kind !== "yard") drawRailStation(ctx, C, legs[legs.length - 1], R, S, { length: 120, platforms: Math.min(6, j.station.platforms || 3), bays: j.station.bays || 0 });
  drawJunction(ctx, C, legs, R, S, { conn: j.conn, kind: j.kind, stations: j.station.stations });
  ctx.fillStyle = "rgba(232,236,240,.8)"; ctx.font = "600 11px Barlow, sans-serif";
  if (j.kind !== "yard") ctx.fillText("station", C.x + legs[legs.length - 1].u.x * (R + 70) - 16, C.y + legs[legs.length - 1].u.y * (R + 70) + 18);
}

/** The machine a factory from the save has most of. */
function topMachine(f) {
  return Object.entries(f.counts).sort(([, a], [, b]) => b - a)[0]?.[0] || "Desc_ConstructorMk1_C";
}

function stationBuilding(mode) {
  return { train: "Train Station", truck: "Truck Station", drone: "Drone Port" }[mode] || "Train Station";
}

/** Outposts and trains beyond one rail segment (towards the outposts). */
function railInfo(idx) {
  const edges = worldPlan.network.edges;
  const kids = new Map();
  for (const e of edges) { if (!kids.has(e.a)) kids.set(e.a, []); kids.get(e.a).push(e.b); }
  const outposts = [];
  const stack = [edges[idx].b];
  while (stack.length) { const p = stack.pop(); if (p.id) outposts.push(p); stack.push(...(kids.get(p) || [])); }
  const trains = outposts.reduce((a, o) => a + (o.trains || 0), 0);
  const perMin = outposts.reduce((a, o) => a + Object.values(o.items).reduce((x, y) => x + y, 0), 0);
  const trips = outposts.reduce((a, o) => a + (o.trains || 0) * (3600 / (o.trip || 3600)), 0);
  return { outposts, trains, perMin, tripsPerHour: trips };
}

/* ---------- popups ---------- */
let popHit = null;
function openPopup(hit, w) {
  popHit = { ...hit, anchor: popupAnchor(hit, w) };
  map.focus = { type: hit.type, key: hit.key };
  $("#tooltip").hidden = true;
  renderPopup();
  map.draw();
}
function closePopup() {
  if (!popHit) return;
  popHit = null;
  map.focus = null;
  $("#popup").hidden = true;
  map.draw();
}
function popupAnchor(hit, w) {
  if (hit.type === "node") return { x: hit.data.x, y: hit.data.y };
  if (hit.type === "factory") return state.site;
  if (hit.type === "hub") return worldPlan.hub;
  if (hit.type === "junction") return hit.data.at;
  if (hit.type === "savefactory" || hit.type === "savestation") return { x: hit.data.x, y: hit.data.y };
  if (hit.type === "otherfactory") return hit.data.lg.site;
  if (hit.type === "woutpost" || hit.type === "wstation") return { x: hit.data.x, y: hit.data.y };
  if (hit.type === "power") return hit.data.site;
  if (hit.type === "route") { const r = lg.routes.find((x) => x.from === hit.key); return r ? r.fromXY : w; }
  return { x: w.x, y: w.y };
}
function placePopup() {
  const el = $("#popup");
  if (!popHit || el.hidden) return;
  const s = map.toScreen(popHit.anchor);
  const W = el.offsetWidth, H = el.offsetHeight;
  const wrap = $(".mapwrap");
  const maxX = wrap.clientWidth - W - 8, maxY = wrap.clientHeight - H - 8;
  let x = s.x + 18, y = s.y - H / 2;
  if (x > maxX) x = s.x - W - 18;
  x = Math.max(8, Math.min(maxX, x));
  y = Math.max(54, Math.min(maxY, y));
  el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  el.classList.toggle("offscreen", s.x < -40 || s.y < -40 || s.x > wrap.clientWidth + 40 || s.y > wrap.clientHeight + 40);
}

function renderPopup() {
  const el = $("#popup");
  if (!popHit) { el.hidden = true; return; }
  const h = popHit;
  let html = "";
  const actions = [];
  const act = (id, label, cls = "") => actions.push(`<button class="btn small ${cls}" data-pa="${id}">${label}</button>`);
  if (h.type === "node") {
    const n = allNodes().find((x) => x.id === h.key) || h.data;
    const used = map.used.get(n.id);
    const out = nodeOutput(n);
    const world = state.planMode === "world";
    const picked = world && map.pickSet?.has(n.id);
    const excluded = state.excluded.includes(n.id);
    const wo = world && worldPlan?.outposts.find((o) => o.extraction.some((e) => e.node.id === n.id));
    html = `<header class="phead">${icon(n.resource, 44, { eager: true })}<div><h4>${esc(itemName(data, n.resource))}</h4>
        <p><span class="pur-badge ${n.purity}">${n.purity}</span> ${nodeKind(n)}</p></div></header>
      ${statRow([
        ["Position", `x ${n.x}, y ${n.y}${n.z !== undefined ? `, z ${n.z}` : ""} m`],
        ["Best output", `${fmt(out.cap)}${data.items[n.resource].liquid ? " m³" : ""}/min (${esc(data.extractors[out.extractor]?.name || "")}, ${Math.round(Math.min(state.maxClock, out.cap / out.base) * 100)}%)`],
        used && ["In the plan", `${fmt(used.rate)}/min at ${Math.round(used.clock * 100)}%`],
        wo && ["Outpost", `${esc(wo.id)} (${wo.mode === "train" ? "train" : "drones"})`],
      ])}
      ${world ? `<p class="pstate ${picked ? "on" : "off"}">${picked ? "Mined in this plan." : "Skipped."}</p>` : excluded ? '<p class="pstate off">Excluded from plans.</p>' : ""}`;
    if (world) act("toggle-world", picked ? "Skip this node" : "Mine this node", "accent");
    else act("toggle-ex", excluded ? "Include in plans" : "Exclude from plans");
    if (!world) act("site-here", "Build the factory here");
    if (world) act("hub-here", "Put the hub here");
    act("item", "About this resource", "ghost");
    if (wo) act("outpost", `Outpost ${wo.id}`, "ghost");
  } else if (h.type === "route") {
    const r = lg.routes.find((x) => x.from === h.key);
    const g = guide?.routes.find((x) => x.id === h.key);
    if (!r) { closePopup(); return; }
    const mode = r.chosen || r.best.mode;
    const chosen = r.options.find((o) => o.mode === mode);
    html = `<header class="phead">${icon(buildingId(vehicleOf(mode)), 44, { eager: true })}<div><h4>Outpost ${esc(r.from)}</h4><p>${modeDot(mode)}${modeName(mode)} to the factory</p></div></header>
      <div class="pitems">${Object.entries(r.items).map(([i, v]) => `<span class="ioi">${icon(i, 24)} <b>${fmt(v)}</b>${data.items[i].liquid ? " m³" : ""}/min ${esc(itemName(data, i))}</span>`).join("")}</div>
      ${statRow([
        ["Distance", `${(r.distance / 1000).toFixed(2)} km${g ? `, ${g.rise >= 0 ? "+" : ""}${g.rise} m height` : ""}`],
        chosen && ["Needs", esc(chosen.detail)],
        ["Nodes", `${lg.outposts.find((o) => o.id === r.from)?.extraction.length ?? "?"}`],
        r.route && (mode === "train" || mode === "truck") && ["Course", `${fmt(r.route.length)} m of ${mode === "train" ? "track" : "road"}${r.route.water ? `, ${fmt(r.route.water)} m over water` : ", all on land"}`],
      ].filter((x) => x && x[1]))}
      <p class="plabel">Move it by</p>
      <div class="pmodes">${r.options.map((o) => `<button class="pmode ${o.mode === mode ? "on" : ""}" data-pmode="${o.mode}" title="${esc(o.detail)}">${icon(buildingId(vehicleOf(o.mode)), 26)}<span>${modeName(o.mode)}</span><small>effort ${Math.round(o.effort)}</small></button>`).join("")}</div>`;
    act("open-route", "Build steps and parts", "accent");
    act("zoom-route", "Zoom to route", "ghost");
  } else if (h.type === "station") {
    const d = h.data;
    const b = stationBuilding(d.route.mode);
    html = `<header class="phead">${icon(buildingId(b), 44, { eager: true })}<div><h4>${esc(d.name || b)}</h4><p>${b} at the ${d.end === "factory" ? "factory" : `outpost ${esc(d.route.id)}`}</p></div></header>
      ${statRow([
        d.route.platforms?.length && ["Platforms", `${d.route.platforms.length} (${d.route.platforms.map((p) => esc(p.kind || p.item ? shortName2(p.item || "") : "")).filter(Boolean).join(", ") || "see the route"})`],
        ["Load or unload", d.end === "factory" ? "Unload" : "Load"],
      ].filter(Boolean))}
      ${galleryHtml(buildingId(b), { max: 4, title: "How it looks in game" })}`;
    act("copy-name", "Copy name", "accent");
    act("open-route", "Route details", "ghost");
  } else if (h.type === "factory") {
    const machines = plan ? plan.steps.reduce((a, x) => a + x.count, 0) : 0;
    const side = bp?.placement?.side || lg?.platform.side || 0;
    const floors = bp?.placement?.floors.length || lg?.platform.floors.length || 1;
    html = `<header class="phead">${icon("bld:Foundation 4m (FICSIT)", 44, { eager: true })}<div><h4>${esc(state.factoryName || "HQ")}</h4><p>Your factory</p></div></header>
      ${plan ? `<div class="pitems">${Object.entries(plan.machinesByType).map(([m, n]) => `<span class="ioi">${icon(m, 24)} <b>${n}×</b> ${esc(data.machines[m].name)}</span>`).join("")}</div>
      ${statRow([["Size", `${side}×${side} m, ${floors} floor${floors > 1 ? "s" : ""}`], ["Machines", machines], ["Power", `${fmt(lg.power.total)} MW`], ["Position", `x ${Math.round(state.site.x)}, y ${Math.round(state.site.y)} m`]])}` : "<p>Add what you want to make, then press Design my factory.</p>"}`;
    if (plan) { act("blueprints", "Blueprints", "accent"); act("machines", "Machines", "ghost"); }
    act("move-site", "Move factory", "ghost");
    act("zoom-here", "Zoom in", "ghost");
  } else if (h.type === "woutpost") {
    const o = worldPlan.outposts.find((x) => x.id === h.key) || h.data;
    const train = o.mode === "train";
    html = `<header class="phead">${icon(buildingId(train ? "Electric Locomotive" : "Drone"), 44, { eager: true })}<div><h4>Outpost ${esc(o.id)}</h4><p>${modeDot(o.mode)}${train ? "Train" : "Drones"} to ${esc(worldPlan.hubName)}</p></div></header>
      <div class="pitems">${Object.entries(o.items).map(([i, v]) => `<span class="ioi">${icon(i, 24)} <b>${fmt(v)}</b>${data.items[i].liquid ? " m³" : ""}/min ${esc(itemName(data, i))}</span>`).join("")}</div>
      ${statRow([
        ["Nodes", `${o.extraction.length} (${["pure", "normal", "impure"].map((p) => { const c = o.extraction.filter((e) => e.node.purity === p).length; return c ? `${c} ${p}` : ""; }).filter(Boolean).join(", ")})`],
        train ? ["Rail", `${(o.railPath / 1000).toFixed(1)} km to the hub, round trip ${Math.round(o.trip)} s`] : ["Flight", `${(o.direct / 1000).toFixed(1)} km, round trip ${Math.round(o.trip)} s`],
        train ? ["Trains", `${o.trains} × (2 locomotives + ${o.platforms.length} car${o.platforms.length > 1 ? "s" : ""})`] : ["Drones", `${o.drones}, ${o.drones} port${o.drones > 1 ? "s" : ""} at each end`],
        train && ["Platforms", o.platforms.map((p) => `${shortName2(p.res)}${p.fluid ? " (fluid)" : ""}`).join(", ")],
        ["Miner power", `${fmt(o.extraction.reduce((a, e) => a + data.extractors[e.extractor].power * Math.pow(e.clock, 1.321929), 0))} MW`],
      ].filter(Boolean))}
      <p class="plabel">Names</p>
      <div class="names">${Object.entries(o.names).map(([k, v]) => `<button class="name-chip" data-pcopy="${esc(v)}">${icon(buildingId(k === "train" ? "Electric Locomotive" : train ? "Train Station" : "Drone Port"), 20)}<span><small>${k === "load" ? "here" : k === "unload" ? `at ${esc(worldPlan.hubName)}` : "train"}</small>${esc(v)}</span></button>`).join("")}</div>`;
    act("skip-outpost", "Skip this outpost", "");
    if (train && T) act("outpost-bp", "Station blueprints", "accent");
    act("outpost-list", "Show in list", "ghost");
  } else if (h.type === "power") {
    html = `<header class="phead">${icon(pw.generator, 44, { eager: true })}<div><h4>Power plant</h4><p>For ${esc(state.factoryName || "HQ")}: ${fmt(pw.demand)} MW needed</p></div></header>${powerHtml()}`;
  } else if (h.type === "wstation") {
    const o = worldPlan.outposts.find((x) => x.id === h.key) || h.data;
    const j = worldPlan.network.junctions.find((x) => x.id === o.id);
    const bays = j?.station?.bays || 0;
    const head = Math.round(o.trip / Math.max(1, o.trains));
    const len = trainLength(o.platforms.length);
    html = `<header class="phead">${icon("bld:Train Station", 44, { eager: true })}<div><h4>${esc(o.names.load)}</h4><p>Loading station at outpost ${esc(o.id)}; unloads at ${esc(worldPlan.hubName)}</p></div></header>
      <p class="plabel">Platforms, from the Train Station back (one per freight car)</p>
      <ol class="stplat">${o.platforms.map((p, i) => `<li>${icon(p.fluid ? "bld:Fluid Freight Platform" : "bld:Freight Platform", 22)}${icon(p.res, 22)}<span><b>${i + 1}.</b> ${esc(itemName(data, p.res))}${p.fluid ? " (fluid)" : ""} <small>${fmt(p.rate)}${p.fluid ? " m³" : ""}/min</small></span></li>`).join("")}</ol>
      ${statRow([
        ["Trains", `${o.trains} on this line, each ${o.platforms.length} car${o.platforms.length > 1 ? "s" : ""} (about ${fmt(len)} m long)`],
        ["Timetable", `a train about every ${head} s; ${Math.round(o.trip)} s round trip, 30 s at each platform`],
        ["Waiting", bays ? `${bays} waiting bay${bays > 1 ? "s" : ""} beside the arriving track, each ${fmt(len)} m: the next train waits there, never on the main line` : "one train on this line, no waiting bay needed"],
        ["Signals", `path signal at the entry${bays ? ` and at the end of each bay (${bays + 1})` : ""}, block signal after the platforms and where the loop rejoins`],
        ["Turning", "a loop at the far end, so trains with one locomotive leave the way they came"],
      ])}
      <p class="hint-text">On the map: blue track arrives, orange leaves loaded; trains fill up at the yellow platform track and the next one waits its turn.</p>`;
    if (T) act("outpost-bp", "Station blueprints", "accent");
    act("kit-station", "Build it with the Rail kit", "");
    act("zoom-here", "Zoom in", "ghost");
  } else if (h.type === "rail") {
    const e = h.data;
    html = `<header class="phead">${icon("bld:Railway", 44, { eager: true })}<div><h4>Railway</h4><p>${e.tracks > 1 ? `${e.tracks} track pairs side by side` : "Double track"}, trains keep right</p></div></header>
      ${statRow([
        ["Length", `${fmt(e.length)} m of route, ${fmt(e.length * 2 * e.tracks)} m of track`],
        ["Leads to", e.outposts.map(esc).join(", ")],
        ["Traffic", `${Math.round(e.trainsPerHour)} trains an hour each way, longest ${Math.round(e.trainLength)} m`],
        ["Blocks", `${e.blocks} per track, about ${fmt(e.length / e.blocks)} m each (at least ${e.blockLength} m so a whole train fits)`],
        ["Signals", `${e.blockSignals} block signals on this stretch`],
        ["Capacity", `a train every ${Math.round(e.headway)} s per track: ${Math.round(e.capacity)} an hour, ${Math.round(e.use * 100)}% used`],
        worldPlan.network.rail.routed && ["Course", `${e.bridge ? `${fmt(e.bridge)} m on bridges over water` : "all on land"}; height change about ${e.rise >= 0 ? "+" : ""}${e.rise} m${e.grade > 0.12 ? "; steep ground on the way: use ramps or pillars" : ""}`],
      ].filter(Boolean))}
      <p class="hint-text">${e.tracks > 1 ? `One track pair can't carry ${Math.round(e.trainsPerHour)} trains an hour, so this stretch gets ${e.tracks} pairs. Split the traffic at the junctions: give each pair its own outposts.` : "Block signals split the line so several trains can follow each other safely: a train only enters a block when it is empty."}</p>`;
    act("zoom-rail", "Zoom to segment", "ghost");
  } else if (h.type === "junction") {
    const j = h.data;
    html = `<header class="phead">${icon("bld:Path Signal", 44, { eager: true })}<div><h4>${junctionName(j)}</h4><p>${j.id === "hub" ? `At ${esc(worldPlan.hubName)}` : `At outpost ${esc(j.id)}`}, ${j.legs} ways</p></div></header>
      <canvas class="jdiagram" width="300" height="230" aria-label="Track layout of this junction"></canvas>
      <p class="jlegend"><span class="sigdot p">P</span> path signal <span class="sigdot b">B</span> block signal <i class="jg"></i> junction block</p>
      ${statRow([
        ["Signals", `${j.pathSignals} path, ${j.blockSignals} block`],
        ["Track", `about ${fmt(j.track)} m inside the junction`],
        j.station.bays ? ["Waiting bays", `${j.station.bays}, so ${j.station.trains} trains can queue off the main line`] : null,
      ].filter(Boolean))}
      <ol class="build-steps small">${junctionSteps(j).map((x) => `<li>${esc(x)}</li>`).join("")}</ol>`;
    act("zoom-here", "Zoom in", "ghost");
  } else if (h.type === "otherfactory") {
    const o = others.find((x) => x.i === h.key);
    if (!o) { closePopup(); return; }
    const machines = o.plan.steps.reduce((a, x) => a + x.count, 0);
    html = `<header class="phead">${icon(Object.keys(o.plan.targets)[0], 44, { eager: true })}<div><h4>${esc(o.name)}</h4><p><i class="mode-dot" style="background:${o.colour}"></i> Another of your factories</p></div></header>
      <div class="pitems">${Object.entries(o.plan.targets).map(([i, r]) => `<span class="ioi">${icon(i, 24)} <b>${fmt(r)}</b>/min ${esc(itemName(data, i))}</span>`).join("")}</div>
      ${statRow([["Machines", machines], ["Power", `${fmt(o.lg.power.total)} MW`], ["Nodes", `${o.lg.extraction.length}, ${o.lg.routes.length} routes`], ["Position", `x ${Math.round(o.lg.site.x)}, y ${Math.round(o.lg.site.y)} m`]])}`;
    act("switch-factory", `Edit ${esc(o.name)}`, "accent");
  } else if (h.type === "savefactory") {
    const f = h.data;
    const recs = Object.entries(f.recipes).sort(([, a], [, b]) => b - a).slice(0, 8);
    html = `<header class="phead">${icon(topMachine(f), 44, { eager: true })}<div><h4>Your factory ${f.id}</h4><p>From your save, ${f.size} buildings</p></div></header>
      <div class="pitems">${Object.entries(f.counts).sort(([, a], [, b]) => b - a).map(([k, v]) => `<span class="ioi">${icon(k, 24)} <b>${v}×</b> ${esc(itemName(data, k))}</span>`).join("")}</div>
      ${recs.length ? `<p class="plabel">Making</p><div class="pitems">${recs.map(([r, v]) => { const rec = data.recipes[r]; return rec ? `<span class="ioi">${icon(rec.out[0][0], 22)} ${esc(rec.name)} <small>(${v} machine${v > 1 ? "s" : ""})</small></span>` : ""; }).join("")}</div>` : ""}
      ${statRow([["Area", `${fmt(f.maxX - f.minX)} × ${fmt(f.maxY - f.minY)} m`], ["Centre", `x ${f.x}, y ${f.y} m`]])}`;
    if (state.planMode === "factory") act("site-here", "Plan on this site (track progress)", "accent");
    if (state.planMode === "factory") act("site-next", "Build my next factory beside it", "");
    act("zoom-save", "Zoom in", "ghost");
  } else if (h.type === "savestation") {
    const st = h.data;
    html = `<header class="phead">${icon("bld:Train Station", 44, { eager: true })}<div><h4>${esc(st.name)}</h4><p>Train station in your save</p></div></header>
      ${statRow([["Position", `x ${st.x}, y ${st.y}, z ${st.z} m`]])}`;
    act("copy-name-save", "Copy name", "ghost");
  } else if (h.type === "hub") {
    const w = worldPlan;
    const res = Object.entries(w.resources).sort(([, a], [, b]) => b - a);
    html = `<header class="phead">${icon("bld:Train Station", 44, { eager: true })}<div><h4>${esc(w.hubName)}</h4><p>Where everything arrives</p></div></header>
      <div class="pitems">${res.map(([i, v]) => `<span class="ioi">${icon(i, 24)} <b>${fmt(v)}</b>${data.items[i].liquid ? " m³" : ""}/min</span>`).join("")}</div>
      ${statRow([["Train stations", w.counts.hubStations], ["Platforms", w.counts.hubPlatforms], ["Drone ports", w.counts.dronePorts / 2], ["Position", `x ${w.hub.x}, y ${w.hub.y} m`]])}`;
    if (T && worldVariants().length) act("all-bp", "All station blueprints", "accent");
    act("move-hub", "Move hub", "ghost");
    act("world-tab", "World plan", "ghost");
  }
  el.innerHTML = `<button class="pclose" data-pa="close" aria-label="Close">×</button>${html}<div class="pactions">${actions.join("")}</div><p class="copy-msg" id="pop-msg" role="status"></p>`;
  el.hidden = false;
  if (h.type === "junction") drawJunctionDiagram(el.querySelector(".jdiagram"), h.data);
  placePopup();
  el.querySelectorAll("[data-pa]").forEach((b) => b.addEventListener("click", () => popupAction(b.dataset.pa, b)));
  if (h.type === "power") bindPower();
  el.querySelectorAll("[data-pmode]").forEach((b) => b.addEventListener("click", () => {
    state.routeOverrides[h.key] = b.dataset.pmode;
    lg.routes.find((x) => x.from === h.key).chosen = b.dataset.pmode;
    save(); renderTransport(); updateMap(); showDesignCard(true); renderPopup();
  }));
  el.querySelectorAll("[data-pcopy]").forEach((b) => b.addEventListener("click", () => popCopy(b.dataset.pcopy)));
}

function vehicleOf(mode) {
  return { belt: "Conveyor Belt Mk.5", pipe: "Pipeline Mk.2", train: "Electric Locomotive", truck: "Truck", drone: "Drone" }[mode];
}

async function popCopy(text) {
  const msg = $("#pop-msg");
  try { await navigator.clipboard.writeText(text); msg.textContent = `Copied "${text}".`; } catch { msg.textContent = "Your browser blocked the clipboard."; }
}

function popupAction(a, btn) {
  const h = popHit;
  if (!h) return;
  switch (a) {
    case "close": closePopup(); break;
    case "toggle-world": toggleWorldNode(h.data); worldSelectionChanged(); renderPopup(); break;
    case "toggle-ex": {
      const id = h.key;
      state.excluded = state.excluded.includes(id) ? state.excluded.filter((x) => x !== id) : [...state.excluded, id];
      save();
      if (plan) design(); else { renderNodesTab(); updateMap(); }
      renderPopup();
      break;
    }
    case "site-here": state.site = { x: h.data.x, y: h.data.y }; state.autoSite = false; save(); closePopup(); if (state.targets.length) design(); else updateMap(); break;
    case "hub-here":
      state.world.hub = { x: h.data.x, y: h.data.y }; state.world.hubMode = "custom";
      $('input[name="hubmode"][value="custom"]').checked = true; syncHubHint(); save(); closePopup(); planWorld(true); break;
    case "item": showItem(h.data.resource); break;
    case "outpost": {
      const o = worldPlan.outposts.find((x) => x.extraction.some((e) => e.node.id === h.key));
      if (o) openPopup({ type: "woutpost", key: o.id, data: o }, o);
      break;
    }
    case "open-route": {
      const id = h.type === "station" ? h.data.route.id : h.key;
      logiView = "routes"; openRoute = id; goSub("transport"); renderTransport();
      break;
    }
    case "zoom-route": { const r = lg.routes.find((x) => x.from === h.key); map.frame([r.fromXY, r.toXY], 90); break; }
    case "copy-name": popCopy(h.data.name || ""); break;
    case "blueprints": goSub("platform"); break;
    case "machines": goSub("steps"); break;
    case "move-site": closePopup(); setTool("site"); break;
    case "move-hub": closePopup(); setTool("site"); break;
    case "zoom-here": map.flyTo(h.anchor, Math.max(map.view.scale * 2.5, 1.5)); break;
    case "zoom-rail": map.frame([h.data.a, h.data.b], 90); break;
    case "skip-outpost": {
      const o = h.data;
      for (const e of o.extraction) toggleWorldNode(e.node, false);
      closePopup();
      worldSelectionChanged();
      flash(`Outpost ${o.id} skipped: ${o.extraction.length} node${o.extraction.length > 1 ? "s" : ""}.`);
      break;
    }
    case "outpost-bp": {
      const o = h.data;
      const list = worldVariants().filter((v) => v.uses.some((u) => u.outpost === o.id))
        .map((v) => ({ name: stationName(v), st: v.st, desc: `Satismapdesign station for outpost ${o.id}: ${v.load ? "loading" : "unloading"}, ${v.platforms.length} platforms.` }));
      downloadStations(btn, list, `${state.world.hubName} outpost ${o.id} stations.zip`);
      break;
    }
    case "all-bp": downloadStations(btn); break;
    case "kit-station": {
      const o = h.data;
      kitStation = { platforms: Math.min(8, o.platforms.length), cargo: o.platforms.every((p) => p.fluid) ? "fluid" : "solid" };
      closePopup();
      showView("railkit");
      requestAnimationFrame(() => [...document.querySelectorAll("#railkit h2")].find((x) => x.textContent === "Stations")?.scrollIntoView({ behavior: "smooth", block: "start" }));
      break;
    }
    case "outpost-list": {
      goSub("world");
      const d = $(`#wo-${h.key}`);
      if (d) { d.open = true; d.scrollIntoView({ block: "center", behavior: "smooth" }); d.classList.add("pulse"); setTimeout(() => d.classList.remove("pulse"), 1600); }
      break;
    }
    case "world-tab": goSub("world"); break;
    case "site-next": {
      // just outside the existing factory, on the side facing the map centre
      const f = h.data;
      const half = Math.max(f.maxX - f.minX, f.maxY - f.minY) / 2 + 150;
      const dx = WORLD_CENTRE.x - f.x, dy = WORLD_CENTRE.y - f.y, d = Math.hypot(dx, dy) || 1;
      state.site = { x: Math.round(f.x + (dx / d) * half), y: Math.round(f.y + (dy / d) * half) };
      state.autoSite = false; save(); closePopup();
      if (state.targets.length) design({ frame: true }); else { updateMap(); flash("Factory site set beside your factory. Add what to make and press Design."); }
      break;
    }
    case "site-here": {
      const f = h.data;
      state.site = { x: Math.round(f.x), y: Math.round(f.y) };
      state.autoSite = false; save(); closePopup();
      if (state.targets.length) design({ frame: true }); else { updateMap(); flash("Factory site set on your factory. Add what it makes and press Design: the Summary then shows how much of it is built."); }
      break;
    }
    case "switch-factory": switchFactory(h.key); break;
    case "zoom-save": map.frame([{ x: h.data.minX, y: h.data.minY }, { x: h.data.maxX, y: h.data.maxY }], 60); break;
    case "copy-name-save": popCopy(h.data.name); break;
  }
}

/** Follow the ground for routes that run on rails or roads (around lakes, along gentle slopes). */
function routeLogistics() {
  if (!terrain || !lg) return;
  for (const r of lg.routes) if (r.distance > 150) r.route = routePath(terrain.grid, terrain.elev, r.fromXY, r.toXY);
}

/* ---------- the player's save ---------- */
function bindSave() {
  try { const raw = localStorage.getItem(SAVE_STORE); if (raw) saveSummary = JSON.parse(raw); } catch { /* storage blocked */ }
  fetch("data/schematics.json").then((r) => r.json()).then((t) => { schematicTable = t; renderSaveInfo(); }).catch(() => {});
  $("#save-file").addEventListener("change", (e) => { const f = e.target.files[0]; if (f) loadSave(f); e.target.value = ""; });
  renderSaveInfo();
}

function loadSave(file) {
  const msg = $("#save-progress");
  if (!/\.sav$/i.test(file.name)) { msg.textContent = "That isn't a .sav file."; return; }
  msg.textContent = `Reading ${file.name} (${(file.size / 1048576).toFixed(1)} MB)…`;
  const worker = new Worker(new URL("./saveworker.js", import.meta.url), { type: "module" });
  file.arrayBuffer().then((buffer) => {
    worker.postMessage({ buffer, name: file.name, nodes: worldNodes.map(({ id, x, y, resource, kind }) => ({ id, x, y, resource, kind })) }, [buffer]);
  });
  worker.onmessage = (e) => {
    const d = e.data;
    if (d.type === "progress") { msg.textContent = d.text; return; }
    worker.terminate();
    if (d.type === "error") { msg.textContent = `Could not read this save: ${d.message}. Saves from game 1.0 and later work; modded saves may not.`; return; }
    saveSummary = { ...d.summary, file: file.name, loadedAt: new Date().toISOString() };
    try { localStorage.setItem(SAVE_STORE, JSON.stringify(saveSummary)); } catch { /* too big or blocked: keep it for this visit */ }
    msg.textContent = "";
    state.hintSeen = true; $("#first-hint").hidden = true; save();
    renderSaveInfo();
    renderNodesTab();
    renderStage();
    if (plan && state.planMode === "factory") renderSummary();
    if (worldPlan && state.planMode === "world") renderWorld();
    updateMap();
    if (saveSummary.factories.length) map.frame(saveSummary.factories.map((f) => ({ x: f.x, y: f.y })), 60);
    flash(`${saveSummary.name}: ${saveSummary.used.length} mined nodes, ${saveSummary.factories.length} factories found.`);
  };
  worker.onerror = (e) => { msg.textContent = `Could not read this save: ${e.message || "the reader stopped"}.`; worker.terminate(); };
}

function saveUnlocks() {
  return saveSummary && schematicTable ? unlocksFromSchematics(saveSummary.schematics, schematicTable, data) : null;
}

function renderSaveInfo() {
  const el = $("#save-info");
  if (!saveSummary) return;
  const s = saveSummary;
  const u = saveUnlocks();
  const yes = (b, t) => `<span class="unl ${b ? "on" : "off"}">${t}</span>`;
  el.innerHTML = `<div class="savecard">
      <b>${esc(s.name)}</b><small>${s.playHours} h played · ${esc(s.file || "")}</small>
      <div class="savestats">
        <span><b>${s.used.length}</b> nodes mined</span>
        <span><b>${s.factories.length}</b> factories</span>
        <span><b>${s.stations.length}</b> train stations</span>
        <span><b>${(s.vehicles.locomotives || 0) + (s.vehicles.trucks || 0) + (s.vehicles.drones || 0)}</b> vehicles</span>
      </div>
      ${u ? `<p class="unls">${yes(true, `Miner Mk.${u.minerTier}`)} ${yes(u.train, "Trains")} ${yes(u.truck, "Trucks")} ${yes(u.drone, "Drones")} ${yes(u.alts.length, `${u.alts.length} alternate recipes`)}</p>
      <button class="btn small accent" id="save-apply">Use my unlocks</button>` : ""}
      <label class="check"><input type="checkbox" id="save-avoid" ${state.saveOpts.avoidUsed ? "checked" : ""}> Skip the ${s.used.length} nodes I already mine</label>
      <label class="check"><input type="checkbox" id="save-show" ${state.saveOpts.show ? "checked" : ""}> Show my factories, railways and stations on the map</label>
      <button class="btn small ghost" id="save-forget">Forget this save</button>
    </div>`;
  $("#save-apply")?.addEventListener("click", () => {
    state.minerTier = u.minerTier;
    state.tech = { ...state.tech, train: u.train, truck: u.truck, drone: u.drone };
    if (u.alts.length) { state.recipeMode = "custom"; state.alts = [...new Set([...u.alts])]; }
    state.world.train = u.train || !u.drone; state.world.drone = u.drone;
    save(); syncInputs(); renderAltList();
    flash(`Set: Miner Mk.${u.minerTier}, ${["train", "truck", "drone"].filter((k) => u[k]).join(", ") || "no vehicles"}${u.alts.length ? `, ${u.alts.length} alternate recipes` : ""}.`);
  });
  $("#save-avoid").addEventListener("change", (e) => { state.saveOpts.avoidUsed = e.target.checked; save(); renderNodesTab(); if (plan) design(); else updateMap(); });
  $("#save-show").addEventListener("change", (e) => { state.saveOpts.show = e.target.checked; save(); updateMap(); });
  $("#save-forget").addEventListener("click", () => {
    saveSummary = null;
    try { localStorage.removeItem(SAVE_STORE); } catch { /* ignore */ }
    el.innerHTML = '<p class="hint-text" style="margin-top:0">Save forgotten. Load another one any time.</p>';
    renderNodesTab(); renderStage(); updateMap();
  });
}

/* ---------- map search ---------- */
function searchIndex() {
  const out = [];
  for (const r of mineableResources()) out.push({ kind: "Resource", label: itemName(data, r), icon: r, go: () => {
    const ns = allNodes().filter((n) => n.resource === r);
    if (state.hidden.includes(r)) { state.hidden = state.hidden.filter((x) => x !== r); save(); renderChips(); updateMap(); }
    map.frame(ns, 60);
    flash(`${ns.length} ${itemName(data, r)} nodes.`);
  } });
  if (saveSummary && state.saveOpts.show) {
    for (const f of saveSummary.factories) out.push({ kind: "Your factory", label: `Your factory ${f.id} (${f.size} buildings)`, icon: topMachine(f), go: () => { map.frame([{ x: f.minX, y: f.minY }, { x: f.maxX, y: f.maxY }], 60); openPopup({ type: "savefactory", key: f.id, data: f }, f); } });
    saveSummary.stations.forEach((st, i) => out.push({ kind: "Your station", label: st.name, icon: "bld:Train Station", go: () => { map.flyTo(st, Math.max(map.view.scale, 1)); openPopup({ type: "savestation", key: i, data: st }, st); } }));
  }
  if (state.planMode === "world" && worldPlan) {
    out.push({ kind: "Hub", label: worldPlan.hubName, icon: "bld:Train Station", go: () => { map.flyTo(worldPlan.hub, 1); openPopup({ type: "hub", key: "hub", data: worldPlan }, worldPlan.hub); } });
    for (const o of worldPlan.outposts) {
      const go = () => { map.flyTo(o, Math.max(map.view.scale, 0.8)); openPopup({ type: "woutpost", key: o.id, data: o }, o); };
      out.push({ kind: "Outpost", label: `${o.id} ${o.label}`, icon: Object.keys(o.items)[0], go });
      const goStation = () => { map.flyTo(o, Math.max(map.view.scale, 1.6)); openPopup({ type: "wstation", key: o.id, data: o }, o); };
      for (const [k, n] of Object.entries(o.names)) out.push({ kind: o.mode === "train" ? "Station" : "Drone port", label: n, icon: o.mode === "train" ? "bld:Train Station" : "bld:Drone Port", go: o.mode === "train" && k === "load" ? goStation : go });
    }
  }
  if (state.planMode === "factory") for (const o of others) out.push({ kind: "Factory", label: o.name, icon: Object.keys(o.plan.targets)[0], go: () => { map.flyTo(o.lg.site, Math.max(map.view.scale, 0.8)); openPopup({ type: "otherfactory", key: o.i, data: o }, o.lg.site); } });
  if (state.planMode === "factory" && lg) {
    if (state.site) out.push({ kind: "Factory", label: state.factoryName || "HQ", icon: "bld:Foundation 4m (FICSIT)", go: () => { map.flyTo(state.site, Math.max(map.view.scale, 1)); openPopup({ type: "factory", key: "factory" }, state.site); } });
    for (const r of lg.routes) {
      const go = () => { map.frame([r.fromXY, r.toXY], 90); openPopup({ type: "route", key: r.from, data: r }, r.fromXY); };
      out.push({ kind: "Outpost", label: `${r.from} ${Object.keys(r.items).map((i) => shortName2(i)).join(", ")}`, icon: Object.keys(r.items)[0], go });
    }
    for (const n of guide?.names || []) {
      const r = lg.routes.find((x) => x.from === n.route);
      if (r) out.push({ kind: n.kind, label: n.name, icon: buildingId(n.kind === "Storage" ? "Industrial Storage Container" : n.kind === "Train" ? "Electric Locomotive" : n.kind), go: () => { map.frame([r.fromXY, r.toXY], 90); openPopup({ type: "route", key: r.from, data: r }, r.fromXY); } });
    }
  }
  return out;
}
function runSearch() {
  const q = $("#map-search").value.trim().toLowerCase();
  const list = $("#map-results");
  if (!q) { list.hidden = true; return; }
  const m = q.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  const hits = m ? [{ kind: "Go to", label: `x ${m[1]}, y ${m[2]} m`, icon: null, go: () => { const p = { x: +m[1], y: +m[2] }; map.measure = []; map.flyTo(p, Math.max(map.view.scale, 1)); } }] : [];
  const idx = searchIndex();
  hits.push(...idx.filter((e) => e.label.toLowerCase().startsWith(q)), ...idx.filter((e) => !e.label.toLowerCase().startsWith(q) && (e.label.toLowerCase().includes(q) || e.kind.toLowerCase().includes(q))));
  searchHits = hits.slice(0, 12);
  list.innerHTML = searchHits.length ? searchHits.map((e, i) => `<li role="option" data-i="${i}" aria-selected="${i === 0}">${e.icon ? icon(e.icon, 22) : '<span class="ic-blank"></span>'}<span>${esc(e.label)}</span><small>${esc(e.kind)}</small></li>`).join("") : '<li class="empty">Nothing found. Try a resource, outpost letter, station name or "x, y".</li>';
  list.hidden = false;
}
let searchHits = [];
function bindSearch() {
  const input = $("#map-search"), list = $("#map-results");
  input.addEventListener("input", runSearch);
  input.addEventListener("focus", runSearch);
  input.addEventListener("keydown", (e) => {
    const items = [...list.querySelectorAll("li[data-i]")];
    let i = items.findIndex((li) => li.getAttribute("aria-selected") === "true");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      i = e.key === "ArrowDown" ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
      items.forEach((li, j) => li.setAttribute("aria-selected", j === i));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (searchHits[Math.max(0, i)]) { searchHits[Math.max(0, i)].go(); list.hidden = true; input.blur(); }
    } else if (e.key === "Escape") { list.hidden = true; input.blur(); }
  });
  list.addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (!li) return;
    e.preventDefault();
    searchHits[+li.dataset.i].go();
    list.hidden = true;
    input.blur();
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".mapsearch")) list.hidden = true; });
}

/* ---------- map style ---------- */
function bindMapStyle() {
  const o = state.mapOpts;
  map.opts = { grid: o.grid, labels: o.labels, icons: o.icons, animate: o.animate, trackColours: o.trackColours };
  $$('input[name="trackcol"]').forEach((r) => {
    r.checked = r.value === o.trackColours;
    r.addEventListener("change", () => { o.trackColours = r.value; map.opts.trackColours = r.value; save(); renderLegend(); map.draw(); });
  });
  $$('input[name="maplayer"]').forEach((r) => {
    r.checked = r.value === o.layer;
    r.addEventListener("change", () => { o.layer = r.value; map.setLayer(r.value); save(); });
  });
  for (const k of ["grid", "labels", "icons", "animate"]) {
    const c = $(`#opt-${k}`);
    c.checked = o[k];
    c.addEventListener("change", () => { o[k] = c.checked; map.opts[k] = c.checked; save(); map.draw(); });
  }
  map.setLayerInfo("biome", mapImage("biome"));
  map.setLayer(o.layer);
}

function updateMap() {
  tipKey = null;
  map.nodes = allNodes();
  const world = state.planMode === "world";
  const worldOn = world && worldPlan;
  map.world = worldOn ? worldPlan : null;
  map.pickSet = world ? worldPickedSet() : null;
  map.used = new Map(((worldOn ? worldPlan.extraction : !world ? lg?.extraction : null) || []).map((e) => [e.node.id, e]));
  map.excluded = new Set(state.excluded);
  map.saveLayer = saveSummary && state.saveOpts.show ? saveSummary : null;
  map.others = world ? [] : others.map((o) => ({ i: o.i, name: o.name, colour: o.colour, lg: o.lg, side: o.lg.platform.side }));
  map.supply = !world && lg?.supply && Object.keys(lg.supply.items).length ? lg.supply : null;
  map.power = !world && lg ? pw : null;
  map.saveUsed = new Set(saveSummary ? saveSummary.used.map((u) => u.id) : []);
  map.hidden = new Set(state.hidden);
  map.onlyUsed = state.onlyUsed;
  map.logistics = world ? null : lg;
  map.site = world ? null : state.site;
  map.placement = world ? null : bp?.placement || null;
  map.guide = !world && lg ? guide : null;
  // a popup whose object went away closes
  if (popHit) {
    const gone = (popHit.type === "route" && (!lg || world || !lg.routes.some((r) => r.from === popHit.key)))
      || (["woutpost", "rail", "hub"].includes(popHit.type) && !worldOn)
      || (popHit.type === "woutpost" && worldOn && !worldPlan.outposts.some((o) => o.id === popHit.key))
      || (popHit.type === "factory" && world)
      || (popHit.type === "station" && (world || !lg))
      || (popHit.type === "power" && (world || !pw?.ok))
      || ((popHit.type === "savefactory" || popHit.type === "savestation") && !map.saveLayer)
      || (popHit.type === "otherfactory" && !others.some((o) => o.i === popHit.key));
    if (gone) closePopup(); else renderPopup();
  }
  map.draw();
}

function renderLegend() {
  $("#legend").innerHTML =
    Object.entries(MODE_COLORS).map(([m, c]) => `<span><i style="border-color:${c}"></i>${modeName(m)}</span>`).join("") +
    `<span><i style="border-color:#ffb547;border-top-width:9px"></i>Factory</span>` +
    (state.mapOpts?.trackColours !== "blocks" ? `<span><i style="border-color:#ff9f43"></i>Track to the hub (loaded)</span><span><i style="border-color:#4aa3ff"></i>Track away (empty)</span>` : "") +
    `<span><b class="sigdot p">P</b>Path signal</span><span><b class="sigdot b">B</b>Block signal</span><span><i style="border-color:#3ddc47;border-top-width:6px"></i>Junction</span>`;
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
