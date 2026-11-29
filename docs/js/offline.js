// =====================================================================
//  Offline-Karten: Bereich herunterladen (Kartenkacheln) + Hotspots
//  (Sehenswürdigkeiten aus OpenStreetMap über die Overpass-API)
// =====================================================================
import { OFFLINE_CACHE, cacheKey, styleAssets } from './basemap.js';
export { OFFLINE_CACHE };
const DB = 'wegspur-offline';
// Regeln von OpenFreeMap für Offline-Downloads: max. 3000 Kartenteile und 50 MB je Download, max. 4 gleichzeitig
export const MAX_TILES = 3000;
export const MAX_BYTES = 50 * 1024 * 1024;
const PARALLEL = 4;
export const DETAIL = {                  // Detailstufen → höchste Zoomstufe der Vektorkarte (max. 14, darüber wird hochskaliert)
  overview: { z: 12, label: 'Übersicht', hint: 'Orte & Hauptstraßen' },
  streets: { z: 13, label: 'Straßen', hint: 'gut zum Navigieren' },
  detail: { z: 14, label: 'Detail', hint: 'jede Gasse & Hausnummer' },
};
const MIN_Z = 4;

const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => {
  const r = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z);
};

export function tileCount(b, zmax) {
  let n = 0;
  for (let z = MIN_Z; z <= zmax; z++) n += (lon2x(b.e, z) - lon2x(b.w, z) + 1) * (lat2y(b.s, z) - lat2y(b.n, z) + 1);
  return n;
}
function* tileXYZ(b, zmax) {
  for (let z = MIN_Z; z <= zmax; z++)
    for (let x = lon2x(b.w, z); x <= lon2x(b.e, z); x++)
      for (let y = lat2y(b.n, z); y <= lat2y(b.s, z); y++) yield [z, x, y];
}
const keyOf = (z, x, y) => cacheKey(`https://tiles.openfreemap.org/planet/v/${z}/${x}/${y}.pbf`);
export const estimateBytes = n => n * 28000;

// ---------- kleine IndexedDB ----------
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('areas', { keyPath: 'id' });
      r.result.createObjectStore('pois', { keyPath: 'key' }).createIndex('area', 'area');
    };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function store(name, mode = 'readonly') { return (await db()).transaction(name, mode).objectStore(name); }

export async function listAreas() {
  return (await req((await store('areas')).getAll())).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
export async function allPois() {
  const list = await req((await store('pois')).getAll());
  const seen = new Map();
  list.forEach(p => { if (!seen.has(p.osm)) seen.set(p.osm, p); });
  return [...seen.values()];
}

// ---------- Bereich herunterladen ----------
export async function downloadArea({ name, bounds, detail, withPois }, { onProgress = () => {}, signal } = {}) {
  const zmax = DETAIL[detail].z;
  const total = tileCount(bounds, zmax);
  if (total > MAX_TILES) throw new Error(`Der Bereich ist zu groß (${total.toLocaleString('de-DE')} Kartenteile, max. ${MAX_TILES.toLocaleString('de-DE')} je Download). Zoome hinein, wähle eine geringere Detailstufe oder teile das Gebiet in mehrere Bereiche.`);
  try { await navigator.storage?.persist?.(); } catch {}
  const cache = await caches.open(OFFLINE_CACHE);

  // 1) Stil, Kartenbeschreibung, Symbole und Schriften (damit die Karte offline überhaupt zeichnen kann)
  onProgress({ phase: 'assets', done: 0, total, failed: 0, bytes: 0 });
  const { assets, tileTemplate } = await styleAssets();
  if (!tileTemplate) throw new Error('Kartenbeschreibung nicht erreichbar – besteht eine Internetverbindung?');
  let bytes = 0;
  for (const u of assets) {
    if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
    try {
      const r = await fetch(u, { mode: 'cors', signal });
      if (r.ok) { bytes += (await r.clone().blob()).size; await cache.put(cacheKey(u), r); }
    } catch (e) { if (e.name === 'AbortError') throw e; }
  }

  // 2) Kartenteile – höchstens 4 gleichzeitig
  const queue = [...tileXYZ(bounds, zmax)];
  let done = 0, failed = 0, stoppedForSize = false;
  const worker = async () => {
    while (queue.length) {
      if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
      if (bytes > MAX_BYTES) { stoppedForSize = true; queue.length = 0; break; }
      const [z, x, y] = queue.shift();
      const key = keyOf(z, x, y);
      try {
        const hit = await cache.match(key);
        if (hit) bytes += Number(hit.headers.get('content-length')) || 20000;
        else {
          const url = tileTemplate.replace('{z}', z).replace('{x}', x).replace('{y}', y);
          let r = null;
          for (let attempt = 0; attempt < 2 && !r; attempt++) {
            try { const res = await fetch(url, { mode: 'cors', signal }); if (res.ok || res.status === 204) r = res; } catch (e) { if (e.name === 'AbortError') throw e; }
          }
          if (r) { bytes += (await r.clone().blob()).size; await cache.put(key, r); }
          else failed++;
        }
      } catch (e) { if (e.name === 'AbortError') throw e; failed++; }
      done++;
      if (done % 6 === 0 || done === total) onProgress({ phase: 'tiles', done, total, failed, bytes });
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  if (failed > total * 0.5) throw new Error('Die meisten Kartenteile konnten nicht geladen werden – besteht eine Internetverbindung?');

  const area = {
    id: (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()),
    name: name || 'Bereich', bounds, detail, zmax, tiles: done, failed, bytes, stoppedForSize,
    created_at: new Date().toISOString(), pois: 0, kind: 'vector',
  };
  // Karte sofort speichern – sie ist ab jetzt offline nutzbar, auch wenn die Hotspots noch dauern
  await req((await store('areas', 'readwrite')).put({ ...area, poiError: withPois ? 'noch nicht geladen' : undefined }));
  if (withPois) {
    onProgress({ phase: 'pois', done, total, failed, bytes });
    try {
      const pois = await fetchPois(bounds, signal);
      const st = await store('pois', 'readwrite');
      pois.forEach(p => st.put({ ...p, key: `${area.id}:${p.osm}`, area: area.id }));
      area.pois = pois.length; area.poiVersion = POI_VERSION;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      area.poiError = e.message;
    }
  }
  await req((await store('areas', 'readwrite')).put(area));
  return area;
}

// Hotspots für einen schon gespeicherten Bereich nachladen (falls es beim Download nicht geklappt hat)
export async function refreshPois(id, signal) {
  const area = (await listAreas()).find(a => a.id === id);
  if (!area) throw new Error('Bereich nicht gefunden');
  const pois = await fetchPois(area.bounds, signal);
  const st = await store('pois', 'readwrite');
  (await req(st.index('area').getAllKeys(area.id))).forEach(k => st.delete(k));
  pois.forEach(p => st.put({ ...p, key: `${area.id}:${p.osm}`, area: area.id }));
  area.pois = pois.length; area.poiVersion = POI_VERSION; delete area.poiError;
  await req((await store('areas', 'readwrite')).put(area));
  return area;
}

export async function deleteArea(id) {
  const areas = await listAreas();
  const target = areas.find(a => a.id === id);
  if (!target) return;
  // Kartenteile behalten, die ein anderer Bereich noch braucht (Stil & Schriften bleiben immer)
  const keep = new Set();
  areas.filter(a => a.id !== id).forEach(a => { for (const [z, x, y] of tileXYZ(a.bounds, a.zmax)) keep.add(keyOf(z, x, y)); });
  const cache = await caches.open(OFFLINE_CACHE);
  if (target.kind === 'vector') for (const [z, x, y] of tileXYZ(target.bounds, target.zmax)) { const k = keyOf(z, x, y); if (!keep.has(k)) await cache.delete(k); }
  const st = await store('pois', 'readwrite');
  const keys = await req(st.index('area').getAllKeys(id));
  const st2 = await store('pois', 'readwrite');
  keys.forEach(k => st2.delete(k));
  await req((await store('areas', 'readwrite')).delete(id));
}

// ---------- Hotspots (OpenStreetMap / Overpass) ----------
export const POI_TYPES = {
  museum: ['🏛️', 'Museum'], attraction: ['⭐', 'Sehenswürdigkeit'], viewpoint: ['👁️', 'Aussichtspunkt'],
  castle: ['🏰', 'Burg & Schloss'], ruins: ['🏚️', 'Ruine'], monument: ['🗿', 'Denkmal'], memorial: ['🕯️', 'Gedenkstätte'],
  archaeological_site: ['🏺', 'Ausgrabung'], church: ['⛪', 'Kirche'], tower: ['🗼', 'Turm'], windmill: ['🌬️', 'Windmühle'],
  lighthouse: ['🗼', 'Leuchtturm'], gallery: ['🖼️', 'Galerie'], artwork: ['🎨', 'Kunstwerk'], zoo: ['🦁', 'Zoo'],
  aquarium: ['🐠', 'Aquarium'], theme_park: ['🎡', 'Freizeitpark'], peak: ['⛰️', 'Gipfel'], waterfall: ['💧', 'Wasserfall'],
  beach: ['🏖️', 'Strand'], cave_entrance: ['🕳️', 'Höhle'], nature_reserve: ['🌿', 'Naturschutzgebiet'], park: ['🌳', 'Park'],
  city_gate: ['🚪', 'Stadttor'], fort: ['🏯', 'Festung'], manor: ['🏡', 'Herrenhaus'],
};
export const poiInfo = type => POI_TYPES[type] || ['📍', 'Ort'];
// Gruppen für die Filterleiste auf der Karte (off = standardmäßig ausgeblendet)
export const POI_GROUPS = [
  { id: 'museen', icon: '🏛️', label: 'Museen', types: ['museum', 'gallery'] },
  { id: 'geschichte', icon: '🏰', label: 'Burgen & Geschichte', types: ['castle', 'ruins', 'fort', 'manor', 'city_gate', 'archaeological_site', 'monument'] },
  { id: 'bauwerke', icon: '⛪', label: 'Kirchen & Türme', types: ['church', 'tower', 'windmill', 'lighthouse'] },
  { id: 'natur', icon: '🌿', label: 'Natur & Aussicht', types: ['viewpoint', 'peak', 'waterfall', 'beach', 'cave_entrance', 'nature_reserve', 'park'] },
  { id: 'freizeit', icon: '🎡', label: 'Freizeit', types: ['zoo', 'aquarium', 'theme_park', 'attraction'] },
  { id: 'kunst', icon: '🎨', label: 'Kunst im Freien', types: ['artwork'], off: true },
  { id: 'gedenken', icon: '🕯️', label: 'Gedenkorte', types: ['memorial'], off: true },
];
export const groupOf = type => POI_GROUPS.find(g => g.types.includes(type))?.id || 'freizeit';
// Version der Hotspot-Abfrage: ältere Bereiche werden bei Gelegenheit neu geladen
export const POI_VERSION = 2;
const isStolperstein = t => /stolperstein/i.test(`${t.memorial || ''} ${t['memorial:type'] || ''} ${t.name || ''}`);

function classify(t) {
  if (t.tourism && POI_TYPES[t.tourism]) return t.tourism;
  if (t.historic === 'church' || (t.historic && t.amenity === 'place_of_worship')) return 'church';
  if (t.historic && POI_TYPES[t.historic]) return t.historic;
  if (t.man_made === 'lighthouse') return 'lighthouse';
  if (t.man_made === 'windmill' || t.historic === 'windmill') return 'windmill';
  if (t.natural && POI_TYPES[t.natural]) return t.natural;
  if (t.leisure && POI_TYPES[t.leisure]) return t.leisure;
  if (t.boundary === 'protected_area' || t.leisure === 'nature_reserve') return 'nature_reserve';
  return 'attraction';
}

const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];

export async function fetchPois(b, signal) {
  const bb = `${b.s.toFixed(5)},${b.w.toFixed(5)},${b.n.toFixed(5)},${b.e.toFixed(5)}`;
  const q = `[out:json][timeout:40];(
    nwr["tourism"~"^(attraction|museum|viewpoint|gallery|zoo|theme_park|aquarium|artwork)$"]["name"](${bb});
    nwr["historic"~"^(castle|monument|memorial|ruins|archaeological_site|city_gate|fort|manor|church|tower|windmill)$"]["name"]["memorial"!="stolperstein"]["memorial:type"!="stolperstein"](${bb});
    nwr["man_made"~"^(lighthouse|windmill)$"]["name"](${bb});
    nwr["natural"~"^(peak|waterfall|beach|cave_entrance)$"]["name"](${bb});
    nwr["leisure"~"^(park|nature_reserve)$"]["name"]["wikidata"](${bb});
  );out center tags 1500;`;
  let data = null, lastErr = null;
  for (const url of OVERPASS) {
    // Zeitlimit je Server: Overpass ist manchmal überlastet und antwortet gar nicht
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 35000);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal: ctrl.signal });
      if (!r.ok) throw new Error(r.status === 429 ? 'Server ausgelastet' : `Fehler ${r.status}`);
      data = await r.json(); break;
    } catch (e) {
      if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
      lastErr = e.name === 'AbortError' ? new Error('Server antwortet nicht') : e;
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
  if (!data) throw new Error(lastErr?.message || 'Server nicht erreichbar');
  const out = [];
  for (const el of data.elements || []) {
    const t = el.tags || {};
    const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
    if (lat == null || !t.name || isStolperstein(t)) continue;  // Stolpersteine: tausende, überdecken alles andere
    const type = classify(t);
    // Wichtigkeit: Wikipedia/Wikidata-Eintrag, Museen/Burgen/Aussichtspunkte vorne
    const score = (t.wikipedia ? 4 : 0) + (t.wikidata ? 3 : 0) + (['museum', 'castle', 'viewpoint', 'attraction', 'zoo', 'theme_park', 'waterfall', 'peak'].includes(type) ? 2 : 0)
      + (t.website || t['contact:website'] ? 1 : 0) + (t.opening_hours ? 1 : 0);
    out.push({
      osm: `${el.type}/${el.id}`, name: t['name:de'] || t.name, type, lat, lng, score,
      description: t['description:de'] || t.description || '',
      opening_hours: t.opening_hours || '', website: t.website || t['contact:website'] || t.url || '',
      wikipedia: t['wikipedia:de'] ? `de:${t['wikipedia:de']}` : (t.wikipedia || ''),
      address: [t['addr:street'] && `${t['addr:street']} ${t['addr:housenumber'] || ''}`.trim(), t['addr:city']].filter(Boolean).join(', '),
      fee: t.fee || '', wheelchair: t.wheelchair || '',
    });
  }
  // gleiche Namen am selben Ort zusammenfassen, beste 500 behalten
  const byKey = new Map();
  out.forEach(p => { const k = `${p.name}|${p.lat.toFixed(3)}|${p.lng.toFixed(3)}`; if (!byKey.has(k) || byKey.get(k).score < p.score) byKey.set(k, p); });
  return [...byKey.values()].sort((a, b) => b.score - a.score).slice(0, 500);
}

export async function storageInfo() {
  try { const e = await navigator.storage?.estimate?.(); return e ? { used: e.usage || 0, quota: e.quota || 0 } : null; } catch { return null; }
}
