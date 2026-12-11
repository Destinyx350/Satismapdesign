// Drawings for the Blueprints tab: the 1:1 placement plan of a floor and a
// top-down preview of one module blueprint.

function setup(canvas, h) {
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 380;
  canvas.style.height = `${h ?? w}px`;
  canvas.width = w * dpr;
  canvas.height = (h ?? w) * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h: h ?? w };
}

/** One floor of the placement plan, in metres, with 8 m foundations. */
export function drawPlacement(canvas, data, placement, floorIndex = 0, highlight = null) {
  const { ctx, w } = setup(canvas);
  const side = placement.side;
  const k = (w - 20) / side;
  const o = 10;
  ctx.fillStyle = "#14181d";
  ctx.fillRect(0, 0, w, w);
  ctx.fillStyle = "#262b32";
  ctx.fillRect(o, o, side * k, side * k);
  ctx.strokeStyle = "rgba(255,255,255,.07)";
  ctx.lineWidth = 1;
  for (let i = 0; i <= side; i += 8) {
    ctx.beginPath(); ctx.moveTo(o + i * k, o); ctx.lineTo(o + i * k, o + side * k); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(o, o + i * k); ctx.lineTo(o + side * k, o + i * k); ctx.stroke();
  }
  const floor = placement.floors[floorIndex];
  if (!floor) return;
  ctx.font = `600 ${Math.max(9, Math.min(12, 3.2 * k))}px Barlow, sans-serif`;
  let bpNo = 0;
  for (const row of floor.rows) {
    for (const m of row.mods) {
      const x = o + (row.x + m.x) * k, y = o + row.y * k, mw = m.w * k, md = m.d * k;
      const hot = highlight && highlight === row.step.recipe;
      ctx.fillStyle = m.bp ? (hot ? "rgba(255,181,71,.95)" : "rgba(255,181,71,.75)") : "rgba(154,166,178,.35)";
      ctx.fillRect(x, y, mw, md);
      ctx.strokeStyle = m.bp ? "#7a4d00" : "#6f7b88";
      ctx.lineWidth = hot ? 2.5 : 1;
      ctx.strokeRect(x, y, mw, md);
      if (!m.bp) {
        ctx.save(); ctx.beginPath(); ctx.rect(x, y, mw, md); ctx.clip();
        ctx.strokeStyle = "rgba(255,255,255,.12)";
        for (let d = -md; d < mw; d += 8) { ctx.beginPath(); ctx.moveTo(x + d, y + md); ctx.lineTo(x + d + md, y); ctx.stroke(); }
        ctx.restore();
      }
      // input enters on the west edge, output leaves on the east edge
      ctx.fillStyle = "#3d7cff";
      ctx.fillRect(x - 2, y + md * 0.25, 4, 4);
      ctx.fillStyle = "#1fbf86";
      ctx.fillRect(x + mw - 2, y + md * 0.7, 4, 4);
      if (m.bp) {
        bpNo++;
        ctx.fillStyle = "#2a1a00";
        if (mw > 22) ctx.fillText(`${m.machines}×`, x + 3, y + 12);
      }
    }
    const label = `${row.step.name}${row.ok ? "" : " (by hand)"}`;
    const lw = ctx.measureText(label).width;
    const ly = o + (row.y + row.d) * k + 2;
    ctx.fillStyle = "rgba(20,24,30,.92)";
    ctx.fillRect(o + row.x * k, ly - 1, lw + 6, 14);
    ctx.fillStyle = "#e8ecf0";
    ctx.fillText(label, o + row.x * k + 3, ly + 10);
  }
}

/** Top-down preview of one module: machines, splitters, mergers, belts, poles. */
export function drawModule(canvas, data, mod) {
  const { ctx, w, h } = setup(canvas, 150);
  const ents = mod.objects.filter((o) => o.type === "SaveEntity");
  const pts = [];
  for (const e of ents) {
    const t = e.transform.translation;
    pts.push([t.x, t.y]);
    if (e.properties.mSplineData) {
      const v = e.properties.mSplineData.values;
      const l = v[v.length - 1].properties.Location.value;
      pts.push([t.x + l.x, t.y + l.y]);
    }
  }
  const rec = data.recipes[mod.recipeId];
  const [fw, fl] = data.machines[rec.machine].footprint;
  const minX = Math.min(...pts.map((p) => p[0])) - fw * 50, maxX = Math.max(...pts.map((p) => p[0])) + fw * 50;
  const minY = Math.min(...pts.map((p) => p[1])) - 200, maxY = Math.max(...pts.map((p) => p[1])) + 200;
  const k = Math.min((w - 16) / (maxX - minX), (h - 16) / (maxY - minY));
  const ox = (w - (maxX - minX) * k) / 2, oy = (h - (maxY - minY) * k) / 2;
  const X = (x) => ox + (x - minX) * k, Y = (y) => oy + (y - minY) * k;
  ctx.fillStyle = "#14181d";
  ctx.fillRect(0, 0, w, h);
  for (const e of ents) {
    const cls = e.typePath.split(".").pop();
    const t = e.transform.translation;
    if (cls.startsWith("Build_ConveyorBelt")) {
      const v = e.properties.mSplineData.values;
      const l = v[v.length - 1].properties.Location.value;
      ctx.strokeStyle = t.z > 150 ? "#7aa7ff" : "#3d7cff";
      ctx.lineWidth = Math.max(1.5, 60 * k);
      ctx.beginPath(); ctx.moveTo(X(t.x), Y(t.y)); ctx.lineTo(X(t.x + l.x), Y(t.y + l.y)); ctx.stroke();
    } else if (cls === "Build_PowerLine_C") {
      const L = e.properties.mWireInstances.values[0].properties.Locations.map((p) => p.value);
      ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X(L[0].x), Y(L[0].y)); ctx.lineTo(X(L[1].x), Y(L[1].y)); ctx.stroke();
    }
  }
  for (const e of ents) {
    const cls = e.typePath.split(".").pop();
    const t = e.transform.translation;
    if (e.properties.mCurrentRecipe) {
      ctx.fillStyle = "#ffb547";
      ctx.fillRect(X(t.x - fw * 50), Y(t.y - fl * 50), fw * 100 * k, fl * 100 * k);
      ctx.strokeStyle = "#5a3500"; ctx.lineWidth = 1;
      ctx.strokeRect(X(t.x - fw * 50), Y(t.y - fl * 50), fw * 100 * k, fl * 100 * k);
    } else if (cls.includes("Splitter") || cls.includes("Merger")) {
      ctx.fillStyle = cls.includes("Splitter") ? "#00b4d8" : "#1fbf86";
      const s = Math.max(4, 200 * k);
      ctx.fillRect(X(t.x) - s / 2, Y(t.y) - s / 2, s, s);
    } else if (cls.startsWith("Build_PowerPole")) {
      ctx.fillStyle = "#fff";
      ctx.beginPath(); ctx.arc(X(t.x), Y(t.y), Math.max(2.5, 60 * k), 0, Math.PI * 2); ctx.fill();
    }
  }
}

/** Top-down preview of a station blueprint: units along the track, containers and belts. */
export function drawStation(canvas, st) {
  const { ctx, w, h } = setup(canvas, 110);
  const ents = st.objects.filter((o) => o.type === "SaveEntity");
  const xs = ents.map((e) => e.transform.translation.x), ys = ents.map((e) => e.transform.translation.y);
  const minX = Math.min(...xs) - 900, maxX = Math.max(...xs) + 900, minY = Math.min(...ys) - 600, maxY = Math.max(...ys) + 600;
  const k = Math.min((w - 16) / (maxX - minX), (h - 16) / (maxY - minY));
  const ox = (w - (maxX - minX) * k) / 2, oy = (h - (maxY - minY) * k) / 2;
  const X = (x) => ox + (x - minX) * k, Y = (y) => oy + (y - minY) * k;
  ctx.fillStyle = "#14181d";
  ctx.fillRect(0, 0, w, h);
  for (const e of ents) {
    const cls = e.typePath.split(".").pop();
    const t = e.transform.translation;
    if (cls === "Build_RailroadTrackIntegrated_C") {
      const l = e.properties.mSplineData.values[1].properties.Location.value;
      ctx.strokeStyle = "#9aa6b2"; ctx.lineWidth = Math.max(2, 150 * k);
      ctx.beginPath(); ctx.moveTo(X(t.x), Y(t.y)); ctx.lineTo(X(t.x + l.x), Y(t.y + l.y)); ctx.stroke();
    } else if (cls.startsWith("Build_ConveyorBelt")) {
      const v = e.properties.mSplineData.values; const l = v[v.length - 1].properties.Location.value;
      ctx.strokeStyle = "#3d7cff"; ctx.lineWidth = Math.max(1.5, 60 * k);
      ctx.beginPath(); ctx.moveTo(X(t.x), Y(t.y)); ctx.lineTo(X(t.x + l.x), Y(t.y + l.y)); ctx.stroke();
    }
  }
  for (const e of ents) {
    const cls = e.typePath.split(".").pop();
    const t = e.transform.translation;
    const box = (wd, ht, fill) => { ctx.fillStyle = fill; ctx.fillRect(X(t.x - wd / 2), Y(t.y - ht / 2), wd * k, ht * k); };
    if (cls === "Build_TrainStation_C") box(1500, 1000, "#9aa6b2");
    else if (cls === "Build_TrainDockingStation_C") box(1500, 1000, "#e5533d");
    else if (cls === "Build_TrainDockingStationLiquid_C") box(1500, 1000, "#00b4d8");
    else if (cls === "Build_StorageContainerMk2_C") box(500, 700, "#ffb547");
  }
}
