// =====================================================================
//  Grundkarte: OpenFreeMap (Vektorkarte, ohne API-Schlüssel)
//  – Darstellung mit MapLibre GL, eingebettet in Leaflet
//  – Alle Kartenanfragen laufen über ein eigenes Protokoll „wsp://“:
//    so kann die App jede Datei selbst aus dem Offline-Speicher liefern.
// =====================================================================
export const OFM = 'https://tiles.openfreemap.org';
export const ATTRIBUTION = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank">OSM</a>';
export const ATTRIBUTION_TEXT = '© OpenFreeMap © OpenMapTiles © OpenStreetMap';
export const OFFLINE_CACHE = 'wegspur-offline-tiles';   // heruntergeladene Bereiche (nie automatisch gelöscht)
const VIEW_CACHE = 'wegspur-vt';                        // zuletzt angesehene Kartenteile
const VIEW_CACHE_MAX = 3000;
const PROTO = 'wsp';
const STYLES = ['dark', 'fiord', 'liberty'];             // erste verfügbare wird genommen

const toProto = u => (typeof u === 'string' && u.startsWith('https://') ? `${PROTO}://${u.slice(8)}` : u);
const fromProto = u => (u.startsWith(`${PROTO}://`) ? `https://${u.slice(PROTO.length + 3)}` : u);
const norm = u => { try { return new URL(u).href; } catch { return u; } };

// Kartenteile tragen eine wöchentlich wechselnde Versionsnummer im Pfad –
// gespeichert wird ohne Version, damit Offline-Daten auch nach einem Update passen.
export function cacheKey(url) {
  const m = /\/planet\/[^/]+\/(\d+)\/(\d+)\/(\d+)\.pbf/.exec(url);
  return m ? `${OFM}/planet/_/${m[1]}/${m[2]}/${m[3]}.pbf` : norm(url);
}

let puts = 0;
async function trimViewCache(c) {
  if (++puts % 60) return;
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - VIEW_CACHE_MAX))) await c.delete(k);
}

// Datei holen: Offline-Speicher → Internet (und merken) → zuletzt gesehene Fassung
export async function cachedFetch(url, { signal } = {}) {
  const key = cacheKey(url);
  const off = await (await caches.open(OFFLINE_CACHE)).match(key, { ignoreVary: true });
  if (off) return off;
  const view = await caches.open(VIEW_CACHE);
  const seen = await view.match(key, { ignoreVary: true });
  const isTile = key.endsWith('.pbf') && key.includes('/planet/');
  if (seen && isTile) return seen; // Kartenteile ändern sich selten – Netz sparen
  try {
    const r = await fetch(url, { mode: 'cors', signal });
    if (r.ok) { view.put(key, r.clone()).then(() => trimViewCache(view)).catch(() => {}); return r; }
    if (seen) return seen;
    throw new Error(`HTTP ${r.status}`);
  } catch (e) {
    if (seen) return seen;
    throw e;
  }
}

// TileJSON & Stil: alle Adressen auf das eigene Protokoll umbiegen
function rewriteJson(j) {
  if (!j || typeof j !== 'object') return j;
  if (Array.isArray(j.tiles)) j.tiles = j.tiles.map(toProto);
  if (j.sources) for (const s of Object.values(j.sources)) {
    if (s.url) s.url = toProto(s.url);
    if (Array.isArray(s.tiles)) s.tiles = s.tiles.map(toProto);
  }
  if (j.glyphs) j.glyphs = toProto(j.glyphs);
  if (typeof j.sprite === 'string') j.sprite = toProto(j.sprite);
  else if (Array.isArray(j.sprite)) j.sprite = j.sprite.map(s => ({ ...s, url: toProto(s.url) }));
  return j;
}

async function protocolHandler(params, abort) {
  const url = fromProto(params.url);
  const r = await cachedFetch(url, { signal: abort?.signal });
  if (params.type === 'json') return { data: rewriteJson(await r.json()) };
  if (params.type === 'string') return { data: await r.text() };
  return { data: await r.arrayBuffer() };
}

function loadScript(src) {
  return new Promise((res, rej) => {
    if ([...document.scripts].some(s => s.src.endsWith(src))) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error(`${src} fehlt`));
    document.head.append(s);
  });
}

let mlReady = null;
export function ensureMapLibre() {
  if (!mlReady) mlReady = (async () => {
    const ml = await import('../vendor/maplibre/maplibre-gl.mjs');
    window.maplibregl = ml;
    ml.addProtocol(PROTO, protocolHandler);
    if (!document.querySelector('link[data-maplibre]')) {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/maplibre/maplibre-gl.css'; l.dataset.maplibre = '1';
      document.head.append(l);
    }
    await loadScript('vendor/leaflet-maplibre-gl.js');
    return ml;
  })().catch(e => { mlReady = null; throw e; });
  return mlReady;
}

// Kartenstil laden (mit Offline-Rückfall) und umschreiben
let styleCache = null;
export async function getStyle() {
  if (styleCache) return structuredClone(styleCache);
  let lastErr = null;
  for (const name of STYLES) {
    try {
      const r = await cachedFetch(`${OFM}/styles/${name}`);
      const st = await r.json();
      if (!st.layers) throw new Error('kein Stil');
      st._wegspurName = name;
      styleCache = rewriteJson(st);
      return structuredClone(styleCache);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Kartenstil nicht verfügbar');
}
export const styleUrlFor = name => `${OFM}/styles/${name}`;

// Leaflet-Ebene mit der Vektorkarte
export async function vectorLayer() {
  await ensureMapLibre();
  const style = await getStyle();
  return L.maplibreGL({ style, attribution: ATTRIBUTION, interactive: false, fadeDuration: 0 });
}

// Für Offline-Download: welche Zusatzdateien braucht der Stil? (Stil, TileJSON, Sprites, Schriften)
export async function styleAssets() {
  const raw = await (await cachedFetch(`${OFM}/styles/${(styleCache && styleCache._wegspurName) || STYLES[0]}`)).json().catch(async () => {
    for (const n of STYLES) { try { return await (await cachedFetch(`${OFM}/styles/${n}`)).json(); } catch {} }
    throw new Error('Kartenstil nicht verfügbar');
  });
  const urls = new Set();
  const name = raw._wegspurName || (styleCache && styleCache._wegspurName) || STYLES[0];
  urls.add(`${OFM}/styles/${name}`);
  let tileTemplate = null;
  for (const s of Object.values(raw.sources || {})) {
    if (s.type !== 'vector') continue;
    if (s.url) {
      urls.add(s.url);
      const tj = await (await cachedFetch(s.url)).json();
      if (tj.tiles?.[0]) tileTemplate = tj.tiles[0];
    } else if (s.tiles?.[0]) tileTemplate = s.tiles[0];
  }
  const sprites = typeof raw.sprite === 'string' ? [raw.sprite] : (raw.sprite || []).map(s => s.url);
  sprites.forEach(sp => ['.json', '.png', '@2x.json', '@2x.png'].forEach(ext => urls.add(sp + ext)));
  const stacks = new Set();
  for (const l of raw.layers || []) {
    const tf = l.layout?.['text-font'];
    const arr = Array.isArray(tf) ? (tf[0] === 'literal' ? tf[1] : tf) : null;
    if (Array.isArray(arr) && arr.every(x => typeof x === 'string')) stacks.add(arr.join(','));
  }
  if (raw.glyphs) for (const st of stacks) for (const range of ['0-255', '256-511', '8192-8447']) {
    urls.add(raw.glyphs.replace('{fontstack}', st).replace('{range}', range));
  }
  return { assets: [...urls].map(norm), tileTemplate };
}

// Standbild der Karte für Reisebuch, Webseite und Video (Pixel passen zur 256er-Mercator-Rechnung)
export async function snapshot(w, h, center, zoom256, timeoutMs = 20000) {
  const ml = await ensureMapLibre();
  const style = await getStyle();
  const div = document.createElement('div');
  div.style.cssText = `position:fixed;left:-${w + 200}px;top:0;width:${w}px;height:${h}px;pointer-events:none;`;
  document.body.append(div);
  let map;
  try {
    map = new ml.Map({
      container: div, style, center: [center.lng, center.lat], zoom: zoom256 - 1,
      interactive: false, attributionControl: false, fadeDuration: 0, pixelRatio: 1,
      canvasContextAttributes: { preserveDrawingBuffer: true }, preserveDrawingBuffer: true,
    });
    const ok = await new Promise(res => {
      const t = setTimeout(() => res(false), timeoutMs);
      map.once('idle', () => { clearTimeout(t); res(true); });
      map.once('error', () => {});
    });
    if (!ok) return null;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(map.getCanvas(), 0, 0, w, h);
    return c;
  } catch { return null; } finally { try { map?.remove(); } catch {} div.remove(); }
}
