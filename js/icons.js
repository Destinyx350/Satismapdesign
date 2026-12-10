// Item and building pictures. The images are game art hosted by the
// community Satisfactory Wiki and loaded from there at runtime; nothing is
// stored in this repository. If one fails to load, a drawn badge replaces it.

let images = {};
let names = {};
let map = null;

export function setImages(json, data) {
  images = json.images || {};
  map = json.map || null;
  names = {};
  for (const group of ["items", "machines", "extractors", "generators"]) {
    for (const [id, v] of Object.entries(data[group] || {})) names[id] = v.name;
  }
}

export function mapImage() {
  return map;
}

/** Picture id for a building by display name (logistics list or game data). */
export function buildingId(name) {
  if (images["bld:" + name]) return "bld:" + name;
  const hit = Object.entries(names).find(([, n]) => n === name);
  return hit ? hit[0] : "bld:" + name;
}

export function iconUrl(id, big = false) {
  const im = images[id];
  if (!im) return null;
  return big ? im.full : im.thumb;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** Colour for the fallback badge, stable per id. */
function hue(id) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

function initials(name) {
  return name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

function nameOf(id) {
  return names[id] || (id.startsWith("bld:") ? id.slice(4) : id);
}

export function badge(id, size) {
  const name = nameOf(id);
  return `<span class="ic ic-badge" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;--h:${hue(id)}" title="${esc(name)}" aria-hidden="true">${esc(initials(name))}</span>`;
}

/** An <img> for an item or building; decorative unless `label` is set. */
export function icon(id, size = 24, { big = false, label = false, eager = false } = {}) {
  const url = iconUrl(id, big || size > 64);
  if (!url) return badge(id, size);
  const name = nameOf(id);
  return `<img class="ic" src="${esc(url)}" width="${size}" height="${size}" loading="${eager ? "eager" : "lazy"}" decoding="async" referrerpolicy="no-referrer" data-icon="${esc(id)}" alt="${label ? esc(name) : ""}"${label ? "" : ' aria-hidden="true"'}>`;
}

/** Replace any picture that fails to load with its badge. */
export function installFallback(root = document) {
  root.addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.icon) return;
    const tmp = document.createElement("span");
    tmp.innerHTML = badge(img.dataset.icon, img.width || 24);
    img.replaceWith(tmp.firstChild);
  }, true);
}

/** Preloaded Image objects for drawing on canvas. */
const cache = new Map();
export function canvasIcon(id, onload) {
  if (cache.has(id)) return cache.get(id);
  const url = iconUrl(id);
  if (!url) return null;
  const img = new Image();
  img.referrerPolicy = "no-referrer";
  img.onload = () => onload?.();
  img.src = url;
  cache.set(id, img);
  return img;
}
