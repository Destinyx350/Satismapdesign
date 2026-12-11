// Item and machine reference views: every item, every recipe, and the
// input/output rates of each machine at 100%, at 250% and fully maxed out.
import { machineRates, machinePower, recipesFor, recipesUsing, SLOOP_SLOTS, BELTS, PIPES } from "./planner.js";
import { fmt } from "./map.js";
import { PURITY } from "./logistics.js";
import { icon, galleryHtml } from "./icons.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function itemName(data, id) {
  return data.items[id]?.name || data.machines[id]?.name || data.extractors[id]?.name || data.generators[id]?.name || id;
}

function unit(data, id) {
  return data.items[id]?.liquid ? "m³/min" : "/min";
}

function itemLink(data, id, size = 24) {
  return `<span class="ioi">${icon(id, size)}<button class="link" data-item="${id}">${esc(itemName(data, id))}</button></span>`;
}

/** A recipe card with rates at 100%, 250%, and 250% + full somersloops. */
export function recipeCard(data, id, rec) {
  const m = data.machines[rec.machine];
  const slots = m?.slots ?? SLOOP_SLOTS[rec.machine] ?? 0;
  const sl = slots ? 1 : 0; // machines without slots cannot be amplified
  const r100 = machineRates(rec, 1);
  const r250 = machineRates(rec, 2.5);
  const rMax = machineRates(rec, 2.5, sl);
  const p100 = machinePower(data, rec, 1);
  const p250 = machinePower(data, rec, 2.5);
  const pMax = machinePower(data, rec, 2.5, sl);
  const cell = (list, i) => (list[i] ? fmt(list[i].rate) : "");
  const rows = [];
  rec.in.forEach(([item], i) => rows.push(
    `<tr><td>${itemLink(data, item)}</td><td class="num">${cell(r100.inputs, i)}</td><td class="num">${cell(r250.inputs, i)}</td><td class="num">${cell(rMax.inputs, i)}</td><td>${unit(data, item)} in</td></tr>`));
  rec.out.forEach(([item], i) => rows.push(
    `<tr><td>${itemLink(data, item)}</td><td class="num"><b>${cell(r100.outputs, i)}</b></td><td class="num"><b>${cell(r250.outputs, i)}</b></td><td class="num"><b>${cell(rMax.outputs, i)}</b></td><td>${unit(data, item)} out</td></tr>`));
  rows.push(`<tr><td>Power</td><td class="num">${fmt(p100)}</td><td class="num">${fmt(p250)}</td><td class="num">${fmt(pMax)}</td><td>MW${rec.power ? " average" : ""}</td></tr>`);

  const main = r100.outputs[0];
  const liquid = data.items[main.item]?.liquid;
  const tiers = liquid ? PIPES : BELTS;
  const top = tiers[tiers.length - 1];
  const toFill = Math.ceil(top.rate / main.rate);
  const toFillMax = Math.ceil(top.rate / rMax.outputs[0].rate);

  return `<section class="recipe-card">
    <header>${icon(rec.machine, 28)}<strong>${esc(rec.name)}</strong>
      ${rec.alt ? '<span class="tag alt">Alternate</span>' : ""}${rec.converter ? '<span class="tag">Converter swap</span>' : ""}
      <span class="tag">${esc(m.name)}</span><span class="tag">${rec.time} s cycle</span>
      <span class="tag">${slots} Somersloop slot${slots === 1 ? "" : "s"}</span>
    </header>
    ${rec.unlock ? `<p class="unlock">Unlocked by <b>${esc(rec.unlock)}</b></p>` : ""}
    <table><thead><tr><th></th><th class="num">100%</th><th class="num">250%</th><th class="num">Maxed out*</th><th></th></tr></thead>
    <tbody>${rows.join("")}</tbody></table>
    ${toFill <= 60 ? `<p class="fine">${toFill} machine${toFill === 1 ? "" : "s"} at 100% fill a ${liquid ? "pipe" : "belt"} ${top.name} (${top.rate} ${unit(data, main.item)}); maxed out, ${toFillMax} do.</p>` : ""}
  </section>`;
}

export function renderItemIndex(data, ul, filter, currentId) {
  const q = filter.trim().toLowerCase();
  const ids = Object.keys(data.items)
    .filter((id) => !q || data.items[id].name.toLowerCase().includes(q))
    .sort((a, b) => data.items[a].name.localeCompare(data.items[b].name));
  ul.innerHTML = ids.map((id) => {
    const n = recipesFor(data, id).length;
    return `<li><button data-item="${id}" aria-current="${id === currentId}">${icon(id, 28)}<span>${esc(data.items[id].name)}</span><small>${n ? `${n} recipe${n > 1 ? "s" : ""}` : data.resources[id] ? "resource" : ""}</small></button></li>`;
  }).join("") || `<li class="empty">No item matches "${esc(filter)}".</li>`;
}

export function renderItem(data, el, id) {
  const it = data.items[id];
  if (!it) { el.innerHTML = `<p class="empty">Pick an item from the list.</p>`; return; }
  const makers = recipesFor(data, id).sort((a, b) => a.alt - b.alt || a.name.localeCompare(b.name));
  const users = recipesUsing(data, id);
  const isRes = !!data.resources[id];
  let extract = "";
  if (isRes) {
    const ex = Object.entries(data.extractors).filter(([, e]) => e.resources.includes(id));
    const cap = it.liquid ? 600 : 1200;
    extract = `<h2>Extraction</h2><table><thead><tr><th>Extractor</th>${Object.keys(PURITY).map((p) => `<th class="num">${p[0].toUpperCase() + p.slice(1)} 100%</th><th class="num">250%</th>`).join("")}</tr></thead><tbody>
      ${ex.map(([eid, e]) => `<tr><td><span class="ioi">${icon(eid, 24)} ${esc(e.name)}</span></td>${Object.values(PURITY).map((p) => `<td class="num">${fmt(Math.min(e.rate * p, cap))}</td><td class="num">${fmt(Math.min(e.rate * p * 2.5, cap))}</td>`).join("")}</tr>`).join("")}
      </tbody></table>
      <p class="fine">Capped at what one ${it.liquid ? "Mk.2 pipe (600 m³/min)" : "Mk.6 belt (1,200/min)"} carries. World limit: ${data.resources[id].limit > 1e12 ? "unlimited" : fmt(data.resources[id].limit) + " " + unit(data, id)}.</p>`;
  }
  el.innerHTML = `
    <div class="reader-head">
      <div class="pic">${icon(id, 112, { big: true, label: true })}</div>
      <div>
        <h1>${esc(it.name)}</h1>
        <p class="lede">${esc(it.desc || "")}</p>
        <div class="facts">
          <span>Stack <b>${it.liquid ? "fluid" : fmt(it.stack)}</b></span>
          <span>Sink points <b>${fmt(it.sink)}</b></span>
          ${it.energy ? `<span>Energy <b>${fmt(it.energy)} MJ</b></span>` : ""}
          ${it.radioactive ? `<span>Radioactive</span>` : ""}
        </div>
      </div>
    </div>
    ${makers.length ? `<p><button class="btn accent" data-plan-item="${id}">Plan a factory for ${esc(it.name)}</button></p>` : ""}
    ${galleryHtml(id)}
    ${extract}
    <h2>How to make it${makers.length ? ` (${makers.length} recipe${makers.length > 1 ? "s" : ""})` : ""}</h2>
    ${makers.length ? makers.map((r) => recipeCard(data, r.id, r)).join("") : `<p class="empty">${isRes ? "A raw resource: mine or extract it." : "Not made in a production machine. Find it in the world, or it comes from equipment or generators."}</p>`}
    ${makers.length ? `<p class="fine">* Maxed out = 250% clock with every Somersloop slot filled: double output, four times the power at that clock.</p>` : ""}
    <h2>Used in (${users.length})</h2>
    ${users.length ? `<table class="usedin"><thead><tr><th>Makes</th><th>Recipe</th><th>Machine</th><th class="num">Uses at 100%</th></tr></thead><tbody>
      ${users.sort((a, b) => a.name.localeCompare(b.name)).map((r) => {
        const rate = machineRates(r).inputs.find((i) => i.item === id).rate;
        return `<tr><td>${itemLink(data, r.out[0][0])}</td><td>${esc(r.name)} ${r.alt ? '<span class="tag alt">Alt</span>' : ""}</td><td>${esc(data.machines[r.machine].name)}</td><td class="num">${fmt(rate)} ${unit(data, id)}</td></tr>`;
      }).join("")}</tbody></table>` : `<p class="empty">Not used by any production recipe.</p>`}
  `;
}

export function renderMachineIndex(data, ul, currentId) {
  const groups = [["Production", Object.keys(data.machines)], ["Extraction", Object.keys(data.extractors)], ["Power", Object.keys(data.generators)]];
  ul.innerHTML = groups.map(([g, ids]) => `<li class="group">${g}</li>` + ids.map((id) => {
    const name = itemName(data, id);
    const n = Object.values(data.recipes).filter((r) => r.machine === id).length;
    return `<li><button data-machine="${id}" aria-current="${id === currentId}">${icon(id, 30)}<span>${esc(name)}</span><small>${n ? n + " recipes" : ""}</small></button></li>`;
  }).join("")).join("");
}

function head(data, id, facts) {
  return `<div class="reader-head"><div class="pic">${icon(id, 112, { big: true, label: true })}</div>
    <div><h1>${esc(itemName(data, id))}</h1><div class="facts">${facts}</div></div></div>`;
}

export function renderMachine(data, el, id) {
  if (data.machines[id]) {
    const m = data.machines[id];
    const recs = Object.entries(data.recipes).filter(([, r]) => r.machine === id).sort(([, a], [, b]) => a.alt - b.alt || a.name.localeCompare(b.name));
    el.innerHTML = head(data, id, `
        <span>Power <b>${m.power ? fmt(m.power) + " MW" : "varies by recipe"}</b></span>
        <span>Footprint <b>${m.footprint[0]} × ${m.footprint[1]} m</b></span>
        <span>Somersloop slots <b>${m.slots ?? SLOOP_SLOTS[id] ?? 0}</b></span>
        <span>Power at clock <b>base × clock<sup>1.32</sup></b></span>
        ${m.unlock ? `<span>Unlocked by <b>${esc(m.unlock)}</b></span>` : ""}`) + `
      ${m.desc ? `<p class="lede">${esc(m.desc)}</p>` : ""}
      ${galleryHtml(id)}
      <h2>Every recipe (${recs.length})</h2>
      ${recs.map(([rid, r]) => recipeCard(data, rid, r)).join("")}
      <p class="fine">* Maxed out = 250% clock with every Somersloop slot filled: double output, four times the power at that clock.</p>`;
    return;
  }
  if (data.extractors[id]) {
    const e = data.extractors[id];
    const liquid = e.resources.some((r) => data.items[r]?.liquid);
    const cap = liquid ? 600 : 1200;
    el.innerHTML = head(data, id, `<span>Normal node <b>${fmt(e.rate)}${liquid ? " m³" : ""}/min</b></span><span>Power <b>${fmt(e.power)} MW</b></span>`) + galleryHtml(id) + `
      <h2>Output by purity and clock</h2>
      <table><thead><tr><th>Purity</th><th class="num">100%</th><th class="num">150%</th><th class="num">200%</th><th class="num">250%</th></tr></thead><tbody>
      ${Object.entries(PURITY).map(([p, f]) => `<tr><td>${p[0].toUpperCase() + p.slice(1)}</td>${[1, 1.5, 2, 2.5].map((c) => {
        const v = e.rate * f * c;
        return `<td class="num">${fmt(Math.min(v, cap))}${v > cap ? " (capped)" : ""}</td>`;
      }).join("")}</tr>`).join("")}
      </tbody></table>
      <p class="fine">"Capped" means a ${liquid ? "Mk.2 pipe" : "Mk.6 belt"} cannot carry more (${cap}/min). Power at 250% is ${fmt(e.power * Math.pow(2.5, 1.321929))} MW.</p>
      <h2>Works on</h2><div class="row">${e.resources.map((r) => itemLink(data, r, 28)).join("")}</div>`;
    return;
  }
  if (data.generators[id]) {
    const g = data.generators[id];
    el.innerHTML = head(data, id, `<span>Output <b>${fmt(g.mw)} MW</b></span>${g.waterPerMw ? `<span>Water <b>${fmt((g.mw * g.waterPerMw) / 1000 * 60)} m³/min</b></span>` : ""}`) + galleryHtml(id) + `
      <h2>Fuels</h2>
      <table><thead><tr><th>Fuel</th><th class="num">Burn rate at 100%</th></tr></thead><tbody>
      ${g.fuel.filter((f) => data.items[f]).map((f) => {
        const mj = data.items[f].energy;
        const rate = mj ? (g.mw / mj) * 60 : 0;
        return `<tr><td>${itemLink(data, f)}</td><td class="num">${rate ? fmt(rate) + " " + unit(data, f) : ""}</td></tr>`;
      }).join("")}</tbody></table>`;
  }
}
