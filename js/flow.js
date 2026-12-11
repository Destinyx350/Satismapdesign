// Production chain diagram: raw resources on the left, recipe steps in the
// middle, your targets on the right, with links sized by flow.
import { icon } from "./icons.js";
import { fmt } from "./map.js";

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Build graph nodes and links from a solved plan. */
export function buildFlow(data, plan) {
  const nodes = [];
  const byKey = new Map();
  const add = (key, n) => { byKey.set(key, n); nodes.push(n); return n; };

  for (const [res, rate] of Object.entries(plan.raw)) add(`raw:${res}`, { key: `raw:${res}`, kind: "raw", item: res, label: data.items[res].name, rate });
  plan.steps.forEach((s, i) => add(`step:${i}`, { key: `step:${i}`, kind: "step", step: s, item: s.outputs[0].item, label: s.name }));
  for (const [item, rate] of Object.entries(plan.targets)) add(`out:${item}`, { key: `out:${item}`, kind: "out", item, label: data.items[item].name, rate });
  for (const [item, rate] of Object.entries(plan.byproducts)) add(`by:${item}`, { key: `by:${item}`, kind: "by", item, label: data.items[item].name, rate });

  // Producers of each item, with their share of total supply.
  const producers = {};
  const push = (item, key, rate) => (producers[item] ||= []).push({ key, rate });
  for (const [res, rate] of Object.entries(plan.raw)) push(res, `raw:${res}`, rate);
  plan.steps.forEach((s, i) => s.outputs.forEach((o) => push(o.item, `step:${i}`, o.rate)));

  const links = [];
  const consume = (to, item, rate) => {
    const list = producers[item] || [];
    const total = list.reduce((s, p) => s + p.rate, 0);
    for (const p of list) if (p.key !== to && total > 0) links.push({ from: p.key, to, item, rate: (rate * p.rate) / total });
  };
  plan.steps.forEach((s, i) => s.inputs.forEach((inp) => consume(`step:${i}`, inp.item, inp.rate)));
  for (const [item, rate] of Object.entries(plan.targets)) consume(`out:${item}`, item, rate);
  for (const [item, rate] of Object.entries(plan.byproducts)) consume(`by:${item}`, item, rate);

  // Column = longest path from a raw resource (cycles are cut by a depth cap).
  const depth = new Map(nodes.map((n) => [n.key, n.kind === "raw" ? 0 : 1]));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const l of links) {
      const d = Math.min(depth.get(l.from) + 1, 40);
      if (l.from !== l.to && d > depth.get(l.to)) { depth.set(l.to, d); changed = true; }
    }
    if (!changed) break;
  }
  const last = Math.max(...depth.values());
  for (const n of nodes) {
    if (n.kind === "out" || n.kind === "by") depth.set(n.key, last + 1);
  }
  for (const n of nodes) n.col = depth.get(n.key);
  return { nodes, links, byKey };
}

/** Render the flow as an SVG string. */
export function renderFlow(data, plan) {
  const { nodes, links, byKey } = buildFlow(data, plan);
  const COLW = 230, BOXW = 178, BOXH = 52, GAP = 16, PAD = 16;
  const cols = [];
  for (const n of nodes) (cols[n.col] ||= []).push(n);
  // Order each column by the average row of its inputs to reduce crossings.
  cols.forEach((col, ci) => {
    if (!col) return;
    if (ci > 0) {
      const avg = (n) => {
        const ins = links.filter((l) => l.to === n.key).map((l) => byKey.get(l.from).row ?? 0);
        return ins.length ? ins.reduce((a, b) => a + b, 0) / ins.length : 0;
      };
      col.sort((a, b) => avg(a) - avg(b));
    }
    col.forEach((n, i) => { n.row = i; });
  });
  const rows = Math.max(...cols.filter(Boolean).map((c) => c.length));
  const H = PAD * 2 + rows * (BOXH + GAP);
  const W = PAD * 2 + cols.length * COLW - (COLW - BOXW);
  cols.forEach((col) => {
    if (!col) return;
    const colH = col.length * (BOXH + GAP) - GAP;
    const top = (H - colH) / 2;
    col.forEach((n, i) => { n.x = PAD + n.col * COLW; n.y = top + i * (BOXH + GAP); });
  });

  const maxRate = Math.max(1, ...links.map((l) => l.rate));
  const linkSvg = links.map((l) => {
    const a = byKey.get(l.from), b = byKey.get(l.to);
    const x1 = a.x + BOXW, y1 = a.y + BOXH / 2, x2 = b.x, y2 = b.y + BOXH / 2;
    const mx = (x1 + x2) / 2;
    const w = 1.5 + 9 * Math.sqrt(l.rate / maxRate);
    const name = data.items[l.item].name;
    return `<path class="flow-link${data.items[l.item].liquid ? " fluid" : ""}" d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" stroke-width="${w.toFixed(1)}"><title>${esc(name)}: ${fmt(l.rate)}${data.items[l.item].liquid ? " m³" : ""}/min</title></path>`;
  }).join("");

  const nodeSvg = nodes.map((n) => {
    let line1, line2, pic;
    if (n.kind === "step") {
      const s = n.step;
      line1 = s.name;
      line2 = `${s.count}× ${data.machines[s.machine].name}, ${Math.round(s.clock * 100)}%`;
      pic = s.outputs[0].item;
    } else {
      line1 = n.label;
      line2 = `${fmt(n.rate)}${data.items[n.item].liquid ? " m³" : ""}/min${n.kind === "raw" ? " extracted" : n.kind === "by" ? " byproduct" : " output"}`;
      pic = n.item;
    }
    return `<g class="flow-node ${n.kind}" transform="translate(${n.x},${n.y})">
      <rect width="${BOXW}" height="${BOXH}" rx="6"/>
      <foreignObject x="6" y="8" width="36" height="36"><div xmlns="http://www.w3.org/1999/xhtml">${icon(pic, 36)}</div></foreignObject>
      <text x="48" y="22" class="t1">${esc(trim(line1, 22))}</text>
      <text x="48" y="39" class="t2">${esc(trim(line2, 26))}</text>
      <title>${esc(line1)}: ${esc(line2)}</title>
    </g>`;
  }).join("");

  return `<svg class="flow" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Production chain diagram">${linkSvg}${nodeSvg}</svg>`;
}

function trim(s, n) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
