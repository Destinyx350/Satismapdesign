// Canvas map: the in-game map, resource nodes, factory platform, outposts
// and transport routes.
import { WORLD, PURITY } from "./logistics.js";
import { canvasIcon } from "./icons.js";
import { railScale, drawLine, drawTrains, drawJunction, drawStation, junctionRadius, legDirections, signal, laneLabel, laneColour } from "./railview.js";
import { trainLength } from "./rail.js";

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
  /**
   * @param canvas the map canvas
   * @param onClick (worldPoint, hit, screenPoint) for a click without a drag
   * @param onHover (worldPoint, hit, screenPoint) as the pointer moves
   * @param onBox (rect in metres, remove) after a box-select drag
   * @param onView () after every redraw (to keep popups pinned)
   */
  constructor(canvas, { onClick, onHover, onBox, onView } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.onClick = onClick;
    this.onHover = onHover;
    this.onBox = onBox;
    this.onView = onView;
    this.nodes = [];
    this.used = new Map();
    this.excluded = new Set();
    this.hidden = new Set(); // resources filtered out
    this.pickSet = null;     // world mining: ids of the chosen nodes
    this.onlyUsed = false;
    this.logistics = null;
    this.site = null;
    this.aiSite = null;
    this.selected = null;    // a selected node
    this.focus = null;       // { type, key } of the object with an open popup
    this.hover = null;       // hovered node
    this.hoverHit = null;    // hovered object of any kind
    this.layer = "map";
    this.layerInfo = {};
    this.layerImg = {};      // key -> { medium, full }
    this.opts = { grid: true, labels: true, icons: true, animate: true };
    this.view = { cx: (WORLD.minX + WORLD.maxX) / 2, cy: (WORLD.minY + WORLD.maxY) / 2, scale: 0.1 };
    this.tool = "select";
    this.world = null;     // world mining plan
    this.placement = null; // blueprint placement plan (metres)
    this.guide = null;     // logistics guide (station names)
    this.reveal = null;    // design animation { t0, dur }
    this.onReveal = null;
    this.measure = [];     // measuring points (metres)
    this.box = null;       // box-select drag (screen)
    this.hits = [];
    this._p = 1;
    this.reduced = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    this.bind();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  /* ---------- map pictures ---------- */

  /** The in-game map picture: a medium image first, the full-size one once you zoom in. */
  setMapImage(info) { this.setLayerInfo("map", info); }
  setLayerInfo(key, info) {
    if (!info) return;
    this.layerInfo[key] = info;
    if (key === this.layer) this.loadLayer(key, false);
  }
  setLayer(key) {
    this.layer = key;
    if (key !== "sketch") this.loadLayer(key, false);
    this.draw();
  }
  loadLayer(key, full) {
    const info = this.layerInfo[key];
    if (!info) return;
    const slot = (this.layerImg[key] ||= {});
    const which = full ? "full" : "medium";
    if (slot[which] || slot["loading_" + which]) return;
    slot["loading_" + which] = true;
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.onload = () => { slot[which] = img; this.draw(); };
    img.onerror = () => { slot["failed_" + which] = true; this.draw(); };
    img.src = full ? info.full : info.medium || info.full;
  }
  maybeLoadFull() {
    if (this.layer !== "sketch" && this.view.scale >= 0.45) this.loadLayer(this.layer, true);
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.w = r.width;
    this.h = r.height;
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!this.fitted && r.width > 0) { this.fit(false); this.fitted = true; }
    this.draw();
  }

  /* ---------- view: zoom, pan, fly ---------- */

  fitView() {
    const ww = WORLD.maxX - WORLD.minX;
    const wh = WORLD.maxY - WORLD.minY;
    return { cx: (WORLD.minX + WORLD.maxX) / 2, cy: (WORLD.minY + WORLD.maxY) / 2, scale: Math.min(this.w / ww, this.h / wh) * 0.98 };
  }
  fit(animate = true) {
    const v = this.fitView();
    this.flyTo({ x: v.cx, y: v.cy }, v.scale, animate ? 500 : 0);
  }

  zoom(f, sx = this.w / 2, sy = this.h / 2, animate = false) {
    const scale = Math.min(8, Math.max(0.04, this.view.scale * f));
    // keep the world point under (sx, sy) where it is
    const before = this.toWorld(sx, sy);
    const cx = before.x - (sx - this.w / 2) / scale;
    const cy = before.y - (sy - this.h / 2) / scale;
    if (animate) this.flyTo({ x: cx, y: cy }, scale, 260);
    else { this.fly = null; this.view = { cx, cy, scale }; this.draw(); }
  }

  /** Smoothly move the view to centre on p at the given scale. */
  flyTo(p, scale = this.view.scale, dur = 550) {
    scale = Math.min(8, Math.max(0.04, scale));
    if (this.reduced || dur <= 0 || !this.w) {
      this.fly = null;
      this.view = { cx: p.x, cy: p.y, scale };
      this.draw();
      return;
    }
    this.fly = { from: { ...this.view }, to: { cx: p.x, cy: p.y, scale }, t0: performance.now(), dur };
    this.draw();
  }
  stepFly() {
    if (!this.fly) return;
    const { from, to, t0, dur } = this.fly;
    const t = Math.min(1, (performance.now() - t0) / dur);
    const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
    // zoom in log space so the motion feels even
    const ls = Math.log(from.scale) + (Math.log(to.scale) - Math.log(from.scale)) * e;
    this.view = { cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, scale: Math.exp(ls) };
    if (t >= 1) this.fly = null;
  }

  centerOn(p, scale) {
    this.flyTo(p, scale || this.view.scale, 0);
  }

  /** Zoom so that all given points are visible. */
  frame(points, pad = 80, animate = true) {
    if (!points.length) return;
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const s = Math.min((this.w - pad * 2) / Math.max(1200, maxX - minX), (this.h - pad * 2) / Math.max(1200, maxY - minY));
    this.flyTo({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 }, Math.min(2, Math.max(0.06, s)), animate ? 650 : 0);
  }

  toScreen(p) {
    return { x: (p.x - this.view.cx) * this.view.scale + this.w / 2, y: (p.y - this.view.cy) * this.view.scale + this.h / 2 };
  }
  toWorld(sx, sy) {
    return { x: (sx - this.w / 2) / this.view.scale + this.view.cx, y: (sy - this.h / 2) / this.view.scale + this.view.cy };
  }

  /* ---------- input ---------- */

  bind() {
    const c = this.canvas;
    let drag = null;
    const pointers = new Map();
    let pinch = null;
    const pos = (e) => { const r = c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    c.addEventListener("pointerdown", (e) => {
      if (e.button === 2) return;
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, pos(e));
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
        drag = null;
        this.box = null;
        return;
      }
      const p = pos(e);
      drag = { start: p, last: p, moved: false, box: this.tool === "box", remove: e.altKey || e.shiftKey };
      this.fly = null;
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
      if (!drag) {
        const hit = this.hitTest(p);
        const node = hit?.type === "node" ? hit.data : null;
        const changed = node !== this.hover || !sameHit(hit, this.hoverHit);
        this.hover = node;
        this.hoverHit = hit;
        c.classList.toggle("over", !!hit);
        if (changed) this.draw();
        this.onHover?.(this.toWorld(p.x, p.y), hit, p);
        if (this.tool === "measure" && this.measure.length) { this.measureHover = this.toWorld(p.x, p.y); this.draw(); }
        return;
      }
      const dx = p.x - drag.last.x;
      const dy = p.y - drag.last.y;
      if (Math.abs(p.x - drag.start.x) + Math.abs(p.y - drag.start.y) > 4) { drag.moved = true; if (!drag.box) c.classList.add("dragging"); }
      if (drag.moved && drag.box) {
        this.box = { a: drag.start, b: p, remove: drag.remove || e.altKey || e.shiftKey };
        this.draw();
      } else if (drag.moved) {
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
      if (drag?.box && drag.moved && this.box && e.type === "pointerup") {
        const a = this.toWorld(this.box.a.x, this.box.a.y), b = this.toWorld(this.box.b.x, this.box.b.y);
        this.onBox?.({ minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y) }, this.box.remove);
        this.box = null;
        this.draw();
      } else if (drag && !drag.moved && e.type === "pointerup") {
        const w = this.toWorld(p.x, p.y);
        if (this.tool === "measure") {
          this.measure.push(w);
          this.draw();
        } else this.onClick?.(w, this.hitTest(p), p, e);
      }
      this.box = null;
      drag = null;
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);
    c.addEventListener("pointerleave", () => {
      if (drag) return;
      this.hover = null; this.hoverHit = null; this.measureHover = null;
      c.classList.remove("over");
      this.onHover?.(null, null, null);
      this.draw();
    });
    c.addEventListener("dblclick", (e) => {
      if (this.tool === "measure") { this.measure.pop(); this.draw(); return; }
      const p = pos(e);
      this.zoom(e.shiftKey ? 1 / 2 : 2, p.x, p.y, true);
    });
    c.addEventListener("contextmenu", (e) => {
      if (this.tool === "measure" && this.measure.length) { e.preventDefault(); this.measure = []; this.draw(); }
    });
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      const p = pos(e);
      const f = Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * (e.deltaMode === 1 ? 0.05 : 0.0022));
      this.zoom(f, p.x, p.y);
    }, { passive: false });
    c.addEventListener("keydown", (e) => {
      const step = 80 / this.view.scale;
      const keys = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (keys[e.key]) { this.view.cx += keys[e.key][0]; this.view.cy += keys[e.key][1]; this.draw(); e.preventDefault(); }
      if (e.key === "+" || e.key === "=") this.zoom(1.25, undefined, undefined, true);
      if (e.key === "-") this.zoom(0.8, undefined, undefined, true);
      if (e.key === "Escape" && this.measure.length) { this.measure = []; this.draw(); }
    });
  }

  visible(n) {
    if (this.hidden.has(n.resource)) return false;
    if (this.onlyUsed && (this.logistics || this.world) && !this.used.has(n.id)) return false;
    return true;
  }

  hitNode(p) {
    let best = null;
    let bd = this.opts.icons && this.view.scale > 0.22 ? 15 : 11;
    for (const n of this.nodes) {
      if (!this.visible(n)) continue;
      const s = this.toScreen(n);
      const d = Math.hypot(s.x - p.x, s.y - p.y);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  /** Register a clickable shape drawn this frame. */
  addHit(type, key, data, shape, prio) {
    this.hits.push({ type, key, data, shape, prio });
  }

  /**
   * What is under a screen point: { type, key, data }.
   * Types: station, hub, factory, node, outpost, route, woutpost, rail.
   */
  hitTest(p) {
    let best = null, bd = Infinity;
    const consider = (h, d, prio) => {
      if (!best || prio > best.prio || (prio === best.prio && d < bd)) { best = { ...h, prio }; bd = d; }
    };
    for (const h of this.hits) {
      const d = shapeDist(h.shape, p);
      if (d <= 0) consider(h, d, h.prio);
    }
    const n = this.hitNode(p);
    if (n) consider({ type: "node", key: n.id, data: n }, 0, 3);
    if (!best) return null;
    const { prio, ...rest } = best;
    return rest;
  }

  isHot(type, key) {
    return (this.hoverHit && this.hoverHit.type === type && this.hoverHit.key === key) ||
      (this.focus && this.focus.type === type && this.focus.key === key);
  }

  /** Play the design reveal: nodes, then routes, then the factory, then stations. */
  playReveal(dur = 2600) {
    if (this.reduced) { this.reveal = null; this.onReveal?.(1); this.draw(); return; }
    this.reveal = { t0: performance.now(), dur };
    this.draw();
  }
  stage(a, b) {
    return Math.max(0, Math.min(1, (this._p - a) / (b - a)));
  }

  /** True while something moves on the map (flow dashes). */
  animating() {
    return this.opts.animate && !this.reduced && !!(this.world || this.logistics) && document.visibilityState !== "hidden";
  }

  draw() {
    if (!this.w) return;
    if (this._queued) return;
    this._queued = true;
    requestAnimationFrame(() => { this._queued = false; this.render(); });
  }

  render() {
    this.stepFly();
    const now = performance.now();
    if (this.reveal) {
      this._p = (now - this.reveal.t0) / this.reveal.dur;
      if (this._p >= 1) { this._p = 1; this.reveal = null; }
      this.onReveal?.(this._p);
    } else this._p = 1;
    this.t = now / 1000;
    this.maybeLoadFull();
    this.hits = [];
    this._labels = [];
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.drawGround();
    if (this.saveLayer) this.drawSaveLayer();
    if (this.world) {
      this.drawWorldNetwork();
      this.drawNodes();
      this.drawWorldHub();
    } else {
      if (this.others?.length) this.drawOthers();
      if (this.supply && this.site) this.drawSupply();
      if (this.power?.ok && this.site) this.drawPower();
      if (this.logistics) this.drawRoutes();
      this.drawNodes();
      if (this.site) this.drawSite();
      if (this.logistics && this.guide) this.drawStations();
    }
    if (this.aiSite) this.drawAiSite();
    this.drawMeasure();
    this.drawBox();
    this.drawScale();
    this.onView?.();
    if (this.reveal || this.fly) this.draw();
    else if (this.animating()) {
      clearTimeout(this._tick);
      this._tick = setTimeout(() => this.draw(), 33);
    }
  }

  /* ---------- ground ---------- */

  drawGround() {
    const { ctx } = this;
    const a = this.toScreen({ x: WORLD.minX, y: WORLD.minY });
    const b = this.toScreen({ x: WORLD.maxX, y: WORLD.maxY });
    ctx.fillStyle = "#0f1418";
    ctx.fillRect(0, 0, this.w, this.h);
    const slot = this.layerImg[this.layer] || {};
    const img = this.layer === "sketch" ? null : slot.full || slot.medium || (this.layerImg.map || {}).medium;
    if (img) {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, a.x, a.y, b.x - a.x, b.y - a.y);
    } else {
      // No map picture (plain style, blocked or offline): sketch the land from the nodes.
      ctx.fillStyle = "#24424a";
      ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
      const land = this.landSketch();
      if (land) ctx.drawImage(land, a.x, a.y, b.x - a.x, b.y - a.y);
    }
    // soft vignette so overlays stand out
    const g = ctx.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    g.addColorStop(0, "rgba(10,14,18,0)");
    g.addColorStop(1, "rgba(10,14,18,.35)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.w, this.h);
    if (!this.opts.grid) return;
    // 1 km grid with edge labels
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(15,20,24,.2)";
    ctx.font = "600 10.5px Barlow, sans-serif";
    ctx.fillStyle = "rgba(232,236,240,.75)";
    const showLabels = this.view.scale > 0.05;
    for (let x = -3000; x <= 4000; x += 1000) {
      const s = this.toScreen({ x, y: 0 });
      ctx.beginPath(); ctx.moveTo(s.x, Math.max(a.y, 0)); ctx.lineTo(s.x, Math.min(b.y, this.h)); ctx.stroke();
      if (showLabels && s.x > 30 && s.x < this.w - 30) ctx.fillText(`${x / 1000} km`, s.x + 3, Math.max(a.y, 0) + 58);
    }
    for (let y = -3000; y <= 3000; y += 1000) {
      const s = this.toScreen({ x: 0, y });
      ctx.beginPath(); ctx.moveTo(Math.max(a.x, 0), s.y); ctx.lineTo(Math.min(b.x, this.w), s.y); ctx.stroke();
      if (showLabels && s.y > 70 && s.y < this.h - 40) ctx.fillText(`${y / 1000} km`, Math.max(a.x, 0) + 4, s.y - 3);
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
    g.fillStyle = "#b9ae8e";
    for (const n of this.nodes) {
      g.beginPath();
      g.arc((n.x - WORLD.minX) * kx, (n.y - WORLD.minY) * ky, 430 * kx, 0, Math.PI * 2);
      g.fill();
    }
    this._land = c;
    this._landCount = this.nodes.length;
    return c;
  }

  /* ---------- the player's own save ---------- */

  /** Existing railways, factories, buildings and named stations from the player's save. */
  drawSaveLayer() {
    const { ctx } = this;
    const sv = this.saveLayer;
    const z = this.view.scale;
    // railways: dark track with a light centre line
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    const railPath = () => {
      ctx.beginPath();
      for (const line of sv.rails) {
        for (let i = 0; i < line.length; i += 2) {
          const p = this.toScreen({ x: line[i], y: line[i + 1] });
          if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
        }
      }
    };
    railPath(); ctx.strokeStyle = "rgba(15,20,24,.75)"; ctx.lineWidth = Math.max(2.5, 6 * z); ctx.stroke();
    railPath(); ctx.strokeStyle = "rgba(220,226,232,.85)"; ctx.lineWidth = Math.max(1, 2 * z); ctx.stroke();
    // factories: outlined areas
    for (const f of sv.factories) {
      const a = this.toScreen({ x: f.minX - 20, y: f.minY - 20 }), b = this.toScreen({ x: f.maxX + 20, y: f.maxY + 20 });
      if (b.x < -20 || b.y < -20 || a.x > this.w + 20 || a.y > this.h + 20) continue;
      const hot = this.isHot("savefactory", f.id);
      const w = Math.max(10, b.x - a.x), h = Math.max(10, b.y - a.y);
      ctx.fillStyle = hot ? "rgba(155,109,255,.32)" : "rgba(155,109,255,.18)";
      roundRect(ctx, a.x, a.y, w, h, 6); ctx.fill();
      ctx.setLineDash([6, 4]); ctx.strokeStyle = hot ? "#fff" : "#b89bff"; ctx.lineWidth = hot ? 2.5 : 1.6; ctx.stroke(); ctx.setLineDash([]);
      this.addHit("savefactory", f.id, f, { r: [a.x, a.y, w, h] }, 2);
      if (this.opts.labels && z > 0.08) this.label(`Your factory ${f.id}: ${f.size} buildings`, a.x + w / 2, a.y - 10, "#fff", "rgba(60,40,110,.92)", null, true);
    }
    // buildings once zoomed in
    if (z > 0.45) {
      const redraw = () => this.draw();
      for (const bld of sv.buildings) {
        const p = this.toScreen(bld);
        if (p.x < -20 || p.y < -20 || p.x > this.w + 20 || p.y > this.h + 20) continue;
        const sz = Math.max(6, Math.min(22, 10 * z));
        ctx.fillStyle = bld.k === "power" ? "rgba(255,181,71,.9)" : bld.k === "logistics" ? "rgba(91,184,200,.9)" : bld.k === "extractor" ? "rgba(76,208,138,.9)" : "rgba(184,155,255,.9)";
        ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
        if (sz >= 14) { const img = canvasIcon(bld.t, redraw); if (img && img.complete && img.naturalWidth) ctx.drawImage(img, p.x - sz / 2 + 1, p.y - sz / 2 + 1, sz - 2, sz - 2); }
      }
    }
    // named train stations
    for (const [i, st] of sv.stations.entries()) {
      const p = this.toScreen(st);
      if (p.x < -40 || p.y < -40 || p.x > this.w + 40 || p.y > this.h + 40) continue;
      const hot = this.isHot("savestation", i);
      ctx.fillStyle = hot ? "#fff" : "rgba(20,24,30,.95)";
      ctx.fillRect(p.x - 6, p.y - 6, 12, 12);
      ctx.strokeStyle = "#b89bff"; ctx.lineWidth = 2; ctx.strokeRect(p.x - 6, p.y - 6, 12, 12);
      this.addHit("savestation", i, st, { c: [p.x, p.y, 10] }, 5);
      if (this.opts.labels && z > 0.25) this.label(st.name, p.x + 10, p.y - 10, "#fff", "rgba(20,24,30,.92)", "#b89bff");
    }
  }

  /* ---------- nodes ---------- */

  drawNodes() {
    const { ctx } = this;
    const z = this.view.scale;
    const iconZoom = this.opts.icons && z > 0.22;
    const redraw = () => this.draw();
    const picked = this.pickSet;
    const list = this.nodes.filter((n) => this.visible(n));
    // skipped first, then unused, used on top
    const rank = (n) => (picked && !picked.has(n.id) ? 0 : this.used.has(n.id) ? 2 : 1);
    list.sort((p, q) => rank(p) - rank(q));
    for (const n of list) {
      const s = this.toScreen(n);
      if (s.x < -30 || s.y < -30 || s.x > this.w + 30 || s.y > this.h + 30) continue;
      const used = this.used.get(n.id);
      const skipped = (picked && !picked.has(n.id)) || this.excluded.has(n.id);
      const pur = PURITY[n.purity] || 1;
      const col = RESOURCE_COLORS[n.resource] || "#888";
      const hot = this.hover === n || (this.selected && this.selected.id === n.id) || this.isHot("node", n.id);
      const pop = used ? this.stage(0.02 + (Math.abs(n.x) % 7) * 0.01, 0.3) : 1;
      if (used && pop < 1) {
        ctx.beginPath(); ctx.arc(s.x, s.y, 8 + (1 - pop) * 26, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${0.8 * pop})`; ctx.lineWidth = 2; ctx.stroke();
      }
      ctx.globalAlpha = skipped ? 0.42 : (this.logistics || this.world) && !used ? 0.8 : pop;
      let R;
      if (iconZoom && !skipped) {
        R = used ? 15 : 9 + pur * 2;
        ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(20,24,30,.92)"; ctx.fill();
        ctx.lineWidth = used ? 3.5 : 1.5 + pur;
        ctx.strokeStyle = col; ctx.stroke();
        if (used) { ctx.beginPath(); ctx.arc(s.x, s.y, R + 2.5, 0, Math.PI * 2); ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.lineWidth = 1.5; ctx.stroke(); }
        const img = canvasIcon(n.resource, redraw);
        const isz = R * 1.45;
        if (img && img.complete && img.naturalWidth) ctx.drawImage(img, s.x - isz / 2, s.y - isz / 2, isz, isz);
        else { ctx.beginPath(); ctx.arc(s.x, s.y, R * 0.5, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); }
        if (n.kind === "well") { ctx.strokeStyle = "rgba(255,255,255,.8)"; ctx.lineWidth = 1; ctx.strokeRect(s.x - R - 2, s.y - R - 2, (R + 2) * 2, (R + 2) * 2); }
        if (z > 0.45) purityPips(ctx, s.x, s.y + R + 5, n.purity);
      } else {
        R = (used ? 5 : 3) + pur * (z > 0.3 ? 1.6 : 1.1);
        ctx.beginPath();
        if (n.kind === "well") ctx.rect(s.x - R * 0.8, s.y - R * 0.8, R * 1.6, R * 1.6); else ctx.arc(s.x, s.y, R, 0, Math.PI * 2);
        ctx.fillStyle = skipped ? "#5b636c" : col;
        ctx.fill();
        ctx.lineWidth = used ? 2.5 : 1;
        ctx.strokeStyle = used ? "#fff" : "rgba(15,20,24,.85)";
        ctx.stroke();
      }
      if (this.saveUsed?.has(n.id)) {
        // already mined in the player's save: a small purple pickaxe badge
        const bx = s.x + R * 0.75, by = s.y - R * 0.75;
        ctx.beginPath(); ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = "#7c4dff"; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = "#fff"; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(bx - 2.5, by + 2.5); ctx.lineTo(bx + 2.5, by - 2.5); ctx.moveTo(bx - 1, by - 3); ctx.quadraticCurveTo(bx + 3, by - 3, bx + 3, by + 1); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.3; ctx.stroke();
      }
      if (this.excluded.has(n.id)) {
        ctx.strokeStyle = "#ff5a5a"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(s.x - 5, s.y - 5); ctx.lineTo(s.x + 5, s.y + 5); ctx.moveTo(s.x + 5, s.y - 5); ctx.lineTo(s.x - 5, s.y + 5); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (hot) {
        ctx.beginPath(); ctx.arc(s.x, s.y, R + 5, 0, Math.PI * 2);
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 2.5; ctx.stroke();
        ctx.beginPath(); ctx.arc(s.x, s.y, R + 9, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(91,184,200,.6)"; ctx.lineWidth = 3; ctx.stroke();
      }
      if (used && z > 0.7 && this.opts.labels) {
        this.label(`${fmt(used.rate)}/min, ${Math.round(used.clock * 100)}%`, s.x + R + 6, s.y + 4, "#fff", "rgba(20,24,30,.88)");
      }
    }
  }

  /* ---------- factory mode ---------- */

  drawRoutes() {
    const { ctx } = this;
    const ring = this.stage(0.12, 0.32);
    for (const o of this.logistics.outposts) {
      if (o.onSite || ring <= 0) continue;
      const s = this.toScreen(o);
      const hot = this.isHot("route", o.id);
      ctx.globalAlpha = ring;
      const rad = Math.max(16, 250 * this.view.scale * 0.7);
      ctx.fillStyle = hot ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.04)";
      ctx.beginPath(); ctx.arc(s.x, s.y, rad, 0, Math.PI * 2); ctx.fill();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = hot ? "#fff" : "rgba(255,255,255,.85)";
      ctx.lineWidth = hot ? 2.5 : 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      this.addHit("route", o.id, o, { c: [s.x, s.y, rad] }, 1);
      if (this.opts.labels && this.view.scale > 0.12) pill(ctx, o.id, s.x, s.y - rad - 10, "#15191e", "#fff", null, true, "700 12px 'Barlow Semi Condensed', sans-serif");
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
      const hot = this.isHot("route", r.from);
      // trains and trucks follow the ground; drones fly; belts and pipes run straight
      let pts = mode === "drone" ? curvePoints(a, b, 0.2, 24) : [a, b];
      if (r.route && (mode === "train" || mode === "truck")) {
        const all = r.route.points.map((p) => this.toScreen(p));
        pts = q >= 1 ? all : all.slice(0, Math.max(2, Math.ceil(all.length * e)));
      }
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      if (mode === "train" && q >= 1) {
        // a real railway: one train runs on a single track; several need double track and signals
        const trains = r.options.find((o) => o.mode === "train")?.units || 1;
        const S = railScale(this.view.scale);
        if (hot) strokePath(ctx, pts, "rgba(255,255,255,.3)", S.ds * 2 + 16);
        const half = this.factoryShape().side * this.view.scale / 2;
        const lanes = drawLine(ctx, a, b, { path: pts, colourMode: this.opts.trackColours || "direction", inboundSign: 1, ra: 16, rb: Math.max(16, half), pairs: 1, single: trains <= 1, blocks: trains > 1 ? Math.max(2, Math.floor(r.distance * 1.2 / 250)) : 1, key: r.from }, S);
        if (trains > 1 && S.detail >= 1) {
          const u = { x: (b.x - a.x) / (Math.hypot(b.x - a.x, b.y - a.y) || 1), y: (b.y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1) };
          for (const [p, k] of [[{ x: a.x + u.x * 22 - u.y * (S.ds + 6), y: a.y + u.y * 22 + u.x * (S.ds + 6) }, "B"], [{ x: a.x + u.x * 22 + u.y * (S.ds + 6), y: a.y + u.y * 22 - u.x * (S.ds + 6) }, "P"]]) signal(ctx, p, k, S);
        }
        if (this.animating()) drawTrains(ctx, lanes, { tph: trains * 3600 / ((2 * r.distance) / 25 + 60), trainLen: 100, blockLength: 250, loadedTowards: "B" }, S, this.t);
        if (this.opts.labels && trains > 1) for (const ln of lanes) if (ln.p === 0) laneLabel(ctx, ln, ln.inbound ? "→ factory (loaded)" : `→ ${r.from} (empty)`, S, laneColour(ln.inbound, 0));
        this.addHit("route", r.from, r, { line: pts, w: 10 }, 1);
        if (this.opts.labels && Math.hypot(b.x - a.x, b.y - a.y) > 140) {
          const total = Object.values(r.items).reduce((s, v) => s + v, 0);
          this.label(`${r.from}: Train${trains > 1 ? ` ×${trains}, double track` : ""}, ${fmt(total)}/min, ${(r.distance / 1000).toFixed(1)} km`, b.x + (a.x - b.x) * 0.6, b.y + (a.y - b.y) * 0.6, "#fff", hot ? "rgba(40,48,58,.98)" : "rgba(20,24,30,.9)", col, true);
        }
        return;
      }
      if (hot) strokePath(ctx, pts, "rgba(255,255,255,.35)", (mode === "train" ? 10 : 7) + 10);
      strokePath(ctx, pts, "rgba(15,20,24,.75)", mode === "train" ? 10 : 7, mode === "drone" ? [2, 8] : mode === "truck" ? [14, 8] : []);
      strokePath(ctx, pts, col, mode === "train" ? 6 : 4, mode === "drone" ? [2, 8] : mode === "truck" ? [14, 8] : []);
      if (mode === "train") strokePath(ctx, pts, "rgba(255,255,255,.9)", 2, [3, 7]);
      // moving dashes: the direction goods travel (to the factory)
      if (q >= 1 && this.animating()) strokePath(ctx, pts, "rgba(255,255,255,.95)", mode === "train" ? 2.5 : 2, [6, 22], -((this.t * flowSpeed(mode)) % 28));
      this.addHit("route", r.from, r, { line: pts, w: 9 }, 1);
      if (q >= 1 && this.opts.labels && Math.hypot(b.x - a.x, b.y - a.y) > 140) {
        const total = Object.values(r.items).reduce((s, v) => s + v, 0);
        const text = `${r.from}: ${modeName(mode)}, ${fmt(total)}/min, ${(r.distance / 1000).toFixed(1)} km`;
        this.label(text, b.x + (a.x - b.x) * 0.6, b.y + (a.y - b.y) * 0.6, "#fff", hot ? "rgba(40,48,58,.98)" : "rgba(20,24,30,.9)", col, true);
      }
    });
  }

  /** The player's other factories: their site, outposts and routes, in their own colour. */
  drawOthers() {
    const { ctx } = this;
    for (const o of this.others) {
      const col = o.colour;
      ctx.globalAlpha = 0.75;
      for (const r of o.lg.routes) {
        const mode = r.chosen || r.best.mode;
        const pts = (r.route && (mode === "train" || mode === "truck") ? r.route.points : [r.fromXY, r.toXY]).map((p) => this.toScreen(p));
        strokePath(ctx, pts, "rgba(15,20,24,.7)", 6, mode === "drone" ? [2, 7] : []);
        strokePath(ctx, pts, col, 3, mode === "drone" ? [2, 7] : mode === "truck" ? [12, 7] : []);
      }
      for (const e of o.lg.extraction) {
        const s = this.toScreen(e.node);
        ctx.beginPath(); ctx.arc(s.x, s.y, 9, 0, Math.PI * 2);
        ctx.strokeStyle = col; ctx.lineWidth = 2.5; ctx.stroke();
      }
      ctx.globalAlpha = 1;
      const s = this.toScreen(o.lg.site);
      const px = Math.max(14, o.side * this.view.scale);
      const hot = this.isHot("otherfactory", o.i);
      ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(s.x - px / 2 + 4, s.y - px / 2 + 5, px, px);
      ctx.fillStyle = col; ctx.globalAlpha = 0.85; ctx.fillRect(s.x - px / 2, s.y - px / 2, px, px); ctx.globalAlpha = 1;
      ctx.strokeStyle = hot ? "#fff" : "rgba(15,20,24,.9)"; ctx.lineWidth = hot ? 3 : 2; ctx.strokeRect(s.x - px / 2, s.y - px / 2, px, px);
      this.addHit("otherfactory", o.i, o, { r: [s.x - px / 2, s.y - px / 2, px, px] }, 4);
      if (this.opts.labels) this.label(o.name, s.x, s.y - px / 2 - 14, "#15191e", col, null, true, "700 13px 'Barlow Semi Condensed', sans-serif");
    }
  }

  /** A factory fed by the world-mining hub: the hub and the link to it. */
  drawSupply() {
    const { ctx } = this;
    const a = this.toScreen(this.supply.at), b = this.toScreen(this.site);
    strokePath(ctx, [a, b], "rgba(15,20,24,.8)", 10);
    strokePath(ctx, [a, b], "#ffb547", 5);
    if (this.animating()) strokePath(ctx, [a, b], "rgba(255,255,255,.95)", 2, [6, 18], -((this.t * 30) % 24));
    const r = 13;
    ctx.fillStyle = "rgba(255,181,71,.97)"; ctx.strokeStyle = "#5a3500"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.rect(a.x - r, a.y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#2a1a00"; ctx.font = "700 14px 'Barlow Semi Condensed', sans-serif"; ctx.textAlign = "center"; ctx.fillText("★", a.x, a.y + 5); ctx.textAlign = "left";
    if (this.opts.labels) this.label(`${this.supply.name}: world-mining hub`, a.x, a.y - r - 14, "#2a1a00", "#ffb547", null, true, "700 13px 'Barlow Semi Condensed', sans-serif");
  }

  /** The factory's power plant: the plant, its nodes, water pipe and the power line with its poles. */
  drawPower() {
    const { ctx } = this;
    const p = this.power;
    const g = this.stage(0.6, 0.9);
    if (g <= 0) return;
    ctx.globalAlpha = g;
    const a = this.toScreen(p.site), b = this.toScreen(this.site);
    const hot = this.isHot("power", "plant");
    // the power line, with a dot at every pole
    if (hot) strokePath(ctx, [a, b], "rgba(255,255,255,.3)", 12);
    strokePath(ctx, [a, b], "rgba(15,20,24,.75)", 5);
    strokePath(ctx, [a, b], "#ffe14a", 2.4, [9, 6]);
    if (this.animating()) strokePath(ctx, [a, b], "rgba(255,255,255,.9)", 1.6, [3, 21], -((this.t * 60) % 24));
    const n = p.line.poles;
    if (n > 1 && Math.hypot(b.x - a.x, b.y - a.y) / (n - 1) > 7) for (let i = 0; i < n; i++) {
      const q = { x: a.x + ((b.x - a.x) * i) / (n - 1), y: a.y + ((b.y - a.y) * i) / (n - 1) };
      ctx.beginPath(); ctx.arc(q.x, q.y, 2.6, 0, Math.PI * 2); ctx.fillStyle = "#ffe14a"; ctx.fill(); ctx.strokeStyle = "#2a1a00"; ctx.lineWidth = 1; ctx.stroke();
    }
    this.addHit("power", "plant", p, { line: [a, b], w: 7 }, 2);
    // water pipe to the plant
    if (p.water.at) {
      const w = this.toScreen(p.water.at);
      strokePath(ctx, [w, a], "rgba(15,20,24,.75)", 5);
      strokePath(ctx, [w, a], MODE_COLORS.pipe, 2.4);
      ctx.beginPath(); ctx.arc(w.x, w.y, 4, 0, Math.PI * 2); ctx.fillStyle = MODE_COLORS.pipe; ctx.fill();
    }
    // the plant's nodes, joined to it
    for (const e of p.extraction) {
      const s = this.toScreen(e.node);
      strokePath(ctx, [s, a], "rgba(255,225,74,.55)", 1.6, [2, 4]);
      ctx.beginPath(); ctx.arc(s.x, s.y, 13, 0, Math.PI * 2); ctx.strokeStyle = "#ffe14a"; ctx.lineWidth = 2; ctx.stroke();
    }
    // the plant
    const r = Math.max(10, Math.min(26, 40 * this.view.scale));
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillRect(a.x - r + 3, a.y - r + 4, r * 2, r * 2);
    ctx.fillStyle = "#ffe14a"; ctx.strokeStyle = hot ? "#fff" : "#5a4500"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.rect(a.x - r, a.y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
    const img = canvasIcon(p.generator, () => this.draw());
    if (img && img.complete && img.naturalWidth && r >= 12) ctx.drawImage(img, a.x - r + 2, a.y - r + 2, r * 2 - 4, r * 2 - 4);
    else { ctx.fillStyle = "#2a1a00"; ctx.font = `800 ${Math.round(r * 1.2)}px 'Barlow Semi Condensed', sans-serif`; ctx.textAlign = "center"; ctx.fillText("⚡", a.x, a.y + r * 0.42); ctx.textAlign = "left"; }
    this.addHit("power", "plant", p, { r: [a.x - r - 2, a.y - r - 2, r * 2 + 4, r * 2 + 4] }, 5);
    if (this.opts.labels) this.label(`Power plant: ${p.count}× ${p.label}, ${Math.round(p.capacity)} MW`, a.x, a.y - r - 14, "#2a1a00", "#ffe14a", null, true, "700 12px 'Barlow Semi Condensed', sans-serif");
    ctx.globalAlpha = 1;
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
    const hot = this.isHot("factory", "factory");
    ctx.globalAlpha = ease;
    // shadow
    ctx.fillStyle = "rgba(0,0,0,.35)";
    ctx.fillRect(s.x - px / 2 + 5, s.y - px / 2 + 6, px, px);
    for (let i = Math.min(floors, 4) - 1; i > 0; i--) {
      ctx.fillStyle = "rgba(120,70,0,.55)";
      ctx.fillRect(s.x - px / 2 + i * 3, s.y - px / 2 - i * 3, px, px);
    }
    ctx.fillStyle = px > 110 && shape.kind === "placement" ? "rgba(38,43,50,.94)" : "rgba(255,181,71,.92)";
    ctx.strokeStyle = hot ? "#fff" : "#5a3500";
    ctx.lineWidth = hot ? 3 : 2;
    ctx.fillRect(s.x - px / 2, s.y - px / 2, px, px);
    ctx.strokeRect(s.x - px / 2, s.y - px / 2, px, px);
    this.addHit("factory", "factory", null, { r: [s.x - px / 2, s.y - px / 2, px, px] }, 4);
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
      const redraw = () => this.draw();
      for (const row of f.rows) {
        for (const m of row.mods) {
          const x = s.x - px / 2 + (row.x + m.x) * k, y = s.y - px / 2 + row.y * k;
          ctx.fillStyle = m.bp ? "rgba(255,181,71,.85)" : "rgba(154,166,178,.45)";
          ctx.fillRect(x, y, m.w * k, m.d * k);
          ctx.strokeStyle = m.bp ? "#7a4d00" : "#6f7b88";
          ctx.strokeRect(x, y, m.w * k, m.d * k);
          // machine picture in the module once it is big enough
          const mid = row.step.machine;
          const isz = Math.min(m.w * k, m.d * k) * 0.6;
          if (isz > 18 && mid) {
            const img = canvasIcon(mid, redraw);
            if (img && img.complete && img.naturalWidth) ctx.drawImage(img, x + (m.w * k - isz) / 2, y + (m.d * k - isz) / 2, isz, isz);
          }
        }
        if (k > 1.4 && this.opts.labels) {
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
      const ends = [[oEnd, names[0]?.name, "outpost"], [fEnd, names[1]?.name, "factory"]];
      const col = MODE_COLORS[g.mode];
      const ang = Math.atan2(dy, dx);
      for (const [p, name, end] of ends) {
        const s = this.toScreen(p);
        const key = `${g.id}:${end}`;
        const hot = this.isHot("station", key);
        const L = g.mode === "train" ? Math.max(14, (16 + 16 * (g.platforms?.length || 1)) * z) : Math.max(10, 14 * z);
        const Wd = g.mode === "train" ? Math.max(6, 10 * z) : Math.max(8, 10 * z);
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(g.mode === "train" ? ang : 0);
        ctx.fillStyle = hot ? "#fff" : "rgba(20,24,30,.9)";
        ctx.fillRect(-L / 2 - 2, -Wd / 2 - 2, L + 4, Wd + 4);
        ctx.fillStyle = col;
        if (g.mode === "drone") { ctx.beginPath(); ctx.arc(0, 0, Wd / 2, 0, Math.PI * 2); ctx.fill(); }
        else if (g.mode === "train" && g.platforms?.length) {
          // the Train Station, then one platform per car in the item's colour (the locomotive stops at the station)
          const units = g.platforms.length + 1, seg = L / units;
          const dir = end === "factory" ? -1 : 1;   // trains arrive at the factory from the outpost side
          for (let i = 0; i < units; i++) {
            const x0 = dir > 0 ? L / 2 - (i + 1) * seg : -L / 2 + i * seg;
            const p = g.platforms[i - 1];
            ctx.fillStyle = i === 0 ? "#ffb547" : RESOURCE_COLORS[p.res] || (p.fluid ? "#00b4d8" : "#e5533d");
            ctx.fillRect(x0 + 0.6, -Wd / 2, seg - 1.2, Wd);
            if (i > 0 && p.fluid) { ctx.fillStyle = "rgba(0,180,216,.9)"; ctx.fillRect(x0 + 0.6, Wd / 6, seg - 1.2, Wd / 3); }
            if (i > 0 && seg >= 14 && z > 0.9) {
              const img = canvasIcon(p.res, () => this.draw());
              if (img && img.complete && img.naturalWidth) { const sz = Math.min(seg - 2, Wd + 6); ctx.save(); ctx.translate(x0 + seg / 2, 0); ctx.rotate(-(g.mode === "train" ? ang : 0)); ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz); ctx.restore(); }
            }
          }
        } else ctx.fillRect(-L / 2, -Wd / 2, L, Wd);
        ctx.restore();
        this.addHit("station", key, { route: g, name, end }, { c: [s.x, s.y, Math.max(10, L / 2 + 2)] }, 5);
        if (z > 0.75) buildingBadge(ctx, `bld:${{ train: "Train Station", truck: "Truck Station", drone: "Drone Port" }[g.mode]}`, s.x - 12, s.y - 30, 24, col, () => this.draw());
        if (name && z > 0.3 && this.opts.labels) this.label(name, s.x + 12, s.y + 18, "#fff", hot ? "rgba(52,60,70,.98)" : "rgba(20,24,30,.92)", col);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- world mining ---------- */

  /** Rail network (double track), drone routes and outposts. */
  drawWorldNetwork() {
    const { ctx } = this;
    const w = this.world;
    const z = this.view.scale;
    const ring = this.stage(0.1, 0.3);
    for (const o of w.outposts) {
      if (ring <= 0) break;
      const s = this.toScreen(o);
      const hot = this.isHot("woutpost", o.id);
      const rad = Math.max(10, 350 * z * 0.6);
      ctx.globalAlpha = ring;
      const col = o.mode === "train" ? MODE_COLORS.train : MODE_COLORS.drone;
      ctx.fillStyle = hot ? "rgba(255,255,255,.14)" : "rgba(255,255,255,.04)";
      ctx.beginPath(); ctx.arc(s.x, s.y, rad, 0, Math.PI * 2); ctx.fill();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = hot ? "#fff" : col;
      ctx.lineWidth = hot ? 2.5 : 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
      this.addHit("woutpost", o.id, o, { c: [s.x, s.y, rad] }, 2);
    }
    ctx.globalAlpha = 1;
    const anim = this.animating() && this._p >= 1;
    this.drawRail(w, anim);
    const drones = w.outposts.filter((o) => o.mode === "drone");
    drones.forEach((o, i) => {
      const q = this.stage(0.45 + (i / Math.max(1, drones.length)) * 0.3, 0.6 + (i / Math.max(1, drones.length)) * 0.3);
      if (q <= 0) return;
      const a = this.toScreen(o), hb = this.toScreen(w.hub);
      const all = curvePoints(a, hb, 0.15, 24);
      const pts = all.slice(0, Math.max(2, Math.round(all.length * q)));
      const hot = this.isHot("woutpost", o.id);
      if (hot) strokePath(ctx, pts, "rgba(255,255,255,.35)", 12);
      strokePath(ctx, pts, MODE_COLORS.drone, 3, [2, 7]);
      if (anim) {
        // a drone in flight
        const k = (this.t * 0.12 + i * 0.37) % 1;
        const j = Math.min(all.length - 1, Math.floor(k * (all.length - 1)));
        const p = all[j];
        ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = MODE_COLORS.drone; ctx.stroke();
      }
      this.addHit("woutpost", o.id, o, { line: pts, w: 7 }, 1);
    });
    // station or drone port pictures at the outposts once zoomed in
    if (z > 0.6 && this._p >= 1) for (const o of w.outposts) {
      const s = this.toScreen(o);
      if (s.x < -30 || s.y < -30 || s.x > this.w + 30 || s.y > this.h + 30) continue;
      buildingBadge(ctx, o.mode === "train" ? "bld:Train Station" : "bld:Drone Port", s.x - 14, s.y - 14 - Math.max(10, 350 * z * 0.6) - 26, 28, o.mode === "train" ? MODE_COLORS.train : MODE_COLORS.drone, () => this.draw());
    }
    // station names at the outposts
    if (z > 0.3 && this.opts.labels && this.stage(0.85, 1) > 0) {
      ctx.globalAlpha = this.stage(0.85, 1);
      for (const o of w.outposts) {
        const s = this.toScreen(o);
        if (s.x < -50 || s.y < -50 || s.x > this.w + 50 || s.y > this.h + 50) continue;
        const text = o.mode === "train" ? `${o.names.load}: ${o.platforms.length} platforms, ${o.trains} train${o.trains > 1 ? "s" : ""}` : `${o.names.load}: ${o.drones} drone${o.drones > 1 ? "s" : ""}`;
        this.label(text, s.x + 14, s.y - 16, "#fff", "rgba(20,24,30,.92)", o.mode === "train" ? MODE_COLORS.train : MODE_COLORS.drone);
      }
      ctx.globalAlpha = 1;
    } else if (this.opts.labels && this.view.scale > 0.1 && this._p >= 1) {
      for (const o of w.outposts) {
        const s = this.toScreen(o);
        pill(ctx, o.id, s.x, s.y - Math.max(10, 350 * z * 0.6) - 9, "#15191e", "#fff", null, true, "700 11px 'Barlow Semi Condensed', sans-serif");
      }
    }
  }

  /**
   * The rail network as built: double track (more pairs where traffic needs
   * them), each signal block coloured, interchanges or roundabouts where
   * lines split, stations with waiting bays, signals, and moving trains.
   */
  drawRail(w, anim) {
    const { ctx } = this;
    const net = w.network;
    if (!net.edges.length) return;
    const S = railScale(this.view.scale);
    const grow = this.stage(0.25, 0.7);
    const scr = (p) => this.toScreen(p);
    // junction geometry
    const J = (net.junctions || []).map((j) => {
      const at = scr(j.at);
      const info = j.legInfo || [];
      // each leg leaves the junction along its track's first stretch
      const others = info.filter((l) => l.edge != null).map((l) => {
        const e = net.edges[l.edge];
        const path = e.path || [e.a, e.b];
        const away = e.from === j.point ? path[Math.min(1, path.length - 1)] : path[Math.max(0, path.length - 2)];
        const p = scr(away), o = scr(j.at);
        return Math.hypot(p.x - o.x, p.y - o.y) < 1 ? scr(e.from === j.point ? e.b : e.a) : p;
      });
      const dirs = legDirections(at, others);
      let k = 0;
      const legs = info.map((l) => ({ u: l.edge != null ? dirs.legs[k++] : j.stationDir || dirs.station, pairs: l.pairs, role: l.role }));
      const R = junctionRadius(legs.length, Math.max(1, ...legs.map((l) => l.pairs)), S, j.kind);
      return { j, at, legs, R };
    });
    const Rof = (i) => J[i]?.R ?? 10;
    const visible = (a, b) => !(Math.max(a.x, b.x) < -60 || Math.min(a.x, b.x) > this.w + 60 || Math.max(a.y, b.y) < -60 || Math.min(a.y, b.y) > this.h + 60);
    // lines
    // hovering a stretch lights up its whole line: towards the hub and out to its outposts
    const lineSet = new Set();
    const hotRail = [this.hoverHit, this.focus].find((h) => h && h.type === "rail");
    if (hotRail) {
      const byTo = new Map(net.edges.map((e, k) => [e.to, k]));
      for (let k = hotRail.key; k != null && k >= 0;) { lineSet.add(k); const up = byTo.get(net.edges[k].from); k = up; }
      const stack = [net.edges[hotRail.key].to];
      while (stack.length) { const pt = stack.pop(); net.edges.forEach((e, k) => { if (e.from === pt) { lineSet.add(k); stack.push(e.to); } }); }
    }
    const lanesOf = [];
    net.edges.forEach((e, i) => {
      const A = scr(e.a), B = scr(e.b);
      const box = (e.path || [e.a, e.b]).map(scr);
      const xs = box.map((p) => p.x), ys = box.map((p) => p.y);
      if (!visible({ x: Math.min(...xs), y: Math.min(...ys) }, { x: Math.max(...xs), y: Math.max(...ys) })) { lanesOf.push(null); return; }
      const hot = this.isHot("rail", i);
      if (grow < 1) {
        // the reveal: lines grow outwards from the hub
        const q = Math.max(0, Math.min(1, grow * 1.6 - (i / net.edges.length) * 0.6));
        if (q > 0) {
          const path = (e.path || [e.a, e.b]).map(scr);
          const n = Math.max(2, Math.ceil(path.length * q));
          strokePath(ctx, path.slice(0, n), MODE_COLORS.train, Math.max(3, S.bw * 1.5));
        }
        lanesOf.push(null);
        return;
      }
      const path = (e.path || [e.a, e.b]).map(scr);
      if (hot || lineSet.has(i)) strokePath(ctx, path, hot ? "rgba(255,255,255,.34)" : "rgba(255,255,255,.18)", (S.ds / 2 + (e.tracks - 1) * S.pair) * 2 + S.bw + 14);
      const lanes = drawLine(ctx, A, B, { path, ra: Rof(e.from), rb: Rof(e.to), pairs: e.tracks, blocks: e.blocks, key: i, colourMode: this.opts.trackColours || "direction", inboundSign: -1 }, S);
      lanesOf.push(lanes);
      // which track is which: "→ HUB" on the loaded tracks, "→ outposts" on the empty ones
      if (this.opts.labels && (hot || lineSet.has(i) || S.detail >= 2)) for (const ln of lanes) {
        if (ln.p > 0 && S.detail < 2) continue;
        const pair = e.tracks > 1 ? ` (pair ${ln.p + 1})` : "";
        const dest = e.outposts.length > 4 ? `${e.outposts.slice(0, 3).join(", ")} +${e.outposts.length - 3}` : e.outposts.join(", ");
        laneLabel(ctx, ln, ln.inbound ? `→ ${w.hubName}${pair}` : `→ ${dest}${pair}`, S, laneColour(ln.inbound, ln.p));
      }
      this.addHit("rail", i, e, { line: path, w: S.ds / 2 + (e.tracks - 1) * S.pair + S.bw + 4 }, 1);
    });
    if (grow < 1) return;
    // junctions and stations
    for (const g of J) {
      if (g.at.x < -80 || g.at.y < -80 || g.at.x > this.w + 80 || g.at.y > this.h + 80) continue;
      const hot = this.isHot("junction", g.j.point);
      if (hot) { ctx.beginPath(); ctx.arc(g.at.x, g.at.y, g.R + 8, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fill(); }
      const st = g.j.station;
      const o = w.outposts.find((x) => x.id === g.j.id);
      const leg = g.legs[g.legs.length - 1];
      if (!st.hub) {
        const stHot = this.isHot("wstation", g.j.id);
        const geo = drawStation(ctx, g.at, leg, g.R, S, {
          length: trainLength(st.platforms || 1),
          platforms: st.platforms,
          cars: o?.platforms?.map((p) => ({ res: p.res, fluid: p.fluid, colour: RESOURCE_COLORS[p.res] || (p.fluid ? "#00b4d8" : "#e5533d") })),
          bays: st.bays || 0,
          trains: o?.trains || st.trains,
          trip: o?.trip,
          dwell: 30,
          t: anim && S.z > 0.06 ? this.t * 7 : null,
          icon: (res) => canvasIcon(res, () => this.draw()),
        });
        if (stHot) { ctx.beginPath(); ctx.arc(geo.centre.x, geo.centre.y, geo.radius + 6, 0, Math.PI * 2); ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 2; ctx.stroke(); }
        if (o) {
          this.addHit("wstation", g.j.id, o, { c: [geo.centre.x, geo.centre.y, geo.radius] }, 4.5);
        }
      }
      drawJunction(ctx, g.at, g.legs, g.R, S, { conn: g.j.conn, kind: g.j.kind, stations: st.stations });
      this.addHit("junction", g.j.point, g.j, { c: [g.at.x, g.at.y, g.R + 4] }, 4);
    }
    // trains
    if (anim && S.z > 0.06) net.edges.forEach((e, i) => {
      const lanes = lanesOf[i];
      if (lanes) drawTrains(ctx, lanes, { tph: e.trainsPerHour, trainLen: e.trainLength, blockLength: e.blockLength, loadedTowards: "A" }, S, this.t);
    });
  }

  drawWorldHub() {
    const { ctx } = this;
    const w = this.world;
    const g = this.stage(0.6, 0.9);
    if (g <= 0) return;
    const s = this.toScreen(w.hub);
    const r = 10 + 8 * g;
    const hot = this.isHot("hub", "hub");
    ctx.globalAlpha = g;
    ctx.fillStyle = "rgba(0,0,0,.35)";
    ctx.fillRect(s.x - r + 4, s.y - r + 5, r * 2, r * 2);
    ctx.fillStyle = "rgba(255,181,71,.97)";
    ctx.strokeStyle = hot ? "#fff" : "#5a3500";
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.rect(s.x - r, s.y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#2a1a00";
    ctx.font = "700 14px 'Barlow Semi Condensed', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("★", s.x, s.y + 5);
    ctx.textAlign = "left";
    ctx.globalAlpha = 1;
    this.addHit("hub", "hub", w, { r: [s.x - r - 2, s.y - r - 2, r * 2 + 4, r * 2 + 4] }, 5);
    const c = w.counts;
    pill(ctx, `${w.hubName}: ${c.hubStations} train stations, ${c.hubPlatforms} platforms, ${c.dronePorts / 2} drone ports`, s.x, s.y - r - 16, "#2a1a00", "#ffb547", null, true, "700 13px 'Barlow Semi Condensed', sans-serif");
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

  /** A label that is skipped when it would cover one already drawn this frame. */
  label(text, x, y, fg, bg, accent = null, center = false, font) {
    const { ctx } = this;
    ctx.font = font || "600 12px Barlow, sans-serif";
    const w = ctx.measureText(text).width + 12 + (accent ? 6 : 0);
    const left = center ? x - w / 2 : x;
    const box = { x: left - 2, y: y - 13, w: w + 4, h: 24 };
    if (this._labels.some((b) => box.x < b.x + b.w && b.x < box.x + box.w && box.y < b.y + b.h && b.y < box.y + box.h)) return false;
    this._labels.push(box);
    pill(ctx, text, x, y, fg, bg, accent, center, font);
    return true;
  }

  /* ---------- tools: measure, box select, scale bar ---------- */

  /** Measured length in metres: straight, and the rail estimate. */
  measured() {
    let L = 0;
    for (let i = 1; i < this.measure.length; i++) L += Math.hypot(this.measure[i].x - this.measure[i - 1].x, this.measure[i].y - this.measure[i - 1].y);
    return L;
  }

  drawMeasure() {
    if (!this.measure.length) return;
    const { ctx } = this;
    const pts = this.measure.map((p) => this.toScreen(p));
    const live = this.tool === "measure" && this.measureHover ? [...pts, this.toScreen(this.measureHover)] : pts;
    strokePath(ctx, live, "rgba(15,20,24,.85)", 6);
    strokePath(ctx, live, "#fff", 2.5, [8, 5]);
    for (const p of pts) { ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#15191e"; ctx.stroke(); }
    let L = 0;
    const world = this.tool === "measure" && this.measureHover ? [...this.measure, this.measureHover] : this.measure;
    for (let i = 1; i < world.length; i++) {
      const d = Math.hypot(world[i].x - world[i - 1].x, world[i].y - world[i - 1].y);
      L += d;
      const a = live[i - 1], b = live[i];
      if (Math.hypot(b.x - a.x, b.y - a.y) > 60) pill(ctx, dist(d), (a.x + b.x) / 2, (a.y + b.y) / 2 - 12, "#15191e", "rgba(255,255,255,.92)", null, true);
    }
    if (world.length > 1) {
      const end = live[live.length - 1];
      pill(ctx, `${dist(L)} straight, about ${dist(L * 1.2)} of rail, ${Math.round(L / 25)} s by train`, end.x + 12, end.y + 18, "#fff", "rgba(20,24,30,.95)", "#fff");
    }
  }

  drawBox() {
    if (!this.box) return;
    const { ctx } = this;
    const { a, b, remove } = this.box;
    ctx.fillStyle = remove ? "rgba(255,107,94,.15)" : "rgba(91,184,200,.15)";
    ctx.strokeStyle = remove ? "#ff6b5e" : "#5bb8c8";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    ctx.setLineDash([]);
    pill(ctx, remove ? "Skip these nodes" : "Mine these nodes", Math.min(a.x, b.x), Math.min(a.y, b.y) - 12, "#fff", "rgba(20,24,30,.92)", remove ? "#ff6b5e" : "#5bb8c8");
  }

  /** A scale bar: the longest round distance that fits in about 120 px. */
  drawScale() {
    const { ctx } = this;
    const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const m = steps.filter((d) => d * this.view.scale <= 130).pop() || 10;
    const px = m * this.view.scale;
    const x = this.w - px - 16, y = this.h - 40;
    ctx.fillStyle = "rgba(21,25,30,.85)";
    roundRect(ctx, x - 8, y - 16, px + 16, 26, 4); ctx.fill();
    ctx.strokeStyle = "#e8ecf0"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 2); ctx.lineTo(x + px, y + 2); ctx.lineTo(x + px, y - 4); ctx.stroke();
    ctx.fillStyle = "#e8ecf0"; ctx.font = "600 11px Barlow, sans-serif"; ctx.textAlign = "center";
    ctx.fillText(m >= 1000 ? `${m / 1000} km` : `${m} m`, x + px / 2, y - 4);
    ctx.textAlign = "left";
  }
}

/* ---------- drawing helpers ---------- */

function sameHit(a, b) {
  return (!a && !b) || (a && b && a.type === b.type && a.key === b.key);
}

/** Distance from a point to a hit shape; <= 0 means inside. */
function shapeDist(shape, p) {
  if (shape.c) return Math.hypot(p.x - shape.c[0], p.y - shape.c[1]) - shape.c[2];
  if (shape.r) {
    const [x, y, w, h] = shape.r;
    return p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h ? -1 : 1;
  }
  if (shape.line) {
    let best = Infinity;
    for (let i = 1; i < shape.line.length; i++) best = Math.min(best, segDist(p, shape.line[i - 1], shape.line[i]));
    return best - shape.w;
  }
  return Infinity;
}
function segDist(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Points along a gentle curve from a to b (drone flight paths). */
function curvePoints(a, b, bend, steps) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
  const cx = mx - dy * bend, cy = my + dx * bend;
  const out = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    out.push({ x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * cx + t * t * b.x, y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * cy + t * t * b.y });
  }
  return out;
}

function strokePath(ctx, pts, color, width, dash = [], offset = 0) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.lineDashOffset = offset;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}

function flowSpeed(mode) {
  return { belt: 30, pipe: 30, train: 60, truck: 40, drone: 70 }[mode] || 30;
}

/** A building picture in a small dark tile with a coloured edge. */
function buildingBadge(ctx, id, x, y, size, col, redraw) {
  const img = canvasIcon(id, redraw);
  ctx.fillStyle = "rgba(20,24,30,.92)";
  roundRect(ctx, x - 2, y - 2, size + 4, size + 4, 5); ctx.fill();
  ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke();
  if (img && img.complete && img.naturalWidth) ctx.drawImage(img, x, y, size, size);
}

/** One to three small dots under a node: impure, normal, pure. */
function purityPips(ctx, x, y, purity) {
  const n = purity === "pure" ? 3 : purity === "normal" ? 2 : 1;
  const col = purity === "pure" ? "#4cd08a" : purity === "normal" ? "#f2c230" : "#e5533d";
  for (let i = 0; i < n; i++) {
    ctx.beginPath(); ctx.arc(x + (i - (n - 1) / 2) * 6, y, 2.4, 0, Math.PI * 2);
    ctx.fillStyle = col; ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = "rgba(15,20,24,.9)"; ctx.stroke();
  }
}

function dist(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}

/** A text label on a rounded background. */
function pill(ctx, text, x, y, fg, bg, accent = null, center = false, font = "600 12px Barlow, sans-serif") {
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const w = tw + 12 + (accent ? 6 : 0);
  const cw = ctx.canvas.clientWidth || 1e9;
  const left = Math.max(4, Math.min(cw - w - 4, center ? x - w / 2 : x));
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
