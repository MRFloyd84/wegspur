// =====================================================================
//  Eigene Routen-Navigation
//  Berechnung: Valhalla von FOSSGIS (valhalla1.openstreetmap.de, OpenStreetMap-Daten,
//  max. 1 Anfrage pro Sekunde). Folgen einer gespeicherten Route klappt auch offline.
// =====================================================================
import { distanceM } from './geo.js';

const VALHALLA = 'https://valhalla1.openstreetmap.de';
export const MODES = {
  foot: { costing: 'pedestrian', label: 'Zu Fuß', icon: '🚶', off: 35, warn: [60, 15] },
  bike: { costing: 'bicycle', label: 'Rad', icon: '🚲', off: 45, warn: [150, 25] },
  car: { costing: 'auto', label: 'Auto', icon: '🚗', off: 70, warn: [600, 150, 40] },
};
export const MAX_STOPS = 15;

// ---------- Höflich bleiben: höchstens 1 Anfrage pro Sekunde ----------
let lastReq = 0;
async function politeFetch(url, signal) {
  const wait = lastReq + 1100 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  lastReq = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25000);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort);
  try { return await fetch(url, { signal: ctrl.signal }); }
  catch (e) {
    if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
    throw new Error(navigator.onLine === false ? 'Keine Internetverbindung – Routen berechnen braucht Netz.' : 'Routenserver antwortet nicht.');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}

// Valhalla liefert die Linie als „polyline6“
export function decode6(str) {
  const out = []; let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let shift = 0, result = 0, b;
      do { b = str.charCodeAt(i++) - 63; result |= (b & 0x1f) << shift; shift += 5; } while (b >= 0x20);
      const d = result & 1 ? ~(result >> 1) : result >> 1;
      if (k === 0) lat += d; else lng += d;
    }
    out.push([lat / 1e6, lng / 1e6]);
  }
  return out;
}

// ---------- Reihenfolge für den Rundgang (nächster Nachbar + 2-opt) ----------
export function bestOrder(start, stops, back = false) {
  if (stops.length < 2) return stops.slice();
  const pts = [start, ...stops];
  const D = pts.map(a => pts.map(b => distanceM(a, b)));
  let order = [], left = stops.map((_, i) => i + 1), cur = 0;
  while (left.length) {
    let bi = 0; left.forEach((p, i) => { if (D[cur][p] < D[cur][left[bi]]) bi = i; });
    cur = left.splice(bi, 1)[0]; order.push(cur);
  }
  const len = o => { let s = D[0][o[0]]; for (let i = 1; i < o.length; i++) s += D[o[i - 1]][o[i]]; return s + (back ? D[o[o.length - 1]][0] : 0); };
  let improved = true, best = len(order);
  while (improved) {
    improved = false;
    for (let i = 0; i < order.length - 1; i++) for (let j = i + 1; j < order.length; j++) {
      const t = [...order.slice(0, i), ...order.slice(i, j + 1).reverse(), ...order.slice(j + 1)];
      const l = len(t); if (l < best - 0.5) { order = t; best = l; improved = true; }
    }
  }
  return order.map(i => stops[i - 1]);
}

// ---------- Route berechnen ----------
// points: [{lat,lng,name}], erster = Start
export async function compute(points, mode = 'foot', { signal, name } = {}) {
  if (points.length < 2) throw new Error('Mindestens Start und ein Ziel nötig.');
  const m = MODES[mode] || MODES.foot;
  const body = {
    locations: points.map(p => ({ lat: +p.lat.toFixed(6), lon: +p.lng.toFixed(6), type: 'break' })),
    costing: m.costing,
    directions_options: { language: 'de-DE', units: 'kilometers' },
  };
  const r = await politeFetch(`${VALHALLA}/route?json=${encodeURIComponent(JSON.stringify(body))}`, signal);
  let data = null; try { data = await r.json(); } catch {}
  if (!r.ok || !data?.trip) {
    const msg = data?.error || '';
    if (r.status === 429) throw new Error('Routenserver ausgelastet – gleich nochmal versuchen.');
    if (/No path could be found|no route/i.test(msg)) throw new Error('Kein Weg gefunden – ist ein Ziel z. B. auf einer Insel oder abseits aller Wege?');
    if (/exceeds the max distance/i.test(msg)) throw new Error('Strecke zu lang für diese Fortbewegungsart.');
    throw new Error(msg ? `Route nicht möglich: ${msg}` : `Routenserver-Fehler ${r.status}`);
  }
  return fromTrip(data.trip, points, mode, name);
}

function fromTrip(trip, points, mode, name) {
  const coords = [], maneuvers = [];
  trip.legs.forEach((leg, li) => {
    const shape = decode6(leg.shape);
    const off = coords.length ? coords.length - 1 : 0;
    coords.push(...(coords.length ? shape.slice(1) : shape));
    (leg.maneuvers || []).forEach(mv => maneuvers.push({
      type: mv.type, leg: li,
      text: mv.instruction || '',
      alert: mv.verbal_transition_alert_instruction || mv.verbal_succinct_transition_instruction || mv.instruction || '',
      pre: mv.verbal_pre_transition_instruction || mv.instruction || '',
      post: mv.verbal_post_transition_instruction || '',
      street: (mv.street_names || [])[0] || '',
      dist: Math.round((mv.length || 0) * 1000), time: Math.round(mv.time || 0),
      idx: off + (mv.begin_shape_index || 0),
    }));
  });
  // überflüssige „Ziel erreicht“ zwischen den Etappen zusammenfassen: Startanweisungen ab Etappe 2 entfallen
  const mv = maneuvers.filter((x, i) => !(x.leg > 0 && [1, 2, 3].includes(x.type) && maneuvers[i - 1]?.leg === x.leg - 1));
  mv.forEach((x, i) => { if ([4, 5, 6].includes(x.type) && x.leg < trip.legs.length - 1) { x.waypoint = true; x.stopName = points[x.leg + 1]?.name || `Ziel ${x.leg + 1}`; } });
  const last = mv[mv.length - 1]; if (last && [4, 5, 6].includes(last.type)) last.stopName = points[points.length - 1]?.name || 'Ziel';
  const stopsTxt = points.slice(1).map(p => p.name).filter(Boolean);
  return {
    id: (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()),
    name: name || (stopsTxt.length > 1 ? `Rundgang · ${stopsTxt.length} Ziele` : `Nach ${stopsTxt[0] || 'Ziel'}`),
    mode, points, coords, maneuvers: mv,
    length_m: Math.round((trip.summary?.length || 0) * 1000), time_s: Math.round(trip.summary?.time || 0),
    created_at: new Date().toISOString(),
  };
}

// ---------- Anzeige-Helfer ----------
const ICON = { 1: '⬆️', 2: '↗️', 3: '↖️', 4: '🏁', 5: '🏁', 6: '🏁', 7: '⬆️', 8: '⬆️', 9: '↗️', 10: '➡️', 11: '↘️', 12: '↩️', 13: '↩️', 14: '↙️', 15: '⬅️', 16: '↖️',
  17: '⬆️', 18: '↗️', 19: '↖️', 20: '↗️', 21: '↖️', 22: '⬆️', 23: '↗️', 24: '↖️', 25: '⤴️', 26: '🔄', 27: '🔄', 28: '⛴️', 29: '⛴️' };
export const maneuverIcon = m => m?.waypoint ? '📍' : ICON[m?.type] || '⬆️';
export const fmtDist = d => d < 950 ? `${Math.max(10, Math.round(d / 10) * 10)} m` : `${(d / 1000).toFixed(d < 9950 ? 1 : 0).replace('.', ',')} km`;
export const fmtTime = s => { const min = Math.max(1, Math.round(s / 60)); return min < 60 ? `${min} Min.` : `${Math.floor(min / 60)} Std. ${String(min % 60).padStart(2, '0')} Min.`; };

// ---------- gespeicherte Routen (IndexedDB) ----------
let dbp = null;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('wegspur-routes', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('routes', { keyPath: 'id' });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const tx = async mode => (await db()).transaction('routes', mode).objectStore('routes');
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export const saveRoute = async rt => { await req((await tx('readwrite')).put({ ...rt, saved: true })); return rt; };
export const getRoute = async id => req((await tx('readonly')).get(id));
export const deleteRoute = async id => req((await tx('readwrite')).delete(id));
export const listRoutes = async () => (await req((await tx('readonly')).getAll())).filter(r => r.saved).sort((a, b) => b.created_at.localeCompare(a.created_at));
// zuletzt berechnete (noch nicht gespeicherte) Route – damit die Navigation sie findet
let current = null;
export const setCurrent = rt => { current = rt; };
export const getCurrent = () => current;
export async function findRoute(id) { return current?.id === id ? current : getRoute(id); }

// ---------- Geometrie ----------
const R = 6371000, rad = d => d * Math.PI / 180;
function toXY(p, ref) { return [rad(p[1] - ref[1]) * Math.cos(rad(ref[0])) * R, rad(p[0] - ref[0]) * R]; }
export function cumulative(coords) {
  const c = [0];
  for (let i = 1; i < coords.length; i++) c.push(c[i - 1] + distanceM({ lat: coords[i - 1][0], lng: coords[i - 1][1] }, { lat: coords[i][0], lng: coords[i][1] }));
  return c;
}
// nächster Punkt auf der Linie: {seg, t, along, off, point}
export function snap(coords, cum, pos, from = 0, to = coords.length - 1) {
  const p = [pos.lat, pos.lng];
  let best = null;
  for (let i = Math.max(0, from); i < Math.min(to, coords.length - 1); i++) {
    const a = coords[i], b = coords[i + 1];
    const [bx, by] = toXY(b, a), [px, py] = toXY(p, a);
    const L2 = bx * bx + by * by;
    const t = L2 ? Math.max(0, Math.min(1, (px * bx + py * by) / L2)) : 0;
    const dx = px - t * bx, dy = py - t * by, d = Math.hypot(dx, dy);
    if (!best || d < best.off) best = { seg: i, t, off: d, along: cum[i] + t * (cum[i + 1] - cum[i]), point: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] };
  }
  return best || { seg: 0, t: 0, off: distanceM(pos, { lat: coords[0][0], lng: coords[0][1] }), along: 0, point: coords[0] };
}
export function bearing(a, b) {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
export const compass = deg => ['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten'][Math.round(deg / 45) % 8];

// ---------- Sprachausgabe ----------
let voiceOn = (() => { try { return localStorage.getItem('wegspur.voice') !== '0'; } catch { return true; } })();
export const voiceSupported = () => 'speechSynthesis' in window;
export const isVoiceOn = () => voiceOn && voiceSupported();
export function setVoice(on) { voiceOn = on; try { localStorage.setItem('wegspur.voice', on ? '1' : '0'); } catch {} if (!on) try { speechSynthesis.cancel(); } catch {} }
let deVoice = null;
export function say(text) {
  if (!isVoiceOn() || !text) return;
  try {
    deVoice ||= speechSynthesis.getVoices().find(v => /^de(-|_|$)/i.test(v.lang)) || null;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE'; if (deVoice) u.voice = deVoice; u.rate = 1;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch {}
}
const lc = s => s ? s.charAt(0).toLowerCase() + s.slice(1) : s;
const spokenDist = d => d >= 1000 ? `${(Math.round(d / 100) / 10).toString().replace('.', ',')} Kilometern` : `${Math.round(d / 10) * 10} Metern`;

// ---------- Navigator ----------
// Verfolgt die Position, sagt Abbiegungen an, erkennt Abweichungen und berechnet online neu.
export function createNavigator(route, { onUpdate = () => {}, onReroute = null } = {}) {
  let rt = route, cum = cumulative(rt.coords), lastSeg = 0;
  let watchId = null, wake = null, said = new Map(), offCount = 0, lastReroute = 0, rerouting = false, done = false;
  const m = MODES[rt.mode] || MODES.foot;

  function reset(newRt) { rt = newRt; cum = cumulative(rt.coords); lastSeg = 0; said = new Map(); offCount = 0; }

  async function onPos(gp) {
    const pos = { lat: gp.coords.latitude, lng: gp.coords.longitude, acc: gp.coords.accuracy || 50, heading: gp.coords.heading, speed: gp.coords.speed };
    // zuerst in der Nähe der letzten Stelle suchen (Route kann sich selbst kreuzen), sonst überall
    let s = snap(rt.coords, cum, pos, lastSeg - 3, lastSeg + 60);
    if (s.off > m.off) { const all = snap(rt.coords, cum, pos); if (all.off < s.off - 10) s = all; }
    lastSeg = s.seg;
    const total = cum[cum.length - 1];
    const left = Math.max(0, total - s.along);
    const next = rt.maneuvers.find(x => cum[Math.min(x.idx, cum.length - 1)] > s.along + 3) || null;
    const nextIdx = next ? rt.maneuvers.indexOf(next) : -1;
    const toNext = next ? cum[Math.min(next.idx, cum.length - 1)] - s.along : 0;
    const timeLeft = rt.length_m ? rt.time_s * (left / Math.max(1, total)) : 0;
    const offRoute = s.off > Math.max(m.off, Math.min(pos.acc, 60) + 10);
    offCount = offRoute ? offCount + 1 : 0;
    const close = s.off < Math.max(30, Math.min(pos.acc, 50));
    const arrived = close && (left < 20 || (next && [4, 5, 6].includes(next.type) && !next.waypoint && toNext < 15));

    const st = { pos, snap: s, next, nextIdx, toNext, left, timeLeft, offRoute: offCount >= 2, rerouting, arrived, route: rt,
      back: offCount >= 2 ? { deg: bearing(pos, { lat: s.point[0], lng: s.point[1] }), dist: s.off } : null };

    if (arrived && !done) { done = true; say(`Sie haben ${rt.maneuvers.at(-1)?.stopName || 'Ihr Ziel'} erreicht.`); }
    else if (!st.offRoute && next && !done) announce(next, nextIdx, toNext, pos.speed);
    onUpdate(st);

    if (st.offRoute && onReroute && !rerouting && Date.now() - lastReroute > 12000 && navigator.onLine !== false) {
      rerouting = true; lastReroute = Date.now(); onUpdate({ ...st, rerouting: true });
      say('Route wird neu berechnet.');
      try {
        // nur die Ziele, die noch vor einem liegen
        const passedLeg = rt.maneuvers[Math.max(0, nextIdx)]?.leg ?? 0;
        const rest = rt.points.slice(passedLeg + 1);
        const nr = await onReroute([{ lat: pos.lat, lng: pos.lng, name: 'Standort' }, ...rest], rt);
        if (nr) { reset({ ...nr, id: rt.id, name: rt.name, saved: rt.saved }); done = false; }
      } catch (e) { onUpdate({ ...st, rerouteError: e.message }); }
      rerouting = false;
    } else if (st.offRoute && offCount === 2) {
      say(`Sie haben die Route verlassen. Die Route liegt ${Math.round(s.off / 10) * 10} Meter in Richtung ${compass(st.back.deg)}.`);
    }
  }

  function announce(next, i, d, speed) {
    const levels = m.warn; // z. B. [60, 15] Meter
    const key = `${i}`;
    const lvl = said.get(key) ?? -1;
    // Geschwindigkeit berücksichtigen: beim Auto frühere Ansage
    const early = rt.mode === 'car' && speed > 20 ? 1.6 : 1;
    for (let k = levels.length - 1; k >= 0; k--) {
      if (d <= levels[k] * early && lvl < k) {
        said.set(key, k);
        const near = k === levels.length - 1;
        if (next.waypoint) say(near ? `Sie erreichen gleich ${next.stopName}.` : `In ${spokenDist(d)} erreichen Sie ${next.stopName}.`);
        else if ([4, 5, 6].includes(next.type)) say(near ? next.pre : `In ${spokenDist(d)} erreichen Sie ${next.stopName || 'Ihr Ziel'}.`);
        else say(near ? next.pre : `In ${spokenDist(d)} ${lc(next.alert)}`);
        return;
      }
    }
  }

  return {
    async start() {
      if (!navigator.geolocation) throw new Error('Dieses Gerät kann keinen Standort bestimmen.');
      watchId = navigator.geolocation.watchPosition(onPos, e => onUpdate({ error: e.code === 1 ? 'Kein Standortzugriff – bitte erlauben.' : 'Standort wird gesucht …' }),
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
      try { wake = await navigator.wakeLock?.request('screen'); } catch {}
      const first = rt.maneuvers[0];
      say(first ? `${first.pre}${rt.maneuvers.length > 1 ? '' : ''}` : 'Navigation gestartet.');
    },
    async regainWake() { try { if (!wake || wake.released) wake = await navigator.wakeLock?.request('screen'); } catch {} },
    stop() {
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      watchId = null; try { wake?.release(); } catch {} wake = null; try { speechSynthesis.cancel(); } catch {}
    },
    get route() { return rt; },
    _feed: onPos, // für Tests
  };
}
