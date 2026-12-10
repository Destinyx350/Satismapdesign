// Canvas map: resource nodes, factory platform, outposts and transport routes.
import { WORLD, PURITY } from "./logistics.js";

export const RESOURCE_COLORS = {
  Desc_OreIron_C: "#8d99ab",
  Desc_OreCopper_C: "#c26a3d",
  Desc_Stone_C: "#d8cfae",
  Desc_Coal_C: "#3c3c3c",
  Desc_OreGold_C: "#e2b714",
  Desc_RawQuartz_C: "#e58fbf",
  Desc_Sulfur_C: "#cfcc2e",
  Desc_OreBauxite_C: "#a8513a",
  Desc_OreUranium_C: "#57c443",
  Desc_LiquidOil_C: "#4b2e59",
  Desc_NitrogenGas_C: "#8fb8de",
  Desc_SAM_C: "#9b59d0",
  Desc_Water_C: "#3e8ede",
};
export const MODE_COLORS = { belt: "#2f6fd6", pipe: "#1aa3c9", train: "#b5461a", truck: "#7b5cc4", drone: "#0e9483" };

export class MapView {
  constructor(canvas, { onClick, onHover } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onClick = onClick;
    this.onHover = onHover;
    this.nodes = [];
    this.logistics = null;
    this.site = null;
    this.aiSite = null;
    this.selected = null;
    this.background = null; // HTMLImageElement covering WORLD bounds
    this.view = { cx: (WORLD.minX + WORLD.maxX) / 2, cy: (WORLD.minY + WORLD.maxY) / 2, scale: 0.1 };
    this.tool = "select";
    this.bind();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.fitted && r.width > 0) { this.fit(); this.fitted = true; }
    this.draw();
  }

  fit() {
    const ww = WORLD.maxX - WORLD.minX;
    const wh = WORLD.maxY - WORLD.minY;
    this.view.scale = Math.min(this.w / ww, this.h / wh) * 0.95;
    this.view.cx = (WORLD.minX + WORLD.maxX) / 2;
    this.view.cy = (WORLD.minY + WORLD.maxY) / 2;
    this.draw();
  }

  zoom(f, sx = this.w / 2, sy = this.h / 2) {
    const before = this.toWorld(sx, sy);
    this.view.scale = Math.min(20, Math.max(0.02, this.view.scale * f));
    const after = this.toWorld(sx, sy);
    this.view.cx += before.x - after.x;
    this.view.cy += before.y - after.y;
    this.draw();
  }

  centerOn(p, scale) {
    this.view.cx = p.x;
    this.view.cy = p.y;
    if (scale) this.view.scale = scale;
    this.draw();
  }

  toScreen(p) {
    return { x: (p.x - this.view.cx) * this.view.scale + this.w / 2, y: (p.y - this.view.cy) * this.view.scale + this.h / 2 };
  }
  toWorld(sx, sy) {
    return { x: (sx - this.w / 2) / this.view.scale + this.view.cx, y: (sy - this.h / 2) / this.view.scale + this.view.cy };
  }

  bind() {
    const c = this.canvas;
    let drag = null;
    const pos = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      const p = pos(e);
      drag = { start: p, last: p, moved: false };
    });
    c.addEventListener("pointermove", (e) => {
      const p = pos(e);
      const w = this.toWorld(p.x, p.y);
      this.onHover?.(w, this.hitNode(p));
      if (!drag) return;
      const dx = p.x - drag.last.x;
      const dy = p.y - drag.last.y;
      if (Math.abs(p.x - drag.start.x) + Math.abs(p.y - drag.start.y) > 4) { drag.moved = true; c.classList.add("dragging"); }
      if (drag.moved) {
        this.view.cx -= dx / this.view.scale;
        this.view.cy -= dy / this.view.scale;
        this.draw();
      }
      drag.last = p;
    });
    c.addEventListener("pointerup", (e) => {
      const p = pos(e);
      c.classList.remove("dragging");
      if (drag && !drag.moved) this.onClick?.(this.toWorld(p.x, p.y), this.hitNode(p), this.hitSite(p));
      drag = null;
    });
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      const p = pos(e);
      this.zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, p.x, p.y);
    }, { passive: false });
    c.addEventListener("keydown", (e) => {
      const step = 80 / this.view.scale;
      const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (keys[e.key]) { this.view.cx += keys[e.key][0]; this.view.cy += keys[e.key][1]; this.draw(); e.preventDefault(); }
      if (e.key === "+" || e.key === "=") this.zoom(1.25);
      if (e.key === "-") this.zoom(0.8);
    });
  }

  hitNode(p) {
    let best = null;
    let bd = 12;
    for (const n of this.nodes) {
      const s = this.toScreen(n);
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  hitSite(p) {
    if (!this.site) return false;
    const s = this.toScreen(this.site);
    const half = Math.max(10, ((this.logistics?.platform.side || 80) * this.view.scale) / 2);
    return Math.abs(s.x - p.x) <= half && Math.abs(s.y - p.y) <= half;
  }

  draw() {
    const { ctx } = this;
    if (!this.w) return;
    ctx.clearRect(0, 0, this.w, this.h);
    this.drawGround();
    if (this.logistics) this.drawRoutes();
    this.drawNodes();
    if (this.site) this.drawSite();
    if (this.aiSite) this.drawAiSite();
  }

  drawGround() {
    const { ctx } = this;
    const a = this.toScreen({ x: WORLD.minX, y: WORLD.minY });
    const b = this.toScreen({ x: WORLD.maxX, y: WORLD.maxY });
    ctx.fillStyle = "#cfd8cc";
    ctx.fillRect(0, 0, this.w, this.h);
    if (this.background && this.background.complete) {
      ctx.drawImage(this.background, a.x, a.y, b.x - a.x, b.y - a.y);
    } else {
      ctx.fillStyle = "#dbe3d8";
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
    // 500 m grid, 1 km labels
    const stepM = this.view.scale > 0.6 ? 100 : 500;
    ctx.lineWidth = 1;
    ctx.font = "11px Barlow, sans-serif";
    ctx.fillStyle = "#5d6b5b";
    for (let x = Math.ceil(WORLD.minX / stepM) * stepM; x <= WORLD.maxX; x += stepM) {
      const s = this.toScreen({ x, y: 0 });
      ctx.strokeStyle = x % 1000 === 0 ? "rgba(80,100,80,.35)" : "rgba(80,100,80,.15)";
      ctx.beginPath(); ctx.moveTo(s.x, Math.max(a.y, 0)); ctx.lineTo(s.x, Math.min(b.y, this.h)); ctx.stroke();
      if (x % 1000 === 0) ctx.fillText(`${x / 1000} km`, s.x + 3, Math.max(a.y, 0) + 12);
    }
    for (let y = Math.ceil(WORLD.minY / stepM) * stepM; y <= WORLD.maxY; y += stepM) {
      const s = this.toScreen({ x: 0, y });
      ctx.strokeStyle = y % 1000 === 0 ? "rgba(80,100,80,.35)" : "rgba(80,100,80,.15)";
      ctx.beginPath(); ctx.moveTo(Math.max(a.x, 0), s.y); ctx.lineTo(Math.min(b.x, this.w), s.y); ctx.stroke();
      if (y % 1000 === 0 && y !== 0) ctx.fillText(`${y / 1000} km`, Math.max(a.x, 0) + 3, s.y - 3);
    }
    ctx.strokeStyle = "rgba(29,39,51,.5)";
    ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  }

  drawNodes() {
    const { ctx } = this;
    const used = new Map((this.logistics?.extraction || []).map((e) => [e.node.id, e]));
    for (const n of this.nodes) {
      const s = this.toScreen(n);
      if (s.x < -20 || s.y < -20 || s.x > this.w + 20 || s.y > this.h + 20) continue;
      const r = 3 + (PURITY[n.purity] || 1) * 2.2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fillStyle = RESOURCE_COLORS[n.resource] || "#777";
      ctx.globalAlpha = this.logistics && !used.has(n.id) ? 0.45 : 1;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineWidth = used.has(n.id) ? 2.5 : 1;
      ctx.strokeStyle = used.has(n.id) ? "#1d2733" : "rgba(29,39,51,.5)";
      ctx.stroke();
      if (this.selected && this.selected.id === n.id) {
        ctx.beginPath(); ctx.arc(s.x, s.y, r + 5, 0, Math.PI * 2);
        ctx.strokeStyle = "#2f6fd6"; ctx.lineWidth = 2; ctx.stroke();
      }
      if (used.has(n.id) && this.view.scale > 0.25) {
        const e = used.get(n.id);
        ctx.font = "600 11px Barlow, sans-serif";
        ctx.fillStyle = "#1d2733";
        ctx.fillText(`${fmt(e.rate)}/min @ ${Math.round(e.clock * 100)}%`, s.x + r + 4, s.y + 4);
      }
    }
  }

  drawRoutes() {
    const { ctx } = this;
    for (const o of this.logistics.outposts) {
      const s = this.toScreen(o);
      const rad = Math.max(14, 250 * this.view.scale * 0.6);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(29,39,51,.55)";
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(s.x, s.y, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = "700 12px 'Barlow Semi Condensed', sans-serif";
      ctx.fillStyle = "#1d2733";
      ctx.fillText(o.id, s.x - rad * 0.7, s.y - rad * 0.75);
    }
    for (const r of this.logistics.routes) {
      const a = this.toScreen(r.fromXY);
      const b = this.toScreen(r.toXY);
      const mode = r.chosen || r.best.mode;
      const col = MODE_COLORS[mode];
      ctx.strokeStyle = col;
      ctx.lineCap = "round";
      if (mode === "train") {
        ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.strokeStyle = "#f6f7f3"; ctx.lineWidth = 3; ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
      } else if (mode === "drone") {
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        const dx = b.x - a.x, dy = b.y - a.y;
        const cx = mx - dy * 0.18, cy = my + dx * 0.18;
        ctx.lineWidth = 3; ctx.setLineDash([2, 7]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(cx, cy, b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
      } else if (mode === "truck") {
        ctx.lineWidth = 4; ctx.setLineDash([12, 7]);
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
      } else {
        ctx.lineWidth = mode === "pipe" ? 5 : 4;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
      // label
      const total = Object.values(r.items).reduce((s, v) => s + v, 0);
      const lx = (a.x + b.x) / 2, ly = (a.y + b.y) / 2;
      const text = `${r.from}: ${modeName(mode)}, ${fmt(total)}/min, ${(r.distance / 1000).toFixed(1)} km`;
      ctx.font = "600 11.5px Barlow, sans-serif";
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = "rgba(246,247,243,.92)";
      ctx.fillRect(lx - tw / 2 - 4, ly - 9, tw + 8, 17);
      ctx.fillStyle = col;
      ctx.fillRect(lx - tw / 2 - 4, ly - 9, 3, 17);
      ctx.fillStyle = "#1d2733";
      ctx.fillText(text, lx - tw / 2 + 2, ly + 4);
    }
  }

  drawSite() {
    const { ctx } = this;
    const s = this.toScreen(this.site);
    const side = this.logistics?.platform.side || 80;
    const px = Math.max(16, side * this.view.scale);
    const floors = this.logistics?.platform.floors.length || 1;
    // stacked floors shadow
    for (let i = Math.min(floors, 4) - 1; i > 0; i--) {
      ctx.fillStyle = "rgba(122,86,0,.25)";
      ctx.fillRect(s.x - px / 2 + i * 3, s.y - px / 2 - i * 3, px, px);
    }
    ctx.fillStyle = "rgba(224,161,0,.85)";
    ctx.strokeStyle = "#7a5600";
    ctx.lineWidth = 2;
    ctx.fillRect(s.x - px / 2, s.y - px / 2, px, px);
    ctx.strokeRect(s.x - px / 2, s.y - px / 2, px, px);
    // machine rows when zoomed in
    if (this.logistics && px > 120) {
      const f = this.logistics.platform.floors[0];
      const k = px / side;
      for (const row of f.rows) {
        for (const m of row.machines) {
          ctx.fillStyle = "rgba(29,39,51,.75)";
          ctx.fillRect(s.x - px / 2 + m.x * k, s.y - px / 2 + m.y * k, m.w * k, m.l * k);
        }
      }
    }
    ctx.font = "700 13px 'Barlow Semi Condensed', sans-serif";
    const label = this.logistics ? `Factory, ${side}×${side} m, ${floors} floor${floors > 1 ? "s" : ""}` : "Factory";
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = "#1d2733";
    const top = s.y - px / 2 - 28 - Math.min(floors - 1, 3) * 3;
    ctx.fillRect(s.x - tw / 2 - 6, top, tw + 12, 20);
    ctx.fillStyle = "#fff";
    ctx.fillText(label, s.x - tw / 2, top + 14);
  }

  drawAiSite() {
    const { ctx } = this;
    const s = this.toScreen(this.aiSite);
    ctx.strokeStyle = "#b0369c";
    ctx.lineWidth = 2.5;
    ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(s.x, s.y, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(s.x - 8, s.y); ctx.lineTo(s.x + 8, s.y); ctx.moveTo(s.x, s.y - 8); ctx.lineTo(s.x, s.y + 8); ctx.stroke();
    ctx.font = "700 12px 'Barlow Semi Condensed', sans-serif";
    ctx.fillStyle = "#b0369c";
    ctx.fillText("AI suggested site", s.x + 26, s.y + 4);
  }
}

export function modeName(m) {
  return { belt: "Belt", pipe: "Pipe", train: "Train", truck: "Truck", drone: "Drone" }[m] || m;
}

export function fmt(v) {
  if (v >= 100) return Math.round(v).toLocaleString("en-US");
  if (v >= 10) return (Math.round(v * 10) / 10).toString();
  return (Math.round(v * 100) / 100).toString();
}

/** Draw one platform floor into a canvas. */
export function drawPlatform(canvas, data, platform, floorIndex = 0) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 380;
  const h = w;
  canvas.style.height = `${h}px`;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const k = (w - 20) / platform.side;
  const ox = 10, oy = 10;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  // foundation grid
  ctx.fillStyle = "#f3ead2";
  ctx.fillRect(ox, oy, platform.side * k, platform.side * k);
  ctx.strokeStyle = "rgba(122,86,0,.2)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= platform.side; i += 8) {
    ctx.beginPath(); ctx.moveTo(ox + i * k, oy); ctx.lineTo(ox + i * k, oy + platform.side * k); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox, oy + i * k); ctx.lineTo(ox + platform.side * k, oy + i * k); ctx.stroke();
  }
  const floor = platform.floors[floorIndex];
  if (!floor) return;
  ctx.font = "600 11px Barlow, sans-serif";
  for (const row of floor.rows) {
    // belt corridor
    ctx.fillStyle = "rgba(47,111,214,.18)";
    ctx.fillRect(ox + row.x * k, oy + (row.y + row.h - 3) * k, row.w * k, 2 * k);
    for (const m of row.machines) {
      ctx.fillStyle = "#1d2733";
      ctx.fillRect(ox + m.x * k, oy + m.y * k, m.w * k, m.l * k);
    }
    // Label sits in the belt corridor under the row.
    const label = `${row.machines.length}× ${row.step.name} (${data.machines[row.step.machine].name}, ${Math.round(row.step.clock * 100)}%)`;
    ctx.font = `600 ${Math.max(9, Math.min(12, 4.5 * k))}px Barlow, sans-serif`;
    const fs = Math.max(9, Math.min(12, 4.5 * k));
    const tw = ctx.measureText(label).width;
    const ly = oy + (row.y + row.h - 3) * k;
    ctx.fillStyle = "rgba(255,255,255,.92)";
    ctx.fillRect(ox + row.x * k, ly, tw + 6, fs + 3);
    ctx.fillStyle = "#1d2733";
    ctx.fillText(label, ox + row.x * k + 3, ly + fs);
  }
}
