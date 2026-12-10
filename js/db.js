// Item and machine reference views: every item, every recipe, and the
// input/output rates of each machine at 100%, at 250% and fully maxed out.
import { machineRates, machinePower, recipesFor, recipesUsing, SLOOP_SLOTS, BELTS, PIPES } from "./planner.js";
import { fmt } from "./map.js";
import { PURITY } from "./logistics.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function itemName(data, id) {
  return data.items[id]?.name || id;
}

function unit(data, id) {
  return data.items[id]?.liquid ? "m³/min" : "/min";
}

/** A recipe card with rates at 100%, 250%, and 250% + full somersloops. */
export function recipeCard(data, id, rec, { onItem } = {}) {
  const m = data.machines[rec.machine];
  const r100 = machineRates(rec, 1);
  const r250 = machineRates(rec, 2.5);
  const slots = SLOOP_SLOTS[rec.machine] || 0;
  const sl = slots ? 1 : 0; // machines without slots cannot be amplified
  const rMax = machineRates(rec, 2.5, sl);
  const p100 = machinePower(data, rec, 1);
  const p250 = machinePower(data, rec, 2.5);
  const pMax = machinePower(data, rec, 2.5, sl);
  const line = (list, i) => list[i] ? fmt(list[i].rate) : "";
  const rows = [];
  rec.in.forEach(([item], i) => rows.push(
    `<tr><td>In: ${itemLink(data, item)}</td><td class="num">${line(r100.inputs, i)}</td><td class="num">${line(r250.inputs, i)}</td><td class="num">${line(rMax.inputs, i)}</td><td>${unit(data, item)}</td></tr>`));
  rec.out.forEach(([item], i) => rows.push(
    `<tr><td>Out: ${itemLink(data, item)}</td><td class="num">${line(r100.outputs, i)}</td><td class="num">${line(r250.outputs, i)}</td><td class="num">${line(rMax.outputs, i)}</td><td>${unit(data, item)}</td></tr>`));
  rows.push(`<tr><td>Power</td><td class="num">${fmt(p100)}</td><td class="num">${fmt(p250)}</td><td class="num">${fmt(pMax)}</td><td>MW${rec.power ? " (average, varies)" : ""}</td></tr>`);

  // When does one machine fill a belt?
  const main = r100.outputs[0];
  const liquid = data.items[main.item]?.liquid;
  const tiers = liquid ? PIPES : BELTS;
  const top = tiers[tiers.length - 1];
  const toFill = Math.ceil(top.rate / main.rate);
  const toFillMax = Math.ceil(top.rate / rMax.outputs[0].rate);

  return `<section class="recipe-card">
    <header><strong>${esc(rec.name)}</strong>
      ${rec.alt ? '<span class="tag alt">Alternate</span>' : ""}${rec.converter ? '<span class="tag">Converter swap</span>' : ""}
      <span class="tag">${esc(m.name)}</span><span class="tag">${rec.time} s cycle</span>
      <span class="tag">${slots} Somersloop slot${slots === 1 ? "" : "s"}</span>
      ${onItem ? `<button class="link" data-plan="${id}">Plan with this recipe</button>` : ""}
    </header>
    <table><thead><tr><th></th><th class="num">100%</th><th class="num">250%</th><th class="num">Maxed out*</th><th></th></tr></thead>
    <tbody>${rows.join("")}</tbody></table>
    ${toFill <= 60 ? `<p class="fine">${toFill} machine${toFill === 1 ? "" : "s"} at 100% fill a ${liquid ? "pipe" : "belt"} ${top.name} (${top.rate}${unit(data, main.item)}); maxed out, ${toFillMax} do.</p>` : ""}
  </section>`;
}

function itemLink(data, id) {
  return `<button class="link" data-item="${id}">${esc(itemName(data, id))}</button>`;
}

export function renderItemIndex(data, ul, filter, currentId) {
  const q = filter.trim().toLowerCase();
  const ids = Object.keys(data.items)
    .filter((id) => !q || data.items[id].name.toLowerCase().includes(q))
    .sort((a, b) => data.items[a].name.localeCompare(data.items[b].name));
  ul.innerHTML = ids.map((id) => {
    const n = recipesFor(data, id).length;
    return `<li><button data-item="${id}" aria-current="${id === currentId}"><span>${esc(data.items[id].name)}</span><small>${n ? `${n} recipe${n > 1 ? "s" : ""}` : data.resources[id] ? "resource" : ""}</small></button></li>`;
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
    extract = `<h2>Extraction</h2><table><thead><tr><th>Extractor</th>${Object.keys(PURITY).map((p) => `<th class="num">${p[0].toUpperCase() + p.slice(1)} 100%</th><th class="num">250%</th>`).join("")}</tr></thead><tbody>
      ${ex.map(([, e]) => `<tr><td>${esc(e.name)}</td>${Object.values(PURITY).map((p) => `<td class="num">${fmt(Math.min(e.rate * p, it.liquid ? 600 : 1200))}</td><td class="num">${fmt(Math.min(e.rate * p * 2.5, it.liquid ? 600 : 1200))}</td>`).join("")}</tr>`).join("")}
      </tbody></table>
      <p class="fine">Capped at what one ${it.liquid ? "Mk.2 pipe (600 m³/min)" : "Mk.6 belt (1,200/min)"} carries. World limit: ${data.resources[id].limit > 1e12 ? "unlimited" : fmt(data.resources[id].limit) + unit(data, id)}.</p>`;
  }
  el.innerHTML = `
    <h1>${esc(it.name)}</h1>
    <p class="lede">${esc(it.desc || "")}</p>
    <div class="facts">
      <span>Stack size <b>${it.liquid ? "fluid" : fmt(it.stack)}</b></span>
      <span>Sink points <b>${fmt(it.sink)}</b></span>
      ${it.energy ? `<span>Energy <b>${fmt(it.energy)} MJ</b></span>` : ""}
      ${it.radioactive ? `<span>Radioactive <b>yes</b></span>` : ""}
    </div>
    ${makers.length ? `<button class="primary" data-plan-item="${id}" style="width:auto">Plan a factory for ${esc(it.name)}</button>` : ""}
    ${extract}
    <h2>How to make it${makers.length ? ` (${makers.length} recipe${makers.length > 1 ? "s" : ""})` : ""}</h2>
    ${makers.length ? makers.map((r) => recipeCard(data, r.id, r)).join("") : `<p class="empty">${isRes ? "A raw resource: mine or extract it." : "Not made in a production machine. Find it in the world, or it comes from equipment or generators."}</p>`}
    <p class="fine">* Maxed out = 250% clock with every Somersloop slot filled: double output, four times the power at that clock.</p>
    <h2>Used in (${users.length})</h2>
    ${users.length ? `<table><thead><tr><th>Recipe</th><th>Machine</th><th class="num">Uses at 100%</th></tr></thead><tbody>
      ${users.sort((a, b) => a.name.localeCompare(b.name)).map((r) => {
        const rate = machineRates(r).inputs.find((i) => i.item === id).rate;
        const out = r.out.map(([o]) => itemLink(data, o)).join(", ");
        return `<tr><td>${esc(r.name)} ${r.alt ? '<span class="tag alt">Alt</span>' : ""}<br><small>makes ${out}</small></td><td>${esc(data.machines[r.machine].name)}</td><td class="num">${fmt(rate)}${unit(data, id)}</td></tr>`;
      }).join("")}</tbody></table>` : `<p class="empty">Not used by any production recipe.</p>`}
  `;
}

export function renderMachineIndex(data, ul, currentId) {
  const groups = [["Production", Object.keys(data.machines)], ["Extraction", Object.keys(data.extractors)], ["Power", Object.keys(data.generators)]];
  ul.innerHTML = groups.map(([g, ids]) => `<li class="group">${g}</li>` + ids.map((id) => {
    const name = data.machines[id]?.name || data.extractors[id]?.name || data.generators[id]?.name;
    const n = Object.values(data.recipes).filter((r) => r.machine === id).length;
    return `<li><button data-machine="${id}" aria-current="${id === currentId}"><span>${esc(name)}</span><small>${n ? n + " recipes" : ""}</small></button></li>`;
  }).join("")).join("");
}

export function renderMachine(data, el, id) {
  if (data.machines[id]) {
    const m = data.machines[id];
    const recs = Object.entries(data.recipes).filter(([, r]) => r.machine === id).sort(([, a], [, b]) => a.alt - b.alt || a.name.localeCompare(b.name));
    el.innerHTML = `<h1>${esc(m.name)}</h1>
      <div class="facts">
        <span>Base power <b>${m.power ? fmt(m.power) + " MW" : "varies by recipe"}</b></span>
        <span>Footprint <b>${m.footprint[0]} × ${m.footprint[1]} m</b> (approx.)</span>
        <span>Somersloop slots <b>${SLOOP_SLOTS[id] || 0}</b></span>
        <span>Power at clock <b>base × clock<sup>1.32</sup></b></span>
      </div>
      <h2>Every recipe (${recs.length})</h2>
      ${recs.map(([rid, r]) => recipeCard(data, rid, r)).join("")}
      <p class="fine">* Maxed out = 250% clock with every Somersloop slot filled: double output, four times the power at that clock.</p>`;
    return;
  }
  if (data.extractors[id]) {
    const e = data.extractors[id];
    const liquid = e.resources.some((r) => data.items[r]?.liquid);
    const cap = liquid ? 600 : 1200;
    el.innerHTML = `<h1>${esc(e.name)}</h1>
      <div class="facts"><span>Base rate <b>${fmt(e.rate)}${liquid ? " m³" : ""}/min</b> on a normal node</span><span>Base power <b>${fmt(e.power)} MW</b></span></div>
      <h2>Output by purity and clock</h2>
      <table><thead><tr><th>Purity</th><th class="num">100%</th><th class="num">150%</th><th class="num">200%</th><th class="num">250%</th></tr></thead><tbody>
      ${Object.entries(PURITY).map(([p, f]) => `<tr><td>${p[0].toUpperCase() + p.slice(1)}</td>${[1, 1.5, 2, 2.5].map((c) => {
        const v = e.rate * f * c;
        return `<td class="num">${fmt(Math.min(v, cap))}${v > cap ? " (capped)" : ""}</td>`;
      }).join("")}</tr>`).join("")}
      </tbody></table>
      <p class="fine">"Capped" means a ${liquid ? "Mk.2 pipe" : "Mk.6 belt"} cannot carry more (${cap}/min). Power at 250% is ${fmt(e.power * Math.pow(2.5, 1.321929))} MW.</p>
      <h2>Works on</h2><p>${e.resources.map((r) => itemLink(data, r)).join(", ")}</p>`;
    return;
  }
  if (data.generators[id]) {
    const g = data.generators[id];
    el.innerHTML = `<h1>${esc(g.name)}</h1>
      <div class="facts"><span>Output <b>${fmt(g.mw)} MW</b> at 100%</span>${g.waterPerMw ? `<span>Water <b>${fmt(g.mw * g.waterPerMw / 1000 * 60)} m³/min</b></span>` : ""}</div>
      <h2>Fuels</h2>
      <table><thead><tr><th>Fuel</th><th class="num">Burn rate at 100%</th></tr></thead><tbody>
      ${g.fuel.filter((f) => data.items[f]).map((f) => {
        const mj = data.items[f].energy;
        const rate = mj ? (g.mw / mj) * 60 : 0;
        return `<tr><td>${itemLink(data, f)}</td><td class="num">${rate ? fmt(rate) + unit(data, f) : ""}</td></tr>`;
      }).join("")}</tbody></table>`;
  }
}
