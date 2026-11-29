// Wegspur Service Worker: App-Dateien offline verfügbar, Daten/Karten immer frisch aus dem Netz
const CACHE = 'wegspur-v3';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/config.js', 'js/geo.js', 'js/store-local.js', 'js/store-supabase.js', 'js/demo-seed.js', 'js/world-data.js',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'vendor/exifr.js', 'vendor/supabase.js', 'vendor/d3-array.min.js', 'vendor/d3-geo.min.js', 'vendor/topojson-client.min.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-180.png',
];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase, Karten, Nominatim: direkt
  // Network-first für eigene Dateien, Cache als Offline-Fallback
  e.respondWith(
    fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});
