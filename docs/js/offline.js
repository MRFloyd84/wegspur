// =====================================================================
//  Offline-Karten: Bereich herunterladen (Kartenkacheln) + Hotspots
//  (Sehenswürdigkeiten aus OpenStreetMap über die Overpass-API)
// =====================================================================
export const OFFLINE_CACHE = 'wegspur-offline-tiles';
const DB = 'wegspur-offline';
export const MAX_TILES = 8000;           // Obergrenze pro Bereich (fair gegenüber dem Kartendienst)
export const DETAIL = {                  // Detailstufen → höchste Zoomstufe
  overview: { z: 12, label: 'Übersicht', hint: 'Orte & Hauptstraßen' },
  streets: { z: 14, label: 'Straßen', hint: 'gut zum Navigieren' },
  detail: { z: 16, label: 'Detail', hint: 'jede Gasse' },
};
const MIN_Z = 4;
const retina = () => (window.devicePixelRatio || 1) > 1;

// gleiche Adresse, die die Karte (Leaflet) anfragt – sonst findet sie die Kacheln nicht
export const tileUrl = (z, x, y) =>
  `https://${'abcd'[Math.abs(x + y) % 4]}.basemaps.cartocdn.com/dark_all/${z}/${x}/${y}${retina() ? '@2x' : ''}.png`;

const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => {
  const r = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
  return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z);
};

export function tileCount(b, zmax) {
  let n = 0;
  for (let z = MIN_Z; z <= zmax; z++) {
    n += (lon2x(b.e, z) - lon2x(b.w, z) + 1) * (lat2y(b.s, z) - lat2y(b.n, z) + 1);
  }
  return n;
}
function* tiles(b, zmax) {
  for (let z = MIN_Z; z <= zmax; z++)
    for (let x = lon2x(b.w, z); x <= lon2x(b.e, z); x++)
      for (let y = lat2y(b.n, z); y <= lat2y(b.s, z); y++) yield tileUrl(z, x, y);
}
export const estimateBytes = n => n * (retina() ? 26000 : 13000);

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
  if (total > MAX_TILES) throw new Error(`Der Bereich ist zu groß (${total.toLocaleString('de-DE')} Kartenteile, max. ${MAX_TILES.toLocaleString('de-DE')}). Zoome hinein oder wähle eine geringere Detailstufe.`);
  try { await navigator.storage?.persist?.(); } catch {}
  const cache = await caches.open(OFFLINE_CACHE);
  const urls = [...tiles(bounds, zmax)];
  let done = 0, failed = 0, bytes = 0;
  const queue = urls.slice();
  const worker = async () => {
    while (queue.length) {
      if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
      const url = queue.shift();
      try {
        const hit = await cache.match(url, { ignoreVary: true });
        if (hit) { bytes += Number(hit.headers.get('content-length')) || 0; }
        else {
          let r = null;
          for (let attempt = 0; attempt < 2 && !r; attempt++) {
            // cache: 'reload' → am Service Worker vorbei direkt in den Offline-Cache
            try { const x = await fetch(url, { mode: 'cors', cache: 'reload', signal }); if (x.ok) r = x; } catch (e) { if (e.name === 'AbortError') throw e; }
          }
          if (r) { const blob = await r.clone().blob(); bytes += blob.size; await cache.put(url, r); }
          else failed++;
        }
      } catch (e) { if (e.name === 'AbortError') throw e; failed++; }
      done++;
      if (done % 8 === 0 || done === total) onProgress({ phase: 'tiles', done, total, failed, bytes });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (failed > total * 0.5) throw new Error('Die meisten Kartenteile konnten nicht geladen werden – besteht eine Internetverbindung?');

  const area = {
    id: (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()),
    name: name || 'Bereich', bounds, detail, zmax, tiles: total, failed, bytes,
    created_at: new Date().toISOString(), pois: 0, retina: retina(),
  };
  if (withPois) {
    onProgress({ phase: 'pois', done, total, failed, bytes });
    try {
      const pois = await fetchPois(bounds, signal);
      const st = await store('pois', 'readwrite');
      pois.forEach(p => st.put({ ...p, key: `${area.id}:${p.osm}`, area: area.id }));
      area.pois = pois.length;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      area.poiError = e.message;
    }
  }
  await req((await store('areas', 'readwrite')).put(area));
  return area;
}

export async function deleteArea(id) {
  const areas = await listAreas();
  const target = areas.find(a => a.id === id);
  if (!target) return;
  // Kacheln behalten, die ein anderer Bereich noch braucht
  const keep = new Set();
  areas.filter(a => a.id !== id).forEach(a => { for (const u of tiles(a.bounds, a.zmax)) keep.add(u); });
  const cache = await caches.open(OFFLINE_CACHE);
  for (const u of tiles(target.bounds, target.zmax)) if (!keep.has(u)) await cache.delete(u);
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
    nwr["historic"~"^(castle|monument|memorial|ruins|archaeological_site|city_gate|fort|manor|church|tower|windmill)$"]["name"](${bb});
    nwr["man_made"~"^(lighthouse|windmill)$"]["name"](${bb});
    nwr["natural"~"^(peak|waterfall|beach|cave_entrance)$"]["name"](${bb});
    nwr["leisure"~"^(park|nature_reserve)$"]["name"]["wikidata"](${bb});
  );out center tags 1500;`;
  let data = null, lastErr = null;
  for (const url of OVERPASS) {
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: q }), signal });
      if (!r.ok) throw new Error(`Overpass ${r.status}`);
      data = await r.json(); break;
    } catch (e) { if (e.name === 'AbortError') throw e; lastErr = e; }
  }
  if (!data) throw new Error('Sehenswürdigkeiten konnten nicht geladen werden' + (lastErr ? ` (${lastErr.message})` : ''));
  const out = [];
  for (const el of data.elements || []) {
    const t = el.tags || {};
    const lat = el.lat ?? el.center?.lat, lng = el.lon ?? el.center?.lon;
    if (lat == null || !t.name) continue;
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
