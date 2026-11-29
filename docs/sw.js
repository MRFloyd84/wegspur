// Wegspur Service Worker: App-Dateien und angesehene Kartenkacheln offline verfügbar
const CACHE = 'wegspur-v17';
const TILES = 'wegspur-tiles-v1';
const OFFLINE = 'wegspur-offline-tiles'; // heruntergeladene Bereiche – werden nie automatisch gelöscht
const MAX_TILES = 4000; // ca. 60–100 MB Kartenkacheln für unterwegs
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/config.js', 'js/geo.js', 'js/store-local.js', 'js/store-supabase.js', 'js/demo-seed.js', 'js/world-data.js', 'js/export.js', 'js/offline.js', 'js/basemap.js', 'js/route.js', 'vendor/leaflet-maplibre-gl.js', 'vendor/maplibre/maplibre-gl.mjs', 'vendor/maplibre/maplibre-gl-worker.mjs', 'vendor/maplibre/maplibre-gl.css',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/exifr.js', 'vendor/supabase.js', 'vendor/d3-array.min.js', 'vendor/d3-geo.min.js', 'vendor/topojson-client.min.js', 'vendor/jspdf.umd.min.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-180.png',
];
const MUSIC = ['exploration', 'etirwer', 'champ-de-tournesol', 'a-small-fire-will-do', 'sunset-plains', 'morning-sky', 'apple-cider'].map(m => `music/${m}.mp3`);
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => {
    // Musik (ca. 12 MB) im Hintergrund nachladen, damit Videos auch offline Ton haben
    caches.open(CACHE).then(c => Promise.all(MUSIC.map(u => c.add(u).catch(() => {}))));
  }));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== TILES && k !== OFFLINE && k !== 'wegspur-vt').map(k => caches.delete(k)))));
  self.clients.claim();
});
async function trimTiles() {
  const c = await caches.open(TILES), keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await c.delete(k);
}
const isTile = h => h === 'server.arcgisonline.com'; // Vektorkarte cacht die App selbst (basemap.js)
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Kartenkacheln: einmal angesehen = offline verfügbar
  // Downloads der Offline-Karten (cache: 'reload') direkt durchlassen – sie landen im eigenen Cache
  if (e.request.cache === 'reload' && isTile(url.hostname)) return;
  if (e.request.method === 'GET' && isTile(url.hostname)) {
    e.respondWith((async () => {
      const off = await (await caches.open(OFFLINE)).match(e.request.url, { ignoreVary: true });
      if (off) return off;
      const c = await caches.open(TILES);
      const hit = await c.match(e.request.url, { ignoreVary: true });
      if (hit) return hit;
      try {
        const r = await fetch(e.request);
        if (r.ok || r.type === 'opaque') { c.put(e.request.url, r.clone()); trimTiles(); }
        return r;
      } catch { return Response.error(); }
    })());
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase, Karten, Nominatim: direkt
  // Network-first für eigene Dateien, Cache als Offline-Fallback
  e.respondWith(
    // cache: 'no-cache' = beim Server nachfragen, ob es eine neuere Fassung gibt (GitHub Pages cacht sonst 10 Min.)
    fetch(e.request, { cache: 'no-cache' }).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
