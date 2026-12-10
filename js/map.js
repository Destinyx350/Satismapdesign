// Canvas map: the in-game map, resource nodes, factory platform, outposts
// and transport routes.
import { WORLD, PURITY } from "./logistics.js";
import { canvasIcon } from "./icons.js";

export const RESOURCE_COLORS = {
  Desc_OreIron_C: "#b7c2d0",
  Desc_OreCopper_C: "#e0824f",
  Desc_Stone_C: "#efe6c8",
  Desc_Coal_C: "#2b2b2b",
  Desc_OreGold_C: "#f2c230",
  Desc_RawQuartz_C: "#f19ac8",
  Desc_Sulfur_C: "#e5e23a",
  Desc_OreBauxite_C: "#c0563a",
  Desc_OreUranium_C: "#6bdc4f",
  Desc_LiquidOil_C: "#5a2f73",
  Desc_NitrogenGas_C: "#9cc8f0",
  Desc_SAM_C: "#b067f0",
  Desc_Water_C: "#3e8ede",
};
export const MODE_COLORS = { belt: "#3d7cff", pipe: "#00b4d8", train: "#e5533d", truck: "#9b6dff", drone: "#1fbf86" };
const FACTORY = "#ffb547";

export class MapView {
  constructor(canvas, { onClick, onHover } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onClick = onClick;
    this.onHover = onHover;
    this.nodes = [];
    this.used = new Map();
    this.excluded = new Set();
    this.hidden = new Set(); // resources filtered out
    this.onlyUsed = false;
    this.logistics = null;
    this.site = null;
    this.aiSite = null;
    this.selected = null;
    this.hover = null;
    this.images = { medium: null, full: null };
    this.view = { cx: (WORLD.minX + WORLD.maxX) / 2, cy: (WORLD.minY + WORLD.maxY) / 2, scale: 0.1 };
    this.tool = "select";
    this.world = null;     // world mining plan
    this.placement = null; // blueprint placement plan (metres)
    this.guide = null;     // logistics guide (station names)
    this.reveal = null;    // design animation { t0, dur }
    this.onReveal = null;
    this._p = 1;
    this.bind();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  /** Map picture: a medium image first, the full-size one once you zoom in. */
  setMapImage(info) {
    if (!info) return;
    this.mapInfo = info;
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.onload = () => { this.images.medium = img; this.draw(); };
    img.onerror = () => { this.mapInfo = null; this.draw(); };
    img.src = info.medium || info.full;
  }
  maybeLoadFull() {
    if (!this.mapInfo || this.images.full || this.loadingFull || this.view.scale < 0.45) return;
    this.loadingFull = true;
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.onload = () => { this.images.full = img; this.draw(); };
    img.src = this.mapInfo.full;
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
    this.view.scale = Math.min(this.w / ww, this.h / wh) * 0.98;
    this.view.cx = (WORLD.minX + WORLD.maxX) / 2;
    this.view.cy = (WORLD.minY + WORLD.maxY) / 2;
    this.draw();
  }

  zoom(f, sx = this.w / 2, sy = this.h / 2) {
    const before = this.toWorld(sx, sy);
    this.view.scale = Math.min(8, Math.max(0.04, this.view.scale * f));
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

  /** Zoom so that all given points are visible. */
  frame(points, pad = 80) {
    if (!points.length) return;
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const s = Math.min((this.w - pad * 2) / Math.max(1200, maxX - minX), (this.h - pad * 2) / Math.max(1200, maxY - minY));
    this.centerOn({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, Math.min(2, Math.max(0.06, s)));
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
    const pointers = new Map();
    let pinch = null;
    const pos = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, pos(e));
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
        drag = null;
        return;
      }
      const p = pos(e);
      drag = { start: p, last: p, moved: false };
    });
    c.addEventListener("pointermove", (e) => {
      const p = pos(e);
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        this.zoom(d / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch.d = d;
        return;
      }
      const hit = this.hitNode(p);
      if (hit !== this.hover) { this.hover = hit; if (!drag?.moved) this.draw(); }
      this.onHover?.(this.toWorld(p.x, p.y), hit, p);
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
    const end = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = null;
      const p = pos(e);
      c.classList.remove("dragging");
      if (drag && !drag.moved && e.type === "pointerup") this.onClick?.(this.toWorld(p.x, p.y), this.hitNode(p), this.hitSite(p));
      drag = null;
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
    c.addEventListener("pointerleave", () => { this.hover = null; this.onHover?.(null, null, null); this.draw(); });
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

  visible(n) {
    if (this.hidden.has(n.resource)) return false;
    if (this.onlyUsed && this.logistics && !this.used.has(n.id)) return false;
    return true;
  }

  hitNode(p) {
    let best = null;
    let bd = 11;
    for (const n of this.nodes) {
      if (!this.visible(n)) continue;
      const s = this.toScreen(n);
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  hitSite(p) {
    if (!this.site) return false;
    const s = this.toScreen(this.site);
    const half = Math.max(12, ((this.logistics?.platform.side || 80) * this.view.scale) / 2);
    return Math.abs(s.x - p.x) <= half && Math.abs(s.y - p.y) <= half;
  }

  /** Play the design reveal: nodes, then routes, then the factory, then stations. */
  playReveal(dur = 2600) {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { this.reveal = null; this.onReveal?.(1); this.draw(); return; }
    this.reveal = { t0: performance.now(), dur };
    this.draw();
  }
  stage(a, b) {
    return Math.max(0, Math.min(1, (this._p - a) / (b - a)));
  }

  draw() {
    if (!this.w) return;
    if (this.reveal) {
      this._p = (performance.now() - this.reveal.t0) / this.reveal.dur;
      if (this._p >= 1) { this._p = 1; this.reveal = null; }
      this.onReveal?.(this._p);
      if (this.reveal && !this._raf) this._raf = requestAnimationFrame(() => { this._raf = null; this.draw(); });
    } else this._p = 1;
    this.maybeLoadFull();
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.drawGround();
    if (this.world) {
      this.drawWorldNetwork();
      this.drawNodes();
      this.drawWorldHub();
      if (this.aiSite) this.drawAiSite();
      return;
    }
    if (this.logistics) this.drawRoutes();
    this.drawNodes();
    if (this.site) this.drawSite();
    if (this.logistics && this.guide) this.drawStations();
    if (this.aiSite) this.drawAiSite();
  }

  drawGround() {
    const { ctx } = this;
    const a = this.toScreen({ x: WORLD.minX, y: WORLD.minY });
    const b = this.toScreen({ x: WORLD.maxX, y: WORLD.maxY });
    ctx.fillStyle = "#0f1418";
    ctx.fillRect(0, 0, this.w, this.h);
    const img = this.images.full || this.images.medium;
    if (img) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, a.x, a.y, b.x - a.x, b.y - a.y);
    } else {
      // No map picture (blocked or offline): sketch the land from the nodes.
      ctx.fillStyle = "#3f6b75";
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      const land = this.landSketch();
      if (land) ctx.drawImage(land, a.x, a.y, b.x - a.x, b.y - a.y);
    }
    // 1 km grid, faint
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(15,20,24,.18)";
    ctx.font = "600 11px Barlow, sans-serif";
    for (let x = -3000; x <= 4000; x += 1000) {
      const s = this.toScreen({ x, y: 0 });
      ctx.beginPath(); ctx.moveTo(s.x, Math.max(a.y, 0)); ctx.lineTo(s.x, Math.min(b.y, this.h)); ctx.stroke();
    }
    for (let y = -3000; y <= 3000; y += 1000) {
      const s = this.toScreen({ x: 0, y });
      ctx.beginPath(); ctx.moveTo(Math.max(a.x, 0), s.y); ctx.lineTo(Math.min(b.x, this.w), s.y); ctx.stroke();
    }
  }

  /** A rough island shape: soft discs around every node, cached. */
  landSketch() {
    if (this._land && this._landCount === this.nodes.length) return this._land;
    if (!this.nodes.length) return null;
    const size = 1024;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    const kx = size / (WORLD.maxX - WORLD.minX), ky = size / (WORLD.maxY - WORLD.minY);
    g.filter = "blur(10px)";
    g.fillStyle = "#c9bd9b";
    for (const n of this.nodes) {
      g.beginPath();
      g.arc((n.x - WORLD.minX) * kx, (n.y - WORLD.minY) * ky, 430 * kx, 0, Math.PI * 2);
      g.fill();
    }
    this._land = c;
    this._landCount = this.nodes.length;
    return c;
  }

  drawNodes() {
    const { ctx } = this;
    const z = this.view.scale;
    const showIcons = z > 0.22;
    const redraw = () => this.draw();
    // Unused first, used on top.
    const list = this.nodes.filter((n) => this.visible(n));
    list.sort((p, q) => (this.used.has(p.id) ? 1 : 0) - (this.used.has(q.id) ? 1 : 0));
    for (const n of list) {
      const s = this.toScreen(n);
      if (s.x < -30 || s.y < -30 || s.x > this.w + 30 || s.y > this.h + 30) continue;
      const used = this.used.get(n.id);
      const excluded = this.excluded.has(n.id);
      const pur = PURITY[n.purity] || 1;
      const r = (used ? 5 : 3) + pur * (z > 0.3 ? 1.6 : 1.1);
      const col = RESOURCE_COLORS[n.resource] || "#888";
      const pop = used ? this.stage(0.02 + (n.x % 7) * 0.01, 0.3) : 1;
      if (used && pop < 1) {
        ctx.beginPath(); ctx.arc(s.x, s.y, r + 4 + (1 - pop) * 26, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${0.8 * pop})`; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.globalAlpha = excluded ? 0.5 : this.logistics && !used ? 0.75 - 0.2 * (1 - this.stage(0, 0.2)) : pop;
      if (used && showIcons) {
        const R = 15;
        ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(20,24,30,.9)"; ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.stroke();
        const img = canvasIcon(n.resource, redraw);
        if (img && img.complete && img.naturalWidth) ctx.drawImage(img, s.x - 11, s.y - 11, 22, 22);
      } else {
        ctx.beginPath();
        if (n.kind === "well") { ctx.rect(s.x - r * 0.8, s.y - r * 0.8, r * 1.6, r * 1.6); } else ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.fillStyle = excluded ? "#666" : col;
        ctx.fill();
        ctx.lineWidth = used ? 2.5 : 1;
        ctx.strokeStyle = used ? "#fff" : "rgba(15,20,24,.85)";
        ctx.stroke();
      }
      if (excluded) {
        ctx.strokeStyle = "#ff5a5a"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(s.x - 5, s.y - 5); ctx.lineTo(s.x + 5, s.y + 5); ctx.moveTo(s.x + 5, s.y - 5); ctx.lineTo(s.x - 5, s.y + 5); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if ((this.selected && this.selected.id === n.id) || this.hover === n) {
        ctx.beginPath(); ctx.arc(s.x, s.y, (used && showIcons ? 15 : r) + 5, 0, Math.PI * 2);
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
      }
      if (used && z > 0.7) {
        const text = `${fmt(used.rate)}/min, ${Math.round(used.clock * 100)}%`;
        pill(ctx, text, s.x + 19, s.y + 4, "#fff", "rgba(20,24,30,.88)");
      }
    }
  }

  drawRoutes() {
    const { ctx } = this;
    const ring = this.stage(0.12, 0.32);
    for (const o of this.logistics.outposts) {
      if (o.onSite || ring <= 0) continue;
      const s = this.toScreen(o);
      ctx.globalAlpha = ring;
      const rad = Math.max(16, 250 * this.view.scale * 0.7);
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = "rgba(255,255,255,.85)";
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(s.x, s.y, rad, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    const routes = this.logistics.routes;
    routes.forEach((r, i) => {
      const q = this.stage(0.25 + (i / Math.max(1, routes.length)) * 0.25, 0.55 + (i / Math.max(1, routes.length)) * 0.2);
      if (q <= 0) return;
      const a = this.toScreen(r.fromXY);
      const full = this.toScreen(r.toXY);
      const e = 1 - (1 - q) ** 3;
      const b = { x: a.x + (full.x - a.x) * e, y: a.y + (full.y - a.y) * e };
      const mode = r.chosen || r.best.mode;
      const col = MODE_COLORS[mode];
      ctx.lineCap = "round";
      // dark casing for contrast on the light map
      const path = () => {
        ctx.beginPath(); ctx.moveTo(a.x, a.y);
        if (mode === "drone") {
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
          ctx.quadraticCurveTo(mx - dy * 0.2, my + dx * 0.2, b.x, b.y);
        } else ctx.lineTo(b.x, b.y);
      };
      ctx.strokeStyle = "rgba(15,20,24,.75)";
      ctx.lineWidth = mode === "train" ? 10 : 7;
      ctx.setLineDash(mode === "drone" ? [2, 8] : mode === "truck" ? [14, 8] : []);
      path(); ctx.stroke();
      ctx.strokeStyle = col;
      ctx.lineWidth = mode === "train" ? 6 : 4;
      path(); ctx.stroke();
      if (mode === "train") {
        ctx.setLineDash([3, 7]); ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.lineWidth = 2; path(); ctx.stroke();
      }
      ctx.setLineDash([]);
      // Label 60% of the way out from the factory, only if the line is long enough to read.
      if (q >= 1 && Math.hypot(b.x - a.x, b.y - a.y) > 140) {
        const total = Object.values(r.items).reduce((s, v) => s + v, 0);
        const text = `${r.from}: ${modeName(mode)}, ${fmt(total)}/min, ${(r.distance / 1000).toFixed(1)} km`;
        pill(ctx, text, b.x + (a.x - b.x) * 0.6, b.y + (a.y - b.y) * 0.6, "#fff", "rgba(20,24,30,.9)", col, true);
      }
    });
  }

  /** World mining: rail network (double track), drone routes and outposts. */
  drawWorldNetwork() {
    const { ctx } = this;
    const w = this.world;
    const z = this.view.scale;
    const ring = this.stage(0.1, 0.3);
    for (const o of w.outposts) {
      if (ring <= 0) break;
      const s = this.toScreen(o);
      ctx.globalAlpha = ring;
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = o.mode === "train" ? MODE_COLORS.train : MODE_COLORS.drone;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(s.x, s.y, Math.max(10, 350 * z * 0.6), 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
    const edges = w.network.edges;
    // rails grow outwards from the hub
    edges.forEach((e, i) => {
      const q = this.stage(0.25 + (i / Math.max(1, edges.length)) * 0.35, 0.4 + (i / Math.max(1, edges.length)) * 0.35);
      if (q <= 0) return;
      const a = this.toScreen(e.a), full = this.toScreen(e.b);
      const b = { x: a.x + (full.x - a.x) * q, y: a.y + (full.y - a.y) * q };
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(15,20,24,.8)"; ctx.lineWidth = 9;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.strokeStyle = MODE_COLORS.train; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      ctx.setLineDash([3, 6]); ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
    });
    const drones = w.outposts.filter((o) => o.mode === "drone");
    drones.forEach((o, i) => {
      const q = this.stage(0.45 + (i / Math.max(1, drones.length)) * 0.3, 0.6 + (i / Math.max(1, drones.length)) * 0.3);
      if (q <= 0) return;
      const a = this.toScreen(o), hb = this.toScreen(w.hub);
      const mx = (a.x + hb.x) / 2, my = (a.y + hb.y) / 2, dx = hb.x - a.x, dy = hb.y - a.y;
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, this.w, this.h); ctx.clip();
      ctx.strokeStyle = MODE_COLORS.drone; ctx.lineWidth = 3; ctx.setLineDash([2, 7]); ctx.lineCap = "round";
      ctx.beginPath(); ctx.moveTo(a.x, a.y);
      // draw a partial quadratic curve
      const steps = 24;
      for (let k = 1; k <= Math.round(steps * q); k++) {
        const t = k / steps;
        const x = (1 - t) ** 2 * a.x + 2 * (1 - t) * t * (mx - dy * 0.15) + t * t * hb.x;
        const y = (1 - t) ** 2 * a.y + 2 * (1 - t) * t * (my + dx * 0.15) + t * t * hb.y;
        ctx.lineTo(x, y);
      }
      ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
    });
    // station names at the outposts
    if (z > 0.3 && this.stage(0.85, 1) > 0) {
      ctx.globalAlpha = this.stage(0.85, 1);
      for (const o of w.outposts) {
        const s = this.toScreen(o);
        if (s.x < -50 || s.y < -50 || s.x > this.w + 50 || s.y > this.h + 50) continue;
        const text = o.mode === "train" ? `${o.names.load}: ${o.platforms.length} platforms, ${o.trains} train${o.trains > 1 ? "s" : ""}` : `${o.names.load}: ${o.drones} drone${o.drones > 1 ? "s" : ""}`;
        pill(ctx, text, s.x + 14, s.y - 16, "#fff", "rgba(20,24,30,.92)", o.mode === "train" ? MODE_COLORS.train : MODE_COLORS.drone);
      }
      ctx.globalAlpha = 1;
    }
  }

  drawWorldHub() {
    const { ctx } = this;
    const w = this.world;
    const g = this.stage(0.6, 0.9);
    if (g <= 0) return;
    const s = this.toScreen(w.hub);
    const r = 10 + 8 * g;
    ctx.globalAlpha = g;
    ctx.fillStyle = "rgba(255,181,71,.95)";
    ctx.strokeStyle = "#5a3500";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.rect(s.x - r, s.y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#2a1a00";
    ctx.font = "700 12px 'Barlow Semi Condensed', sans-serif";
    ctx.fillText("★", s.x - 5, s.y + 5);
    ctx.globalAlpha = 1;
    const c = w.counts;
    pill(ctx, `${w.hubName}: ${c.hubStations} train stations, ${c.hubPlatforms} platforms, ${c.dronePorts / 2} drone ports`, s.x, s.y - r - 16, "#2a1a00", "#ffb547", null, true, "700 13px 'Barlow Semi Condensed', sans-serif");
  }

  /** Factory size: the blueprint placement plan when known, else the rough layout. */
  factoryShape() {
    if (this.placement) return { side: this.placement.side, floors: this.placement.floors.length, kind: "placement" };
    if (this.logistics) return { side: this.logistics.platform.side, floors: this.logistics.platform.floors.length, kind: "platform" };
    return { side: 80, floors: 1, kind: "none" };
  }

  drawSite() {
    const { ctx } = this;
    const s = this.toScreen(this.site);
    const shape = this.factoryShape();
    const side = shape.side;
    const grow = this.logistics ? this.stage(0.55, 0.85) : 1;
    if (grow <= 0) return;
    const ease = 1 - (1 - grow) ** 3;
    const px = Math.max(18, side * this.view.scale) * (0.6 + 0.4 * ease);
    const floors = shape.floors;
    ctx.globalAlpha = ease;
    for (let i = Math.min(floors, 4) - 1; i > 0; i--) {
      ctx.fillStyle = "rgba(120,70,0,.45)";
      ctx.fillRect(s.x - px / 2 + i * 3, s.y - px / 2 - i * 3, px, px);
    }
    ctx.fillStyle = px > 110 && shape.kind === "placement" ? "rgba(38,43,50,.92)" : "rgba(255,181,71,.9)";
    ctx.strokeStyle = "#5a3500";
    ctx.lineWidth = 2;
    ctx.fillRect(s.x - px / 2, s.y - px / 2, px, px);
    ctx.strokeRect(s.x - px / 2, s.y - px / 2, px, px);
    const k = px / side;
    if (px > 110 && shape.kind === "placement") {
      // foundation grid and the real blueprint modules of the ground floor
      ctx.strokeStyle = "rgba(255,255,255,.08)";
      ctx.lineWidth = 1;
      if (k * 8 > 5) for (let i = 0; i <= side; i += 8) {
        ctx.beginPath(); ctx.moveTo(s.x - px / 2 + i * k, s.y - px / 2); ctx.lineTo(s.x - px / 2 + i * k, s.y + px / 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s.x - px / 2, s.y - px / 2 + i * k); ctx.lineTo(s.x + px / 2, s.y - px / 2 + i * k); ctx.stroke();
      }
      const f = this.placement.floors[0];
      ctx.font = `600 ${Math.max(9, Math.min(13, 3 * k))}px Barlow, sans-serif`;
      for (const row of f.rows) {
        for (const m of row.mods) {
          const x = s.x - px / 2 + (row.x + m.x) * k, y = s.y - px / 2 + row.y * k;
          ctx.fillStyle = m.bp ? "rgba(255,181,71,.85)" : "rgba(154,166,178,.45)";
          ctx.fillRect(x, y, m.w * k, m.d * k);
          ctx.strokeStyle = m.bp ? "#7a4d00" : "#6f7b88";
          ctx.strokeRect(x, y, m.w * k, m.d * k);
        }
        if (k > 1.4) {
          const lx = s.x - px / 2 + row.x * k, ly = s.y - px / 2 + (row.y + row.d) * k;
          ctx.fillStyle = "rgba(20,24,30,.9)";
          const lw = ctx.measureText(row.step.name).width;
          ctx.fillRect(lx, ly, lw + 6, 15);
          ctx.fillStyle = "#e8ecf0";
          ctx.fillText(row.step.name, lx + 3, ly + 11);
        }
      }
    } else if (this.logistics && px > 110) {
      const f = this.logistics.platform.floors[0];
      ctx.fillStyle = "rgba(30,24,16,.8)";
      for (const row of f.rows) for (const m of row.machines) ctx.fillRect(s.x - px / 2 + m.x * k, s.y - px / 2 + m.y * k, m.w * k, m.l * k);
    }
    ctx.globalAlpha = 1;
    const label = this.logistics ? `Factory, ${side}×${side} m, ${floors} floor${floors > 1 ? "s" : ""}` : "Factory";
    pill(ctx, label, s.x, s.y - px / 2 - 16 - Math.min(floors - 1, 3) * 3, "#2a1a00", FACTORY, null, true, "700 13px 'Barlow Semi Condensed', sans-serif");
  }

  /** Station markers at both ends of every train, truck and drone route, named. */
  drawStations() {
    const { ctx } = this;
    const show = this.stage(0.82, 1);
    if (show <= 0) return;
    const half = this.factoryShape().side / 2 + 6;
    const z = this.view.scale;
    ctx.globalAlpha = show;
    for (const g of this.guide.routes) {
      if (g.onSite || !["train", "truck", "drone"].includes(g.mode)) continue;
      const r = this.logistics.routes.find((x) => x.from === g.id);
      if (!r) continue;
      const dx = r.fromXY.x - this.site.x, dy = r.fromXY.y - this.site.y;
      const t = half / Math.max(Math.abs(dx), Math.abs(dy), 1);
      const fEnd = { x: this.site.x + dx * t, y: this.site.y + dy * t };
      const d = Math.hypot(dx, dy) || 1;
      const oEnd = { x: r.fromXY.x - (dx / d) * 40, y: r.fromXY.y - (dy / d) * 40 };
      const names = g.names.filter((n) => /Station|Drone Port/.test(n.kind));
      const ends = [[oEnd, names[0]?.name], [fEnd, names[1]?.name]];
      const col = MODE_COLORS[g.mode];
      const ang = Math.atan2(dy, dx);
      for (const [p, name] of ends) {
        const s = this.toScreen(p);
        const L = g.mode === "train" ? Math.max(14, (16 + 16 * (g.platforms?.length || 1)) * z) : Math.max(10, 14 * z);
        const Wd = g.mode === "train" ? Math.max(6, 10 * z) : Math.max(8, 10 * z);
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(g.mode === "train" ? ang : 0);
        ctx.fillStyle = "rgba(20,24,30,.9)";
        ctx.fillRect(-L / 2 - 2, -Wd / 2 - 2, L + 4, Wd + 4);
        ctx.fillStyle = col;
        if (g.mode === "drone") { ctx.beginPath(); ctx.arc(0, 0, Wd / 2, 0, Math.PI * 2); ctx.fill(); }
        else ctx.fillRect(-L / 2, -Wd / 2, L, Wd);
        ctx.restore();
        if (name && z > 0.3) pill(ctx, name, s.x + 12, s.y + 18, "#fff", "rgba(20,24,30,.92)", col);
      }
    }
    ctx.globalAlpha = 1;
  }

  drawAiSite() {
    const { ctx } = this;
    const s = this.toScreen(this.aiSite);
    ctx.strokeStyle = "#ff4fd8";
    ctx.lineWidth = 3;
    ctx.setLineDash([5, 4]);
    ctx.beginPath(); ctx.arc(s.x, s.y, 22, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(s.x - 9, s.y); ctx.lineTo(s.x + 9, s.y); ctx.moveTo(s.x, s.y - 9); ctx.lineTo(s.x, s.y + 9); ctx.stroke();
    pill(ctx, "AI suggested site", s.x + 28, s.y + 4, "#fff", "#a3168a");
  }
}

/** A text label on a rounded background. */
function pill(ctx, text, x, y, fg, bg, accent = null, center = false, font = "600 12px Barlow, sans-serif") {
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const w = tw + 12 + (accent ? 6 : 0);
  const left = center ? x - w / 2 : x;
  ctx.fillStyle = bg;
  roundRect(ctx, left, y - 11, w, 20, 4);
  ctx.fill();
  if (accent) { ctx.fillStyle = accent; roundRect(ctx, left, y - 11, 5, 20, 2); ctx.fill(); }
  ctx.fillStyle = fg;
  ctx.fillText(text, left + 6 + (accent ? 6 : 0), y + 3.5);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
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
  ctx.fillStyle = "#14181d";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#2a2f36";
  ctx.fillRect(ox, oy, platform.side * k, platform.side * k);
  ctx.strokeStyle = "rgba(255,255,255,.07)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= platform.side; i += 8) {
    ctx.beginPath(); ctx.moveTo(ox + i * k, oy); ctx.lineTo(ox + i * k, oy + platform.side * k); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(ox, oy + i * k); ctx.lineTo(ox + platform.side * k, oy + i * k); ctx.stroke();
  }
  const floor = platform.floors[floorIndex];
  if (!floor) return;
  for (const row of floor.rows) {
    ctx.fillStyle = "rgba(61,124,255,.35)";
    ctx.fillRect(ox + row.x * k, oy + (row.y + row.h - 3) * k, row.w * k, 2 * k);
    for (const m of row.machines) {
      ctx.fillStyle = FACTORY;
      ctx.fillRect(ox + m.x * k, oy + m.y * k, m.w * k, m.l * k);
      ctx.strokeStyle = "rgba(0,0,0,.4)";
      ctx.strokeRect(ox + m.x * k, oy + m.y * k, m.w * k, m.l * k);
    }
    const label = `${row.machines.length}× ${row.step.name} (${data.machines[row.step.machine].name}, ${Math.round(row.step.clock * 100)}%)`;
    const fs = Math.max(9, Math.min(12, 4.5 * k));
    ctx.font = `600 ${fs}px Barlow, sans-serif`;
    const tw = ctx.measureText(label).width;
    const ly = oy + (row.y + row.h - 3) * k;
    ctx.fillStyle = "rgba(20,24,30,.92)";
    ctx.fillRect(ox + row.x * k, ly, tw + 6, fs + 3);
    ctx.fillStyle = "#e8ecf0";
    ctx.fillText(label, ox + row.x * k + 3, ly + fs);
  }
}
