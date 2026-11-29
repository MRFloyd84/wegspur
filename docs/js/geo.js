// =====================================================================
//  Ort, Fotos, GPS-Tracker
// =====================================================================
import { CONFIG } from './config.js';

export function distanceM(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function pathKm(points) {
  let m = 0;
  for (let i = 1; i < points.length; i++) m += distanceM(points[i - 1], points[i]);
  return m / 1000;
}

export function flag(cc) {
  if (!cc || cc.length !== 2) return '';
  return String.fromCodePoint(...cc.toUpperCase().split('').map(c => 0x1f1a5 + c.charCodeAt(0)));
}

export function countryName(cc) {
  try { return new Intl.DisplayNames(['de'], { type: 'region' }).of(cc.toUpperCase()); } catch { return cc; }
}

export function getPosition(timeout = 15000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Kein GPS verfügbar'));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      e => reject(new Error(e.code === 1 ? 'Standortzugriff verweigert' : 'Standort nicht ermittelbar')),
      { enableHighAccuracy: true, timeout, maximumAge: 60000 },
    );
  });
}

// --- Offline-Weltkarte (für Karten ohne Internet-Kacheln und Ländererkennung) ---
let worldFeatures = null, worldIndex = null;
export async function getWorld() {
  if (!worldFeatures) {
    const { TOPO, COUNTRIES } = await import('./world-data.js');
    worldFeatures = window.topojson.feature(TOPO, TOPO.objects.countries).features;
    const byNum = {};
    for (const [cc, v] of Object.entries(COUNTRIES)) if (v[0]) byNum[v[0]] = cc;
    worldIndex = byNum;
  }
  return { features: worldFeatures, byNum: worldIndex };
}
export async function countryAt(lat, lng) {
  try {
    const { features, byNum } = await getWorld();
    const f = features.find(f => window.d3.geoContains(f, [lng, lat]));
    return f ? byNum[f.id] || null : null;
  } catch { return null; }
}

// --- Ortsname über OpenStreetMap Nominatim (sparsam, mit Cache) -------
const geoCache = new Map();
export async function reverseGeocode(lat, lng) {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (geoCache.has(key)) return geoCache.get(key);
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=12&accept-language=de&lat=${lat}&lon=${lng}`);
    if (!r.ok) throw new Error();
    const j = await r.json();
    const a = j.address || {};
    const res = {
      place_name: a.city || a.town || a.village || a.municipality || a.county || a.state || j.name || '',
      country_code: (a.country_code || '').toUpperCase() || null,
    };
    geoCache.set(key, res);
    return res;
  } catch { return { place_name: '', country_code: await countryAt(lat, lng) }; }
}

export async function searchPlace(q) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&accept-language=de&q=${encodeURIComponent(q)}`);
  if (!r.ok) return [];
  return (await r.json()).map(j => ({
    lat: +j.lat, lng: +j.lon, label: j.display_name,
    place_name: j.address?.city || j.address?.town || j.address?.village || j.name,
    country_code: (j.address?.country_code || '').toUpperCase() || null,
  }));
}

// --- Fotos -----------------------------------------------------------
export async function readExif(file) {
  try {
    const gps = await window.exifr.gps(file).catch(() => null);
    const meta = await window.exifr.parse(file, ['DateTimeOriginal', 'CreateDate']).catch(() => null);
    const d = meta?.DateTimeOriginal || meta?.CreateDate;
    return {
      lat: gps?.latitude ?? null,
      lng: gps?.longitude ?? null,
      date: d instanceof Date && !isNaN(d) ? d : null,
    };
  } catch { return { lat: null, lng: null, date: null }; }
}

export async function compressImage(file, maxPx = CONFIG.PHOTO_MAX_PX, quality = CONFIG.PHOTO_QUALITY) {
  const bmp = await (window.createImageBitmap
    ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => loadImg(file))
    : loadImg(file));
  const scale = Math.min(1, maxPx / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  return new Promise(res => c.toBlob(res, 'image/jpeg', quality));
}

function loadImg(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}

// --- GPS-Tracker -----------------------------------------------------
//  Läuft, solange die App geöffnet ist. Punkte werden lokal gepuffert
//  und regelmäßig gespeichert – auch wenn zwischendurch kein Netz da ist.
const LS_STATE = 'wegspur.tracker';
const LS_QUEUE = 'wegspur.trackQueue';

export function createTracker(store, onChange = () => {}) {
  let watchId = null, flushTimer = null, wakeLock = null;
  const state = () => { try { return JSON.parse(localStorage.getItem(LS_STATE) || 'null'); } catch { return null; } };
  const save = s => { try { localStorage.setItem(LS_STATE, JSON.stringify(s)); } catch {} };
  const queue = () => { try { return JSON.parse(localStorage.getItem(LS_QUEUE) || '[]'); } catch { return []; } };
  const setQueue = q => { try { localStorage.setItem(LS_QUEUE, JSON.stringify(q)); } catch {} };
  let last = state()?.lastPoint || null;

  async function flush() {
    const q = queue();
    if (!q.length) return;
    const byTrip = {};
    q.forEach(pt => (byTrip[pt.trip_id] ||= []).push(pt));
    try {
      for (const [tripId, pts] of Object.entries(byTrip)) await store.addTrackPoints(tripId, pts);
      setQueue(queue().slice(q.length));
    } catch (e) { console.warn('Track-Speichern später erneut', e); }
  }

  function onPos(p) {
    const s = state(); if (!s) return;
    s.lastFixAt = new Date().toISOString();
    s.lastAcc = Math.round(p.coords.accuracy);
    s.error = null;
    const pt = { trip_id: s.tripId, lat: p.coords.latitude, lng: p.coords.longitude, accuracy: s.lastAcc, recorded_at: new Date(p.timestamp || Date.now()).toISOString() };
    let keep = pt.accuracy <= 150; // zu ungenau → nur Status aktualisieren
    if (keep && last) {
      const dist = distanceM(last, pt);
      const secs = (Date.parse(pt.recorded_at) - Date.parse(last.recorded_at)) / 1000;
      if (dist < CONFIG.TRACK_MIN_DISTANCE_M && secs < CONFIG.TRACK_MIN_INTERVAL_S) keep = false;
      if (dist < 10) keep = false; // Stillstand nicht doppelt speichern
    }
    if (keep) {
      last = pt;
      setQueue([...queue(), pt]);
      s.points = (s.points || 0) + 1; s.lastAt = pt.recorded_at;
      s.lastPoint = { lat: pt.lat, lng: pt.lng, recorded_at: pt.recorded_at };
    }
    save(s);
    if (keep && queue().length >= 10) flush();
    onChange(s, keep ? 'point' : 'fix');
  }

  function onErr(e) {
    const s = state(); if (!s) return;
    s.error = e.code === 1 ? 'denied' : e.code === 2 ? 'unavailable' : 'timeout';
    save(s); onChange(s, 'error');
  }

  async function lockScreen() {
    try {
      if (wakeLock && !wakeLock.released) return;
      wakeLock = await navigator.wakeLock?.request('screen');
    } catch { /* nicht unterstützt oder abgelehnt */ }
  }

  function begin() {
    if (!navigator.geolocation) return;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    clearInterval(flushTimer);
    flushTimer = setInterval(flush, 30000);
  }

  // Pausen erkennen: Bildschirm aus / andere App → Browser liefert kein GPS mehr
  function noteResume(fromIso) {
    const s = state(); if (!s || !fromIso) return;
    const minutes = Math.round((Date.now() - Date.parse(fromIso)) / 60000);
    s.hiddenAt = null;
    if (minutes >= 2) s.lastPause = { from: fromIso, minutes };
    save(s);
    begin(); // Android/Chrome beendet die GPS-Abfrage teils im Hintergrund → neu starten
    if (s.keepAwake) lockScreen();
    onChange(s, 'resume', minutes);
  }

  document.addEventListener('visibilitychange', () => {
    const s = state();
    if (!s) return;
    if (document.visibilityState === 'hidden') { s.hiddenAt = new Date().toISOString(); save(s); flush(); }
    else { flush(); noteResume(s.hiddenAt); }
  });
  window.addEventListener('pagehide', () => { const s = state(); if (s && !s.hiddenAt) { s.hiddenAt = new Date().toISOString(); save(s); } });
  window.addEventListener('online', flush);

  return {
    get state() { return state(); },
    get wakeLockSupported() { return 'wakeLock' in navigator; },
    resume() {
      const s = state(); if (!s) return;
      begin(); flush();
      // App wurde geschlossen oder neu geladen, während der Tracker lief
      const since = s.hiddenAt || s.lastFixAt;
      if (since) noteResume(since); else if (s.keepAwake) lockScreen();
    },
    start(tripId, tripTitle, keepAwake = false) {
      save({ tripId, tripTitle, since: new Date().toISOString(), points: 0, keepAwake });
      last = null; begin();
      if (keepAwake) lockScreen();
      onChange(state(), 'start');
    },
    async stop() {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      watchId = null; clearInterval(flushTimer);
      try { await wakeLock?.release(); } catch {}
      wakeLock = null;
      await flush();
      localStorage.removeItem(LS_STATE);
      last = null;
      onChange(null, 'stop');
    },
    flush,
  };
}
