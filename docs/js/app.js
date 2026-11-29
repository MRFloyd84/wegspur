// =====================================================================
//  WEGSPUR – App (Router + Ansichten)
// =====================================================================
import { CONFIG } from './config.js';
import { createLocalStore } from './store-local.js';
import { createSupabaseStore } from './store-supabase.js';
import * as geo from './geo.js';
import { seedDemo } from './demo-seed.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const view = $('#view');
const tabs = $('#tabs');

const store = CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY
  ? createSupabaseStore(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY)
  : createLocalStore();
let me = null;
const SOCIAL = !!CONFIG.SOCIAL;              // Likes, Kommentare, Glocke, Mitglieder (Cloud-Version)
const LOCAL = store.mode === 'local';        // Offline-Reisebegleiter
let companions = 0;                          // Anzahl Mitreisende aus dem Abgleich
const canEdit = row => LOCAL || row?.owner_id === me?.id;
const editableTrips = () => store.listTrips(LOCAL ? {} : { ownerId: me.id });
const tracker = geo.createTracker(store, (st, kind, minutes) => {
  refreshTrackerUi();
  if (kind === 'resume' && minutes >= 2) {
    toast(`Aufzeichnung war ${minutes} Min. pausiert (Bildschirm aus oder andere App). Die Lücke wird gestrichelt gezeichnet.`, 6500);
  }
  if (kind === 'error' && st?.error === 'denied') toast('Kein Standortzugriff – bitte in den Einstellungen erlauben.', 5000);
});

// ---------- Tracker-Statusanzeige ----------
function trackerStatus(st) {
  if (!st) return { level: 'off', text: '' };
  const age = iso => iso ? (Date.now() - Date.parse(iso)) / 1000 : Infinity;
  const short = secs => secs < 60 ? `${Math.max(1, Math.round(secs))} s` : secs < 3600 ? `${Math.round(secs / 60)} Min.` : `${Math.round(secs / 3600)} Std.`;
  if (st.error === 'denied') return { level: 'bad', text: 'Kein Standortzugriff – in den Einstellungen erlauben' };
  const fix = age(st.lastFixAt);
  if (fix === Infinity) return { level: 'warn', text: st.error ? 'Kein GPS-Signal – unter freiem Himmel klappt es besser' : 'Suche GPS-Signal …' };
  if (fix > 90) return { level: 'warn', text: `Kein GPS-Signal seit ${short(fix)}` };
  const acc = st.lastAcc != null ? `GPS ±${st.lastAcc} m` : 'GPS aktiv';
  const pt = st.lastAt ? `letzter Punkt vor ${short(age(st.lastAt))}` : 'noch kein Punkt – erst nach etwas Bewegung';
  return { level: st.lastAcc > 150 ? 'warn' : 'ok', text: `${acc} · ${pt}` };
}

function trackerPanel(st) {
  if (!st) return '';
  const s = trackerStatus(st);
  const pause = st.lastPause && (Date.now() - Date.parse(st.lastPause.from)) < 6 * 3600000
    ? `<div class="trk-pause">Zuletzt ${st.lastPause.minutes} Min. pausiert (${esc(fmtTime(st.lastPause.from))} Uhr)</div>` : '';
  return `<div class="trk-panel lvl-${s.level}" data-trk-panel>
    <div class="trk-head"><span class="trk-dot"></span><b>Tracker läuft</b><span class="trk-trip">${esc(st.tripTitle)}</span></div>
    <div class="trk-status" data-trk-status>${esc(s.text)}</div>
    <div class="trk-meta">${st.points || 0} Punkte · seit ${esc(fmtTime(st.since))} Uhr${st.keepAwake ? (tracker.wakeLockSupported ? ' · Bildschirm bleibt an' : ' · Wachhalten nicht unterstützt') : ''}</div>
    ${pause}
    <div class="trk-tip">${esc(trackerTip())}</div>
    <div class="row" style="margin-top:10px"><a class="btn ghost" href="#/reise/${st.tripId}">Zur Reise</a><button class="btn danger" data-trk-stop>Stoppen</button></div>
  </div>`;
}

function trackerTip() {
  if (isAndroid) return 'App geöffnet und Bildschirm an lassen – bei gesperrtem Bildschirm pausiert Chrome das GPS.';
  return 'App geöffnet und Bildschirm an lassen – bei gesperrtem Bildschirm pausiert das iPhone das GPS.';
}

function refreshTrackerUi() {
  const panel = $('[data-trk-panel]');
  if (panel) {
    const tmp = document.createElement('div');
    tmp.innerHTML = trackerPanel(tracker.state);
    if (tmp.firstElementChild) panel.replaceWith(tmp.firstElementChild); else panel.remove();
  }
  const info = document.getElementById('trk-info');
  const st = tracker.state;
  if (info && st) info.textContent = `${st.points || 0} Punkte`;
}
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-trk-stop]')) return;
  await tracker.stop(); toast('Tracker gestoppt – Route gespeichert'); route();
});
setInterval(() => { if (tracker.state && document.visibilityState === 'visible') refreshTrackerUi(); }, 10000);

// ---------------------------------------------------------------------
//  Kleine Helfer
// ---------------------------------------------------------------------
export const LOGO = `<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="3" y="3" width="42" height="42" rx="12" fill="none" stroke="#ffb547" stroke-width="3.5"/><path d="M11 37c7-1 6-10 13-12s9-6 10-12" fill="none" stroke="#4fc3b0" stroke-width="3.2" stroke-linecap="round" stroke-dasharray="0.5 6"/><circle cx="34" cy="13" r="4.5" fill="#ffb547"/></svg>`;

const I = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  locate: '<svg viewBox="0 0 24 24"><path d="M3 11l18-8-8 18-2-8z"/></svg>',
  heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9z"/></svg>',
  compass: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  comment: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  send: '<svg viewBox="0 0 24 24"><path d="M4 12l16-8-6 16-2-7z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
  download: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  share: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
};

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function openSheet(html) {
  const s = $('#sheet');
  s.innerHTML = `<div class="panel">${html}</div>`;
  s.hidden = false;
  s.onclick = e => { if (e.target === s) closeSheet(); };
  return $('.panel', s);
}
function closeSheet() { const s = $('#sheet'); s.hidden = true; s.innerHTML = ''; }

function askConfirm(text, okLabel = 'Löschen') {
  return new Promise(resolve => {
    const p = openSheet(`<h3>${esc(text)}</h3>
      <button class="btn danger block" data-ok>${esc(okLabel)}</button>
      <button class="btn ghost block" data-no>Abbrechen</button>`);
    $('[data-ok]', p).onclick = () => { closeSheet(); resolve(true); };
    $('[data-no]', p).onclick = () => { closeSheet(); resolve(false); };
  });
}

const fmtDate = d => d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtTime = d => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const fmtDateTime = d => new Date(d).toLocaleString('de-DE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
function fmtRange(a, b) {
  if (!a && !b) return '';
  if (a && !b) return `seit ${fmtDate(a)}`;
  if (!a) return `bis ${fmtDate(b)}`;
  return a === b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`;
}
function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
  if (s < 86400 * 7) return `vor ${Math.floor(s / 86400)} Tag${s >= 172800 ? 'en' : ''}`;
  return fmtDate(iso);
}
const toLocalInput = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const fromLocalInput = s => new Date(s).toISOString();
const today = () => new Date().toISOString().slice(0, 10);

function hue(str) { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
const placeholderBg = seed => `linear-gradient(135deg, hsl(${hue(seed)} 45% 32%), hsl(${(hue(seed) + 50) % 360} 50% 18%))`;
const bgStyle = (url, seed) => url ? `background-image:url('${url}')` : `background:${placeholderBg(seed)}`;

function avatar(p, cls = '') {
  const initial = esc((p?.display_name || '?').trim()[0]?.toUpperCase() || '?');
  return p?.avatar_url
    ? `<span class="avatar ${cls}" style="background-image:url('${p.avatar_url}')"></span>`
    : `<span class="avatar ${cls}">${initial}</span>`;
}

function placeLine(fp) {
  if (!fp.place_name && !fp.country_code) return '';
  return `📍 ${esc(fp.place_name || geo.countryName(fp.country_code))} ${geo.flag(fp.country_code)}`;
}

// ---------- Reise-Kategorien ----------
const CATEGORIES = [
  ['stadt', '🏙️', 'Städtereise'], ['roadtrip', '🚗', 'Roadtrip'], ['wandern', '🥾', 'Wandern'],
  ['strand', '🏖️', 'Strand & Meer'], ['camping', '🚐', 'Camping & Wohnmobil'], ['rad', '🚲', 'Radtour'],
  ['kreuzfahrt', '🛳️', 'Kreuzfahrt'], ['wochenende', '🧳', 'Wochenendtrip'], ['ausflug', '📍', 'Tagesausflug'],
  ['winter', '⛷️', 'Winterurlaub'], ['fern', '✈️', 'Fernreise'],
];
function catInfo(c) {
  if (!c) return null;
  const hit = CATEGORIES.find(x => x[0] === c);
  return hit ? { id: hit[0], emoji: hit[1], label: hit[2] } : { id: c, emoji: '✨', label: c };
}
const NO_CAT = '__ohne';
let catFilter = (() => { try { return localStorage.getItem('wegspur.catFilter') || ''; } catch { return ''; } })();
function setCatFilter(v) { catFilter = v; try { localStorage.setItem('wegspur.catFilter', v); } catch {} }
const tripMatches = t => !catFilter || (catFilter === NO_CAT ? !t.category : t.category === catFilter);

// Filterleiste: „Alle“ + nur die Kategorien, die tatsächlich vorkommen
function catBar(trips) {
  const counts = new Map(); let none = 0;
  trips.forEach(t => { if (t.category) counts.set(t.category, (counts.get(t.category) || 0) + 1); else none++; });
  if (!counts.size) { if (catFilter) setCatFilter(''); return ''; }
  if (catFilter && catFilter !== NO_CAT && !counts.has(catFilter)) setCatFilter('');
  if (catFilter === NO_CAT && !none) setCatFilter('');
  const order = [...counts.keys()].sort((a, b) => {
    const ia = CATEGORIES.findIndex(x => x[0] === a), ib = CATEGORIES.findIndex(x => x[0] === b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  const chip = (v, label, n) => `<button class="catchip ${catFilter === v ? 'on' : ''}" data-cat="${esc(v)}">${label}<small>${n}</small></button>`;
  return `<div class="catbar hscroll">${chip('', 'Alle', trips.length)}${order.map(c => { const i = catInfo(c); return chip(c, `${i.emoji} ${esc(i.label)}`, counts.get(c)); }).join('')}${none ? chip(NO_CAT, 'Ohne Kategorie', none) : ''}</div>`;
}
function bindCatBar() {
  $$('[data-cat]').forEach(b => b.onclick = () => { setCatFilter(b.dataset.cat); route(); });
  $$('.catbar').forEach(bar => { const on = $('.catchip.on', bar); if (on) bar.scrollLeft = Math.max(0, on.offsetLeft - bar.clientWidth / 2 + on.offsetWidth / 2); });
}

// ---------- Löschen (gemeinsam genutzt) ----------
async function confirmDeleteTrip(t, after = '#/start') {
  const n = (await store.listFootprints({ tripId: t.id })).length;
  if (!(await askConfirm(`„${t.title}“ löschen?${n ? ` Dabei werden auch ${n} Footprint${n === 1 ? '' : 's'} mit allen Fotos und die Route gelöscht.` : ''}`, 'Reise löschen'))) return false;
  if (tracker.state?.tripId === t.id) await tracker.stop();
  await store.deleteTrip(t.id);
  toast('Reise gelöscht');
  if (location.hash === after) route(); else location.replace(after);
  return true;
}
async function confirmDeleteFootprint(f, after) {
  if (!(await askConfirm(`Footprint „${f.title}“${f.photos?.length ? ` mit ${f.photos.length} Foto${f.photos.length === 1 ? '' : 's'}` : ''} löschen?`, 'Footprint löschen'))) return false;
  await store.deleteFootprint(f.id);
  toast('Footprint gelöscht');
  location.replace(after || `#/reise/${f.trip_id}`);
  return true;
}

// Lange auf eine Reise-Karte drücken → Menü (Öffnen, Bearbeiten, Löschen)
async function tripMenu(id) {
  const t = await store.getTrip(id); if (!t) return;
  const p = openSheet(`<h3>${esc(t.title)}</h3>
    <a class="btn ghost block" href="#/reise/${id}">Öffnen</a>
    ${canEdit(t) ? `<a class="btn ghost block" href="#/reise/${id}/bearbeiten">Bearbeiten</a>
    <button class="btn danger block" data-del>Reise löschen</button>` : ''}
    <button class="btn ghost block" data-no>Abbrechen</button>`);
  $$('a', p).forEach(a => a.onclick = closeSheet);
  $('[data-no]', p).onclick = closeSheet;
  $('[data-del]', p)?.addEventListener('click', () => { closeSheet(); confirmDeleteTrip(t, location.hash.split('?')[0] || '#/start'); });
}
(() => {
  let timer = null, fired = false, startXY = null;
  const card = e => e.target.closest?.('a.hcard.trip');
  view.addEventListener('pointerdown', e => {
    const c = card(e); if (!c) return;
    fired = false; startXY = [e.clientX, e.clientY];
    clearTimeout(timer);
    timer = setTimeout(() => { fired = true; navigator.vibrate?.(15); tripMenu(c.getAttribute('href').split('/').pop()); }, 550);
  });
  const cancel = e => { if (startXY && e?.type === 'pointermove' && Math.hypot(e.clientX - startXY[0], e.clientY - startXY[1]) < 10) return; clearTimeout(timer); };
  ['pointerup', 'pointercancel', 'pointerleave', 'pointermove'].forEach(ev => view.addEventListener(ev, cancel, true));
  view.addEventListener('scroll', cancel, true);
  view.addEventListener('contextmenu', e => { if (card(e)) e.preventDefault(); });
  view.addEventListener('click', e => { if (fired && card(e)) { e.preventDefault(); e.stopPropagation(); fired = false; } }, true);
})();

function tripCard(t) {
  const live = tracker.state?.tripId === t.id ? '<span class="tracker-live">● Tracker aktiv</span>' : '';
  const cat = catInfo(t.category);
  return `<a class="hcard trip" href="#/reise/${t.id}" style="${bgStyle(t.cover_url, t.id)}">
    ${cat ? `<span class="cat-badge" title="${esc(cat.label)}">${cat.emoji}</span>` : ''}${live}<div class="t">${esc(t.title)}</div><div class="s">${esc(fmtRange(t.start_date, t.end_date) || (t.owner?.display_name ?? ''))}</div></a>`;
}

function fpCard(fp, { showAuthor = SOCIAL || companions > 0 } = {}) {
  const ph = fp.photos?.[0];
  return `<article class="fp-card">
    ${showAuthor ? `<a class="fp-head" href="#/u/${fp.owner_id}">${avatar(fp.author)}<div class="who"><b>${esc(fp.author?.display_name)}</b><small>${esc(fp.trip_title)} · ${ago(fp.taken_at)}</small></div></a>` : ''}
    <a href="#/footprint/${fp.id}">
      ${ph ? `<div class="fp-photo" style="background-image:url('${ph.url}')"></div>` : ''}
      <div class="fp-body"><h3>${esc(fp.title)}</h3>
        <div class="meta"><span>${placeLine(fp)}</span><span>${fmtDate(fp.taken_at)}</span>${fp.photos?.length > 1 ? `<span>📷 ${fp.photos.length}</span>` : ''}</div>
        ${fp.body ? `<p class="clamp">${esc(fp.body)}</p>` : ''}
      </div>
    </a>
    ${SOCIAL ? `<div class="fp-actions">${likeBtn(fp)}${commentLink(fp)}</div>` : '<div style="height:10px"></div>'}
  </article>`;
}
const commentLink = fp => !SOCIAL ? '' : `<a class="like" href="#/footprint/${fp.id}?kommentare=1">${I.comment}<span>${fp.comment_count || ''}</span></a>`;
const likeBtn = fp => !SOCIAL ? '' : `<button class="like ${fp.liked ? 'on' : ''}" data-like="${fp.id}">${I.heart}<span>${fp.like_count || ''}</span></button>`;

const spinner = () => { view.innerHTML = '<div class="spinner"></div>'; };

function backBar(title, right = '') {
  return `<div class="topbar"><button class="iconbtn" data-back>${I.back}</button><div class="pagetitle">${esc(title)}</div>${right}</div>`;
}
function goBack(fallback = '#/start') { history.length > 1 ? history.back() : (location.hash = fallback); }

// Leaflet-Grundkarte
function baseMap(el, opts = {}) {
  const map = L.map(el, { zoomControl: false, attributionControl: true, ...opts });
  // Offline-Länderumrisse unter den Kacheln: Karte bleibt auch ohne Internet lesbar
  map.createPane('land').style.zIndex = 150;
  geo.getWorld().then(({ features }) => {
    if (!map._loaded && !map._container) return;
    L.geoJSON({ type: 'FeatureCollection', features }, {
      pane: 'land', interactive: false,
      style: { color: '#4a525d', weight: 0.8, fillColor: '#2c323a', fillOpacity: 1 },
    }).addTo(map);
  }).catch(() => {});
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19, attribution: 'Bilder © Esri',
  });
  const ctrl = opts.layers !== false ? L.control.layers({ Satellit: sat }, null, { position: 'bottomright' }).addTo(map) : null;
  const wantSat = !opts.forceVector && localStorage.getItem('wegspur.layer') === 'sat';
  if (wantSat) sat.addTo(map);
  // Vektorkarte (OpenFreeMap) wird nachgeladen; offline kommt sie aus dem Speicher
  import('./basemap.js').then(async bm => [bm, await bm.vectorLayer()]).then(([bm, vec]) => {
    if (!map._container || !map._loaded && !map._mapPane) return;
    vec.getAttribution = () => bm.ATTRIBUTION; // Pflicht-Hinweis für OpenFreeMap/OpenStreetMap
    ctrl?.addBaseLayer(vec, 'Karte');
    if (!wantSat) vec.addTo(map);
    map.on('baselayerchange', e => localStorage.setItem('wegspur.layer', e.layer === sat ? 'sat' : 'vector'));
  }).catch(e => console.warn('Vektorkarte nicht verfügbar', e));
  return map;
}
function photoPin(fp, cls = '', count = 0) {
  const ph = fp.photos?.[0]?.url;
  const size = cls === 'sm' ? 34 : 52;
  return L.divIcon({
    className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
    html: `<div class="pin ${cls}" style="${ph ? `background-image:url('${ph}')` : ''}">${ph ? '' : '📍'}${count > 1 ? `<span class="pin-num">${count}</span>` : ''}</div>`,
  });
}

// ---------------------------------------------------------------------
//  Router
// ---------------------------------------------------------------------
let navToken = 0;
let cleanups = [];

const routes = [
  [/^#\/start$/, viewStart, 'start'],
  [/^#\/ich$/, viewMe, 'ich'],
  [/^#\/profil$/, viewProfileEdit, 'ich'],
  [/^#\/statistik$/, viewStats, SOCIAL ? 'ich' : 'statistik'],
  [/^#\/u\/([\w-]+)\/statistik$/, viewStats, 'entdecken'],
  [/^#\/u\/([\w-]+)$/, viewUser, 'entdecken'],
  [/^#\/footprint\/neu$/, viewFpEdit, 'footprint'],
  [/^#\/footprint\/([\w-]+)\/bearbeiten$/, viewFpEdit, ''],
  [/^#\/footprint\/([\w-]+)$/, viewFp, ''],
  [/^#\/reise\/neu$/, viewTripEdit, ''],
  [/^#\/reise\/([\w-]+)\/bearbeiten$/, viewTripEdit, ''],
  [/^#\/reise\/([\w-]+)\/flyover$/, viewFlyover, ''],
  [/^#\/reise\/([\w-]+)$/, viewTrip, ''],
  [/^#\/karte$/, viewMap, 'karte'],
  [/^#\/offline$/, viewOffline, 'karte'],
  [/^#\/route$/, viewRoutePlan, 'karte'],
  [/^#\/navi\/([\w-]+)$/, viewNav, 'karte'],
  [/^#\/entdecken$/, viewDiscover, 'entdecken'],
  [/^#\/benachrichtigungen$/, viewNotifications, 'start'],
  [/^#\/abgleich$/, viewSync, 'ich'],
  [/^#\/login$/, viewLogin, ''],
];

async function route() {
  const token = ++navToken;
  cleanups.forEach(fn => { try { fn(); } catch {} });
  cleanups = [];
  closeSheet();

  const [path, qs] = (location.hash || '#/start').split('?');
  const query = new URLSearchParams(qs || '');

  if (!(await store.session())) { if (path !== '#/login') { location.replace('#/login'); return; } }
  else if (!me) me = await store.me();

  const hit = routes.find(([re]) => re.test(path));
  if (!hit) { location.replace('#/start'); return; }
  const [re, fn, tab] = hit;
  const params = path.match(re).slice(1);

  $$('#tabs a').forEach(a => a.classList.toggle('active', a.dataset.tab === tab));
  tabs.classList.toggle('hide', path === '#/login');
  view.classList.remove('full');
  window.scrollTo(0, 0);

  const ctx = { alive: () => token === navToken, query, onLeave: f => cleanups.push(f) };
  if (LOCAL) companions = (await store.listMembers()).length - 1;
  try { await fn(ctx, ...params); if (path !== '#/login' && SOCIAL) refreshBadge(); }
  catch (e) {
    console.error(e);
    if (ctx.alive()) view.innerHTML = `${backBar('Fehler')}<div class="empty"><div class="art">⚠️</div><h2>Da ging was schief</h2><p>${esc(e.message)}</p><a class="btn primary" href="#/start">Zur Startseite</a></div>`;
  }
}

// Globale Klicks (Like, Zurück)
view.addEventListener('click', async e => {
  const back = e.target.closest('[data-back]');
  if (back) { e.preventDefault(); goBack(); return; }
  const like = e.target.closest('[data-like]');
  if (like) {
    e.preventDefault();
    like.disabled = true;
    try {
      const r = await store.toggleLike(like.dataset.like);
      like.classList.toggle('on', r.liked);
      like.querySelector('span').textContent = r.count || '';
    } catch (err) { toast(err.message); }
    like.disabled = false;
  }
});

// ---------------------------------------------------------------------
//  Menü
// ---------------------------------------------------------------------
function openMenu() {
  const p = openSheet(`<h3>Menü</h3>
    <a class="btn ghost block" href="#/profil">Profil bearbeiten</a>
    ${LOCAL ? '<a class="btn ghost block" href="#/abgleich">Abgleich & Sicherung</a>' : '<button class="btn ghost block" data-export>Meine Daten exportieren (JSON)</button>'}
    <a class="btn ghost block" href="#/entdecken">Suchen</a>
    <button class="btn ghost block" data-install>App auf den Homescreen</button>
    <button class="btn ghost block" data-update>↻ Neueste Version laden</button>
    ${store.mode === 'cloud' ? '<button class="btn danger block" data-logout>Abmelden</button>' : ''}
    <p class="hint" style="text-align:center;margin-top:14px">${esc(CONFIG.APP_NAME)} · ${store.mode === 'cloud' ? 'Cloud-Version' : 'Offline – Daten auf diesem Gerät'}</p>`);
  p.addEventListener('click', async e => {
    if (e.target.closest('a')) closeSheet();
    if (e.target.closest('[data-export]')) {
      const data = await store.exportAll();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      a.download = `wegspur-export-${today()}.json`; a.click();
      closeSheet();
    }
    if (e.target.closest('[data-install]')) { closeSheet(); promptInstall(); }
    if (e.target.closest('[data-update]')) { closeSheet(); forceUpdate(); }
    if (e.target.closest('[data-logout]')) { await tracker.stop(); await store.signOut(); closeSheet(); location.hash = '#/login'; }
  });
}

// App-Dateien neu laden (Daten bleiben erhalten – die liegen in IndexedDB, nicht im Cache)
async function forceUpdate() {
  toast('Neueste Version wird geladen …');
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => !k.includes('tiles')).map(k => caches.delete(k)));
  } catch {}
  const url = new URL(location.href);
  url.searchParams.set('v', Date.now());
  location.replace(url.toString());
}

// ---------------------------------------------------------------------
//  Tracker-Steuerung
// ---------------------------------------------------------------------
async function toggleTracker(presetTripId) {
  if (tracker.state) {
    await tracker.stop();
    toast('Tracker gestoppt – Route gespeichert');
    route();
    return;
  }
  const trips = await editableTrips();
  if (!trips.length) { toast('Lege zuerst eine Reise an'); location.hash = '#/reise/neu'; return; }
  const p = openSheet(`<h3>GPS-Tracker starten</h3>
    <div class="field"><label>Route aufzeichnen für</label>
      <select class="input" id="trk-trip">${trips.map(t => `<option value="${t.id}" ${t.id === presetTripId ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></div>
    <label class="row" style="align-items:center;margin-bottom:6px"><span>Bildschirm wachhalten</span><input type="checkbox" id="trk-awake" ${tracker.wakeLockSupported ? 'checked' : 'disabled'} style="flex:none;width:22px;height:22px"></label>
    ${tracker.wakeLockSupported ? '' : `<p class="hint" style="margin-top:0">Dieses Gerät kann den Bildschirm nicht per App wachhalten. Stell die automatische Sperre ${isAndroid ? '(Einstellungen → Display → Bildschirm-Timeout)' : '(Einstellungen → Anzeige & Helligkeit → Automatische Sperre)'} für die Fahrt hoch.</p>`}
    <div class="card-pad trk-howto">
      <p><b>So klappt die Aufzeichnung</b></p>
      <ul>
        <li>${esc(CONFIG.APP_NAME)} geöffnet und im Vordergrund lassen, z. B. in der Handyhalterung. Web-Apps bekommen kein GPS, solange der Bildschirm gesperrt ist oder eine andere App läuft.</li>
        <li>Pausen erkennt die App: Die Lücke wird später gestrichelt gezeichnet.</li>
        ${isAndroid ? `<li>Standort für Chrome erlauben und „Genaue Position“ einschalten (Einstellungen → Standort).</li><li>Energiesparmodus aus – er drosselt das GPS.</li>`
          : `<li>Ortungsdienste → Safari-Websites: „Beim Verwenden der App“ und „Genauer Standort“ an.</li><li>Stromsparmodus möglichst aus.</li>`}
        <li>Funktioniert ohne Internet – die Punkte werden auf dem Gerät gespeichert.</li>
      </ul>
    </div>
    <button class="btn primary block" data-go>Aufzeichnung starten</button>
    <button class="btn ghost block" data-no>Abbrechen</button>`);
  $('[data-no]', p).onclick = closeSheet;
  $('[data-go]', p).onclick = async () => {
    const sel = $('#trk-trip', p);
    try { await geo.getPosition(); } catch (e) { toast(e.message); return; }
    tracker.start(sel.value, sel.selectedOptions[0].textContent, $('#trk-awake', p).checked);
    closeSheet(); toast('Tracker läuft'); route();
  };
}

// ---------------------------------------------------------------------
//  Ansicht: Login (nur Cloud-Modus)
// ---------------------------------------------------------------------
async function viewLogin(ctx) {
  if (await store.session()) { location.replace('#/start'); return; }
  view.innerHTML = `<div class="login">
    <div class="logo">${LOGO}<span>Weg<b>spur</b></span></div>
    <p>Reisetagebuch für Familie & Freunde.<br>Melde dich mit der E-Mail an, mit der du eingeladen wurdest.</p>
    <div id="step1"><div class="field"><input class="input" id="email" type="email" inputmode="email" autocomplete="email" placeholder="deine@email.de"></div>
      <button class="btn primary block" id="send">Code anfordern</button></div>
    <div id="step2" hidden><div class="field"><input class="input" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="Code aus der E-Mail" style="text-align:center;font-size:24px;letter-spacing:6px"></div>
      <button class="btn primary block" id="verify">Anmelden</button>
      <button class="btn ghost block" id="again" style="margin-top:8px">Andere E-Mail</button></div>
  </div>`;
  const email = $('#email');
  $('#send').onclick = async () => {
    if (!email.value.includes('@')) return toast('Bitte E-Mail eingeben');
    $('#send').disabled = true;
    try { await store.sendCode(email.value.trim()); $('#step1').hidden = true; $('#step2').hidden = false; $('#code').focus(); toast('Code wurde gesendet'); }
    catch (e) { toast(/not allowed|signups/i.test(e.message) ? 'Diese E-Mail ist nicht eingeladen' : e.message, 4000); }
    $('#send').disabled = false;
  };
  $('#verify').onclick = async () => {
    try { await store.verifyCode(email.value.trim(), $('#code').value.trim()); me = await store.me(); location.hash = '#/start'; }
    catch (e) { toast('Code ungültig oder abgelaufen'); }
  };
  $('#again').onclick = () => { $('#step1').hidden = false; $('#step2').hidden = true; };
}

// ---------------------------------------------------------------------
//  Ansicht: Start
// ---------------------------------------------------------------------
async function viewStart(ctx) {
  spinner();
  const [allTrips, allFeed] = await Promise.all([editableTrips(), store.listFootprints({ limit: 200 })]);
  if (!ctx.alive()) return;
  const ts = tracker.state;
  const bar = catBar(allTrips);
  const myTrips = allTrips.filter(tripMatches);
  const tripIds = new Set(myTrips.map(t => t.id));
  const feed = (catFilter ? allFeed.filter(f => tripIds.has(f.trip_id)) : allFeed).slice(0, 40);
  const catLabel = catFilter ? (catFilter === NO_CAT ? 'Ohne Kategorie' : catInfo(catFilter).label) : '';
  view.innerHTML = `
    <div class="topbar"><div class="logo">${LOGO}<span>Weg<b>spur</b></span></div>
      <div style="display:flex;gap:8px">${SOCIAL ? `<a class="iconbtn bell" href="#/benachrichtigungen" aria-label="Benachrichtigungen">${I.bell}<span class="badge" id="bell-badge" hidden></span></a>`
        : `<a class="iconbtn" href="#/entdecken" aria-label="Suchen">${I.search}</a>`}
      <button class="iconbtn" data-menu>${I.menu}</button></div></div>
    ${installBanner()}
    ${LOCAL ? syncBar() : ''}
    ${trackerPanel(ts)}
    <div class="section-title">Aktuelle & meine Reisen</div>
    ${bar}
    <div class="hscroll">
      <div class="hcard small">
        <div class="icon">${I.compass}</div><div>Tracker</div>
        ${ts ? `<div class="tracker-live" id="trk-info">${ts.points || 0} Punkte</div>` : ''}
        <button class="switch ${ts ? 'on' : ''}" data-tracker aria-label="Tracker"></button>
      </div>
      <a class="hcard" href="#/reise/neu"><div class="big">+</div><div>Neue Reise</div></a>
      ${myTrips.map(tripCard).join('')}
    </div>
    <div class="section-title">${SOCIAL ? 'Feed' : 'Tagebuch'}${catLabel ? ` <small>${esc(catLabel)}</small>` : ''}</div>
    ${feed.length ? feed.map(f => fpCard(f)).join('')
      : catFilter && allFeed.length ? `<div class="empty"><p>In „${esc(catLabel)}“ gibt es noch keine Footprints.</p></div>`
      : `<div class="empty"><div class="art">🧭</div><h2>Noch keine Footprints</h2><p>${SOCIAL ? 'Hier erscheinen die Reise-Momente von dir und deinem Kreis.' : 'Hier sammelt sich dein Reisetagebuch – Fotos, Gedanken und Orte, auch ohne Internet.'}</p><a class="btn primary" href="#/footprint/neu">+ Footprint posten</a>
        ${LOCAL && !allTrips.length ? '<p class="hint" style="margin-top:14px"><a href="#" data-seed style="color:var(--accent);font-weight:700">Beispieldaten laden</a> zum Ausprobieren</p>' : ''}</div>`}`;
  bindSyncBar(); bindCatBar();
  $('[data-menu]').onclick = openMenu;
  $('[data-tracker]').onclick = () => toggleTracker();
  $('[data-seed]')?.addEventListener('click', async e => { e.preventDefault(); toast('Beispieldaten werden erzeugt …'); await seedDemo(store, { social: SOCIAL }); route(); });
}

// ---------------------------------------------------------------------
//  Ansicht: Profil (Ich / anderes Mitglied)
// ---------------------------------------------------------------------
async function profileStats(trips, fps) {
  const countries = [...new Set(fps.map(f => f.country_code).filter(Boolean))];
  let km = 0;
  for (const t of trips) {
    const track = await store.getTrack(t.id);
    const pts = track.length > 1 ? track
      : fps.filter(f => f.trip_id === t.id && f.lat != null).sort((a, b) => a.taken_at.localeCompare(b.taken_at));
    km += geo.pathKm(pts);
  }
  return { countries, km };
}

async function renderProfile(ctx, profile, isMe) {
  spinner();
  const q = isMe && LOCAL ? {} : { ownerId: profile.id };
  const [trips, fps] = await Promise.all([store.listTrips(q), store.listFootprints(q)]);
  const { countries, km } = await profileStats(trips, fps);
  if (!ctx.alive()) return;
  view.innerHTML = `
    <div class="topbar">${isMe ? '<span></span>' : `<button class="iconbtn" data-back>${I.back}</button>`}${isMe ? `<button class="iconbtn" data-menu>${I.menu}</button>` : ''}</div>
    <div class="profile-head">${avatar(profile, 'xl')}<div><h1>${esc(profile.display_name)}</h1><small>Mitglied seit ${fmtDate(profile.created_at)}</small>
      ${profile.bio ? `<p style="margin:6px 0 0;color:#d8d6d0">${esc(profile.bio)}</p>` : ''}</div></div>
    <a class="stats" href="${isMe ? '#/statistik' : `#/u/${profile.id}/statistik`}">
      <div><b>${trips.length}</b><span>Reisen</span></div>
      <div><b>${countries.length}</b><span>Länder</span></div>
      <div><b>${fps.length}</b><span>Footprints</span></div>
      <div><b>${Math.round(km).toLocaleString('de-DE')}</b><span>km</span></div>
    </a>
    ${isMe ? `<div class="row" style="margin-bottom:8px;align-items:center"><a class="btn primary" href="#/reise/neu">+ Neue Reise</a><a class="btn" href="#/statistik">Statistiken</a><a class="iconbtn" href="#/profil" aria-label="Profil bearbeiten" style="flex:none">✎</a></div>
      ${LOCAL ? '<a class="btn ghost block" href="#/abgleich" style="margin-bottom:8px">⇅ Abgleich & Sicherung</a>' : ''}`
      : `<a class="btn block" href="#/u/${profile.id}/statistik" style="margin-bottom:8px">Statistiken</a>`}
    ${countries.length ? `<div class="section-title">Länder</div><div style="display:flex;flex-wrap:wrap;gap:8px">${countries.map(c => `<span class="chip">${geo.flag(c)} ${esc(geo.countryName(c))}</span>`).join('')}</div>` : ''}
    <div class="section-title">Reisen</div>
    ${catBar(trips)}
    ${trips.length ? (trips.some(tripMatches) ? `<div class="trip-grid">${trips.filter(tripMatches).map(tripCard).join('')}</div>` : '<div class="empty"><p>Keine Reisen in dieser Kategorie.</p></div>')
      : isMe ? `<div class="empty"><div class="art">🗺️</div><h2>Steht eine Reise an?</h2><p>Das ist dein Reiseprofil. Es ist noch leer. Leg jetzt los.</p><a class="btn primary" href="#/reise/neu">+ Neue Reise</a></div>`
      : `<div class="empty"><p>Noch keine sichtbaren Reisen.</p></div>`}`;
  $('[data-menu]')?.addEventListener('click', openMenu);
  bindCatBar();
}

async function viewMe(ctx) { me = await store.me(); await renderProfile(ctx, me, true); }
async function viewUser(ctx, id) {
  if (id === me.id) { location.replace('#/ich'); return; }
  const p = await store.getProfile(id);
  if (!p) throw new Error('Mitglied nicht gefunden');
  await renderProfile(ctx, p, false);
}

async function viewProfileEdit(ctx) {
  me = await store.me();
  let avatarBlob = null;
  view.innerHTML = `${backBar('Profil bearbeiten')}
    <div style="display:flex;justify-content:center;margin-bottom:18px"><label style="cursor:pointer;text-align:center">
      <span id="av">${avatar(me, 'xl')}</span><div class="hint">Foto ändern</div>
      <input type="file" accept="image/*" id="avfile" hidden></label></div>
    <div class="field"><label>Name</label><input class="input" id="name" value="${esc(me.display_name)}" maxlength="60"></div>
    <div class="field"><label>Über mich</label><textarea class="input" id="bio" maxlength="300" style="min-height:80px">${esc(me.bio || '')}</textarea></div>
    <button class="btn primary block" id="save">Speichern</button>`;
  $('#avfile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    avatarBlob = await geo.compressImage(f, 512, 0.85);
    $('#av').innerHTML = `<span class="avatar xl" style="background-image:url('${URL.createObjectURL(avatarBlob)}')"></span>`;
  };
  $('#save').onclick = async () => {
    const name = $('#name').value.trim(); if (!name) return toast('Name fehlt');
    $('#save').disabled = true;
    try { me = await store.updateProfile({ display_name: name, bio: $('#bio').value.trim() }, avatarBlob); toast('Gespeichert'); location.hash = '#/ich'; }
    catch (e) { toast(e.message); $('#save').disabled = false; }
  };
}

// ---------------------------------------------------------------------
//  Ansicht: Reise anlegen / bearbeiten
// ---------------------------------------------------------------------
async function viewTripEdit(ctx, id) {
  const t = id ? await store.getTrip(id) : { title: '', description: '', start_date: today(), end_date: '', visibility: 'kreis' };
  if (!t) throw new Error('Reise nicht gefunden');
  if (id && !canEdit(t)) throw new Error('Nur der Besitzer kann die Reise bearbeiten');
  let vis = t.visibility;
  let cat = t.category || '';
  const isCustom = cat && !CATEGORIES.some(c => c[0] === cat);
  view.innerHTML = `${backBar(id ? 'Reise bearbeiten' : 'Neue Reise')}
    <div class="field"><label>Titel</label><input class="input" id="title" value="${esc(t.title)}" placeholder="z. B. Roadtrip Skandinavien" maxlength="80"></div>
    <div class="field"><label>Art der Reise</label>
      <div class="catpick" id="catpick">
        ${CATEGORIES.map(([cid, e, l]) => `<button type="button" data-c="${cid}" class="${cat === cid ? 'on' : ''}">${e} ${l}</button>`).join('')}
        <button type="button" data-c="__eigene" class="${isCustom ? 'on' : ''}">✨ Eigene …</button>
      </div>
      <input class="input" id="catcustom" maxlength="30" placeholder="Eigene Kategorie, z. B. Familienbesuch" value="${isCustom ? esc(cat) : ''}" ${isCustom ? '' : 'hidden'} style="margin-top:8px">
      <div class="hint">Optional – damit kannst du deine Reisen auf der Startseite filtern.</div></div>
    <div class="field"><label>Beschreibung</label><textarea class="input" id="desc" placeholder="Worum geht's?" style="min-height:90px">${esc(t.description || '')}</textarea></div>
    <div class="row"><div class="field"><label>Start</label><input class="input" type="date" id="start" value="${esc(t.start_date || '')}"></div>
      <div class="field"><label>Ende (optional)</label><input class="input" type="date" id="end" value="${esc(t.end_date || '')}"></div></div>
    <div class="field" ${SOCIAL ? '' : 'hidden'}><label>Wer darf die Reise sehen?</label>
      <div class="seg" id="vis"><button data-v="kreis">👨‍👩‍👧 Mein Kreis</button><button data-v="privat">🔒 Nur ich</button></div>
      <div class="hint">„Mein Kreis“ = alle eingeladenen Familienmitglieder und Freunde.</div></div>
    <button class="btn primary block" id="save">${id ? 'Speichern' : 'Reise anlegen'}</button>
    ${id ? '<button class="btn danger block" id="del" style="margin-top:12px">🗑️ Reise löschen</button>' : ''}`;
  $('#catpick').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const v = b.dataset.c, wasOn = b.classList.contains('on');
    $$('#catpick button').forEach(x => x.classList.remove('on'));
    if (wasOn) { cat = ''; $('#catcustom').hidden = true; return; } // nochmal tippen = abwählen
    b.classList.add('on');
    if (v === '__eigene') { $('#catcustom').hidden = false; $('#catcustom').focus(); cat = $('#catcustom').value.trim(); }
    else { $('#catcustom').hidden = true; cat = v; }
  };
  $('#catcustom').oninput = e => { cat = e.target.value.trim(); };
  const setVis = v => { vis = v; $$('#vis button').forEach(b => b.classList.toggle('on', b.dataset.v === v)); };
  setVis(vis);
  $('#vis').onclick = e => { const b = e.target.closest('button'); if (b) setVis(b.dataset.v); };
  $('#save').onclick = async () => {
    const title = $('#title').value.trim(); if (!title) return toast('Bitte einen Titel eingeben');
    const start = $('#start').value, end = $('#end').value;
    if (start && end && end < start) return toast('Ende liegt vor dem Start');
    $('#save').disabled = true;
    try {
      const saved = await store.saveTrip({ id, title, category: cat || null, description: $('#desc').value.trim(), start_date: start, end_date: end, visibility: vis });
      location.replace(`#/reise/${saved.id}`);
    } catch (e) { toast(e.message); $('#save').disabled = false; }
  };
  $('#del')?.addEventListener('click', () => confirmDeleteTrip(t));
}

// ---------------------------------------------------------------------
//  Ansicht: Reise-Detail
// ---------------------------------------------------------------------
async function viewTrip(ctx, id) {
  spinner();
  const t = await store.getTrip(id);
  if (!t) throw new Error('Reise nicht gefunden oder nicht sichtbar');
  const [fps, track] = await Promise.all([store.listFootprints({ tripId: id }), store.getTrack(id)]);
  if (!ctx.alive()) return;
  const asc = [...fps].sort((a, b) => a.taken_at.localeCompare(b.taken_at));
  const geoFps = asc.filter(f => f.lat != null);
  const countries = [...new Set(fps.map(f => f.country_code).filter(Boolean))];
  const km = geo.pathKm(track.length > 1 ? track : geoFps);
  const first = t.start_date || asc[0]?.taken_at?.slice(0, 10);
  const last = t.end_date || (asc.length ? asc[asc.length - 1].taken_at.slice(0, 10) : first);
  const days = first ? Math.max(1, Math.round((Date.parse(last) - Date.parse(first)) / 86400000) + 1) : 0;
  const isOwner = canEdit(t);
  const live = tracker.state?.tripId === id;

  view.innerHTML = `
    <div class="cover" style="${bgStyle(t.cover_url, t.id)}"><div class="bar"><button class="iconbtn" data-back>${I.back}</button>
      ${isOwner ? `<button class="iconbtn" data-more>${I.dots}</button>` : ''}</div></div>
    <h1 class="trip-title">${esc(t.title)}</h1>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:6px">
      <a class="chip" href="#/u/${t.owner_id}">${avatar(t.owner, 'xs')} ${esc(t.owner?.display_name)}</a>
      ${t.category ? `<span class="chip">${catInfo(t.category).emoji} ${esc(catInfo(t.category).label)}</span>` : ''}
      ${t.start_date || t.end_date ? `<span class="chip">📅 ${esc(fmtRange(t.start_date, t.end_date))}</span>` : ''}
      ${SOCIAL ? `<span class="chip">${t.visibility === 'privat' ? '🔒 Privat' : '👨‍👩‍👧 Kreis'}</span>` : ''}
    </div>
    ${live ? trackerPanel(tracker.state) : ''}
    ${t.description ? `<p style="color:#d8d6d0;line-height:1.5;white-space:pre-line">${esc(t.description)}</p>` : ''}
    <div class="stats" style="margin-top:14px">
      <div><b>${fps.length}</b><span>Footprints</span></div><div><b>${countries.length}</b><span>Länder</span></div>
      <div><b>${Math.round(km).toLocaleString('de-DE')}</b><span>km</span></div><div><b>${days}</b><span>Tage</span></div>
    </div>
    ${isOwner ? `<div class="row"><a class="btn primary" href="#/footprint/neu?reise=${id}">+ Footprint</a>
      <button class="btn ${live ? 'danger' : ''}" data-track>${live ? 'Tracker stoppen' : 'Route tracken'}</button></div>` : ''}
    ${geoFps.length || track.length ? `<div class="tripmap" id="tripmap"></div><a class="btn ghost block" href="#/offline?reise=${id}" style="margin:-6px 0 6px">⤓ Karte dieser Reise offline speichern</a>` : ''}
    ${fps.length ? `<div class="section-title">Erinnerung teilen</div>
    <div class="share-grid">
      <button class="share-btn" data-mem="pdf"><span>📖</span><b>Reisebuch</b><small>PDF zum Drucken</small></button>
      <button class="share-btn" data-mem="html"><span>🌐</span><b>Webseite</b><small>eine Datei, offline</small></button>
      <a class="share-btn" href="#/reise/${id}/flyover"><span>🎬</span><b>Flyover</b><small>Video der Route</small></a>
    </div>` : ''}
    <div class="section-title">Verlauf</div>
    ${asc.length ? `<div class="timeline">${asc.map(f => `<div class="tl">${fpCard(f, { showAuthor: false })}</div>`).join('')}</div>`
      : `<div class="empty"><p>Noch keine Footprints auf dieser Reise.</p>${isOwner ? `<a class="btn primary" href="#/footprint/neu?reise=${id}">Ersten Footprint posten</a>` : ''}</div>`}
    ${isOwner ? `<div class="row manage-row"><a class="btn ghost" href="#/reise/${id}/bearbeiten">✎ Bearbeiten</a><button class="btn danger" data-deltrip>🗑️ Löschen</button></div>` : ''}`;
  $('[data-deltrip]')?.addEventListener('click', () => confirmDeleteTrip(t));

  $('[data-track]')?.addEventListener('click', async () => { await toggleTracker(id); });
  view.querySelectorAll('[data-mem]').forEach(btn => btn.onclick = () => exportMemory(btn.dataset.mem, id));
  $('[data-more]')?.addEventListener('click', () => {
    const p = openSheet(`<h3>${esc(t.title)}</h3>
      <a class="btn ghost block" href="#/reise/${id}/bearbeiten">Reise bearbeiten</a>
      ${SOCIAL ? '<button class="btn ghost block" data-share>Link teilen</button>' : ''}
      <button class="btn danger block" data-del>Reise löschen</button>`);
    $('a', p).onclick = closeSheet;
    if ($('[data-share]', p)) $('[data-share]', p).onclick = async () => {
      closeSheet();
      const url = location.href;
      if (navigator.share) navigator.share({ title: t.title, url }).catch(() => {});
      else { await navigator.clipboard?.writeText(url); toast('Link kopiert (nur für Mitglieder sichtbar)'); }
    };
    $('[data-del]', p).onclick = () => { closeSheet(); confirmDeleteTrip(t); };
  });

  const el = $('#tripmap');
  if (el) {
    const map = baseMap(el, { layers: false });
    ctx.onLeave(() => map.remove());
    const bounds = [];
    if (track.length > 1) {
      // In Abschnitte teilen: > 10 Min. ohne Punkt und > 1 km weiter = Pause (Bildschirm aus) → gestrichelt
      const segs = [[track[0]]], gaps = [];
      for (let i = 1; i < track.length; i++) {
        const dt = (Date.parse(track[i].recorded_at) - Date.parse(track[i - 1].recorded_at)) / 60000;
        if (dt > 10 && geo.distanceM(track[i - 1], track[i]) > 1000) { gaps.push([track[i - 1], track[i]]); segs.push([track[i]]); }
        else segs[segs.length - 1].push(track[i]);
      }
      segs.filter(sg => sg.length > 1).forEach(sg => L.polyline(sg.map(p => [p.lat, p.lng]), { color: '#4fc3b0', weight: 4, opacity: .9 }).addTo(map));
      gaps.forEach(([a, b]) => L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: '#a3a7ae', weight: 2.5, opacity: .8, dashArray: '4 8' }).addTo(map));
      bounds.push(...track.map(p => [p.lat, p.lng]));
    } else if (geoFps.length > 1) {
      L.polyline(geoFps.map(f => [f.lat, f.lng]), { color: '#ffb547', weight: 3, dashArray: '2 8', lineCap: 'round' }).addTo(map);
    }
    geoFps.forEach(f => {
      L.marker([f.lat, f.lng], { icon: photoPin(f, 'sm') }).addTo(map).on('click', () => { location.hash = `#/footprint/${f.id}`; });
      bounds.push([f.lat, f.lng]);
    });
    if (bounds.length === 1) map.setView(bounds[0], 11);
    else map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
  }
}

// ---------------------------------------------------------------------
//  Ansicht: Footprint-Detail
// ---------------------------------------------------------------------
async function viewFp(ctx, id) {
  spinner();
  const f = await store.getFootprint(id);
  if (!f) throw new Error('Footprint nicht gefunden');
  if (!ctx.alive()) return;
  const isOwner = canEdit(f);
  const bar = `<div class="bar"><button class="iconbtn" data-back>${I.back}</button>${isOwner ? `<button class="iconbtn" data-more>${I.dots}</button>` : ''}</div>`;
  view.innerHTML = `
    ${f.photos.length ? `<div class="gallery-wrap">${bar}<div class="gallery" id="gal">${f.photos.map(p => `<img src="${p.url}" alt="" loading="lazy">`).join('')}</div>
      ${f.photos.length > 1 ? `<span class="gcount" id="gcount">1 / ${f.photos.length}</span>` : ''}</div>`
      : backBar('', isOwner ? `<button class="iconbtn" data-more>${I.dots}</button>` : '')}
    <a class="fp-head" style="padding:14px 0 6px" href="#/u/${f.owner_id}">${avatar(f.author)}<div class="who"><b>${esc(f.author?.display_name)}</b><small>${fmtDateTime(f.taken_at)}</small></div></a>
    <h1 style="font-size:26px;margin:6px 0">${esc(f.title)}</h1>
    <div class="meta" style="margin-bottom:10px"><span>${placeLine(f)}</span><a href="#/reise/${f.trip_id}" style="color:var(--accent)">🧳 ${esc(f.trip_title)}</a></div>
    ${f.body ? `<p style="line-height:1.55;white-space:pre-line;color:#e4e2dc">${esc(f.body)}</p>` : ''}
    ${SOCIAL ? `<div class="fp-actions" style="padding:6px 0 10px">${likeBtn(f)}${commentLink(f)}</div>` : ''}
    ${f.lat != null ? `<div class="minimap" id="fpmap" style="margin-top:12px"></div>
      <a class="btn ghost block" style="margin-top:10px" href="#/route?to=${f.lat},${f.lng}&name=${encodeURIComponent(f.title || f.place_name || 'Footprint')}">🧭 Route hierher</a>` : ''}
    ${isOwner ? `<div class="row manage-row"><a class="btn ghost" href="#/footprint/${id}/bearbeiten">✎ Bearbeiten</a><button class="btn danger" data-delfp>🗑️ Löschen</button></div>` : ''}
    ${SOCIAL ? `<div class="section-title" id="kommentare">Kommentare <small id="ccount"></small></div>
    <div id="comments"><div class="spinner" style="margin:10px auto"></div></div>
    <form class="comment-form" id="cform">
      ${avatar(me)}
      <textarea class="input" id="ctext" rows="1" maxlength="2000" placeholder="Kommentar schreiben …" enterkeyhint="send"></textarea>
      <button class="iconbtn" type="submit" aria-label="Senden" style="background:var(--accent);color:var(--accent-ink)">${I.send}</button>
    </form>` : ''}`;
  if (SOCIAL) setupComments(ctx, f);
  $('[data-delfp]')?.addEventListener('click', () => confirmDeleteFootprint(f));

  const gal = $('#gal');
  if (gal && $('#gcount')) gal.addEventListener('scroll', () => { $('#gcount').textContent = `${Math.round(gal.scrollLeft / gal.clientWidth) + 1} / ${f.photos.length}`; }, { passive: true });

  $('[data-more]')?.addEventListener('click', () => {
    const p = openSheet(`<h3>Footprint</h3>
      <a class="btn ghost block" href="#/footprint/${id}/bearbeiten">Bearbeiten</a>
      <button class="btn danger block" data-del>Löschen</button>`);
    $('a', p).onclick = closeSheet;
    $('[data-del]', p).onclick = () => { closeSheet(); confirmDeleteFootprint(f); };
  });

  if (f.lat != null) {
    const map = baseMap($('#fpmap'), { layers: false, dragging: !L.Browser.mobile, scrollWheelZoom: false });
    ctx.onLeave(() => map.remove());
    map.setView([f.lat, f.lng], 11);
    L.marker([f.lat, f.lng], { icon: photoPin(f, 'sm') }).addTo(map);
  }
}

// ---------------------------------------------------------------------
//  Abgleich & Sicherung (Offline-Version) – wie bei Reiseatelier:
//  Datei im geteilten iCloud-Drive-Ordner speichern bzw. laden
// ---------------------------------------------------------------------
const SYNC_FILE = 'wegspur-abgleich.json';
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isAndroid = /Android/i.test(navigator.userAgent);
// Android/Chrome: Installations-Dialog merken, um ihn per Knopf anzubieten
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; if (me && (location.hash === '#/start' || !location.hash)) route(); });
window.addEventListener('appinstalled', () => { installPrompt = null; toast('Wegspur ist installiert'); });
async function promptInstall() {
  if (installPrompt) {
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch {}
    installPrompt = null; route();
    return true;
  }
  openSheet(`<h3>Als App installieren</h3>
    <p class="hint"><b>iPhone (Safari):</b> Teilen-Symbol → „Zum Home-Bildschirm“.</p>
    <p class="hint"><b>Android (Chrome):</b> Menü ⋮ → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.</p>
    <p class="hint">Installiert startet Wegspur wie eine normale App, auch offline, und das System behält die Daten dauerhaft.</p>
    <button class="btn primary block" data-close-sheet>Alles klar</button>`);
  $('[data-close-sheet]').onclick = closeSheet;
  return false;
}
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const inFrame = (() => { try { return window.top !== window; } catch { return true; } })();
const agoOrNever = iso => iso ? ago(iso) : 'noch nie';
const fmtSize = b => b > 1048576 ? `${(b / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;

function installBanner() {
  let dismissed = false; try { dismissed = sessionStorage.getItem('wegspur.installHint') === '1'; } catch {}
  if (!LOCAL || standalone() || inFrame || dismissed) return '';
  if (isIOS) return `<div class="banner" id="install-banner"><b>Wichtig:</b> Füge Wegspur über Teilen → „Zum Home-Bildschirm“ hinzu. In Safari darf das iPhone die Daten sonst nach einigen Tagen ohne Nutzung löschen.
    <button class="btn ghost" data-dismiss-install style="min-height:32px;padding:4px 12px;margin-top:8px;font-size:13px">Verstanden</button></div>`;
  if (isAndroid) return `<div class="banner" id="install-banner"><b>Tipp:</b> Installiere Wegspur als App. Dann startet sie offline wie eine normale App, und Android behält deine Daten dauerhaft.
    <div class="row" style="margin-top:8px"><button class="btn primary" data-do-install style="min-height:34px;padding:4px 12px;font-size:13px">Installieren</button><button class="btn ghost" data-dismiss-install style="min-height:34px;padding:4px 12px;font-size:13px">Später</button></div></div>`;
  return '';
}

function syncBar(force = false) {
  const st = store.sync.status(), dirty = store.sync.dirty();
  const used = companions > 0 || st.saved || st.loaded;
  if (!force && !used) {
    return '';
  }
  return `<div class="syncbar ${dirty ? 'dirty' : ''}" data-syncbar>
    <div class="st">${dirty ? '<b>Ungespeicherte Änderungen</b> · ' : ''}Abgleich: geladen <b>${agoOrNever(st.loaded)}</b> · gespeichert <b>${agoOrNever(st.saved)}</b></div>
    <div class="row"><button class="btn" data-sync="load">⤓ Laden</button><button class="btn ${dirty ? 'primary' : ''}" data-sync="save">⤒ Speichern</button></div>
  </div>`;
}

function bindSyncBar() {
  $('[data-do-install]')?.addEventListener('click', () => promptInstall());
  $('[data-dismiss-install]')?.addEventListener('click', () => { try { sessionStorage.setItem('wegspur.installHint', '1'); } catch {} $('#install-banner')?.remove(); });
}

// Datei an den Nutzer geben: iPhone/Android → Teilen-Menü („In Dateien sichern“), sonst Download
async function saveFile(filename, blob) {
  const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
  const mobile = isIOS || /Android/i.test(navigator.userAgent);
  if (mobile && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return true; }
    catch (e) {
      if (e?.name === 'AbortError') return false;
      if (e?.name === 'NotAllowedError') {
        // Vorbereitung hat zu lange gedauert – einmal erneut antippen lassen
        const go = await new Promise(resolve => {
          const pnl = openSheet(`<h3>Datei ist bereit</h3><p class="hint">„${esc(filename)}“ (${fmtSize(blob.size)}). Im Teilen-Menü speichern oder verschicken.</p>
            <button class="btn primary block" data-ok>Jetzt sichern</button><button class="btn ghost block" data-no>Abbrechen</button>`);
          $('[data-ok]', pnl).onclick = () => { closeSheet(); resolve(true); };
          $('[data-no]', pnl).onclick = () => { closeSheet(); resolve(false); };
        });
        if (!go) return false;
        try { await navigator.share({ files: [file], title: filename }); return true; }
        catch (e2) { if (e2?.name === 'AbortError') return false; }
      }
    }
  }
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'download';
}

let syncBusy = false;
async function syncSave(filename = SYNC_FILE) {
  if (syncBusy) return; syncBusy = true;
  try {
    toast('Datei wird erstellt …', 6000);
    const data = await store.sync.buildFile();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const ok = await saveFile(filename, blob);
    if (ok && filename === SYNC_FILE) {
      store.sync.markSaved();
      const where = ok === 'download'
        ? (isAndroid ? 'Sie liegt in „Downloads“ – jetzt in den geteilten Google-Drive-Ordner hochladen.' : 'Sie liegt in deinen Downloads – jetzt in den geteilten Ordner legen.')
        : 'In den geteilten Ordner legen und „Ersetzen“ wählen.';
      toast(`Abgleich-Datei erstellt (${data.footprints.length} Footprints, ${data.photos.length} Fotos, ${fmtSize(blob.size)}). ${where}`, 7000);
    } else if (ok) toast(ok === 'download' ? 'Sicherung in „Downloads“ gespeichert' : 'Sicherung erstellt');
  } catch (e) { toast('Speichern fehlgeschlagen: ' + e.message, 5000); }
  finally { syncBusy = false; refreshSyncBar(); }
}

function pickFile() {
  return new Promise(resolve => {
    const inp = document.createElement('input');
    inp.type = 'file'; // bewusst ohne Filter: Android/Google Drive graut .json sonst teils aus
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });
}
async function readJsonFile(file) {
  if (file.size > 500 * 1024 * 1024) throw new Error('Datei ist zu groß.');
  try { return JSON.parse(await file.text()); } catch { throw new Error('Datei ist beschädigt oder keine Wegspur-Datei.'); }
}

async function syncLoad() {
  if (syncBusy) return;
  const file = await pickFile(); if (!file) return;
  syncBusy = true;
  try {
    toast('Datei wird geprüft …');
    const pl = await store.sync.plan(await readJsonFile(file));
    if (!pl.anything) { toast('Alles schon auf dem gleichen Stand – nichts zu übernehmen.'); store.sync.markLoaded?.(); return; }
    const n = pl.n, pl2 = (k, a, b) => `${k} ${k === 1 ? a : b}`;
    const lines = [
      n.tripNew && pl2(n.tripNew, 'neue Reise', 'neue Reisen'), n.tripUpd && pl2(n.tripUpd, 'geänderte Reise', 'geänderte Reisen'), n.tripDel && pl2(n.tripDel, 'gelöschte Reise', 'gelöschte Reisen'),
      n.fpNew && pl2(n.fpNew, 'neuer Footprint', 'neue Footprints'), n.fpUpd && pl2(n.fpUpd, 'geänderter Footprint', 'geänderte Footprints'), n.fpDel && pl2(n.fpDel, 'gelöschter Footprint', 'gelöschte Footprints'),
      n.photoNew && pl2(n.photoNew, 'neues Foto', 'neue Fotos'), n.photoDel && pl2(n.photoDel, 'gelöschtes Foto', 'gelöschte Fotos'),
      n.trackNew && `${n.trackNew} Routenpunkte`, n.commentNew && pl2(n.commentNew, 'Kommentar', 'Kommentare'),
    ].filter(Boolean);
    const ok = await new Promise(resolve => {
      const pnl = openSheet(`<h3>Abgleich übernehmen?</h3>
        <p class="hint">Datei vom ${esc(fmtDateTime(pl.exportedAt))}${pl.fromName ? ` von <b>${esc(pl.fromName)}</b>` : ''}${pl.sameDevice ? ' (von diesem Gerät)' : ''}.</p>
        <ul class="planlist">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
        <p class="hint">Wurde derselbe Eintrag auf beiden Geräten geändert, gewinnt die neuere Änderung. Vorher wird automatisch eine Sicherheitskopie angelegt.</p>
        <button class="btn primary block" data-ok>Abgleichen</button><button class="btn ghost block" data-no>Abbrechen</button>`);
      $('[data-ok]', pnl).onclick = () => { closeSheet(); resolve(true); };
      $('[data-no]', pnl).onclick = () => { closeSheet(); resolve(false); };
    });
    if (!ok) return;
    toast('Abgleich läuft …', 6000);
    await store.sync.apply(pl);
    toast('Abgleich abgeschlossen – vorheriger Stand gesichert.');
    route();
  } catch (e) { toast('Abgleich fehlgeschlagen: ' + e.message, 5000); }
  finally { syncBusy = false; refreshSyncBar(); }
}

function refreshSyncBar() {
  const bar = $('[data-syncbar]');
  if (!bar) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = syncBar(bar.closest('#sync-status') !== null);
  if (tmp.firstElementChild) bar.replaceWith(tmp.firstElementChild);
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-sync]');
  if (!b) return;
  if (b.dataset.sync === 'save') syncSave();
  if (b.dataset.sync === 'load') syncLoad();
});
window.addEventListener('wegspur-sync', refreshSyncBar);

async function viewSync(ctx) {
  if (!LOCAL) { location.replace('#/ich'); return; }
  const [members, backups] = await Promise.all([store.listMembers(), store.sync.listBackups()]);
  if (!ctx.alive()) return;
  const others = members.filter(m => m.id !== me.id);
  view.innerHTML = `${backBar('Abgleich & Sicherung')}
    <div id="sync-status">${syncBar(true)}</div>
    ${inFrame ? '<div class="banner">In der Claude-Vorschau kann der Browser keine Dateien speichern. Auf der eigenen Seite (GitHub Pages) funktioniert es.</div>' : ''}

    <div class="section-title">Dein Name</div>
    <div class="row" style="align-items:center"><input class="input" id="myname" value="${esc(me.display_name)}" maxlength="60"><button class="btn" id="savename" style="flex:none">Speichern</button></div>
    <p class="hint">So sehen dich deine Mitreisenden bei deinen Footprints.</p>

    ${others.length ? `<div class="section-title">Mitreisende <small>${others.length}</small></div>
      ${others.map(m => `<a class="list-item" href="#/u/${m.id}">${avatar(m)}<span class="txt"><b>${esc(m.display_name)}</b><small>über den Abgleich verbunden</small></span></a>`).join('')}` : ''}

    <div class="section-title">So funktioniert der Abgleich</div>
    <div class="card-pad steps">
      ${isAndroid ? `
      <p><b>1. Einmalig:</b> In der Google-Drive-App einen Ordner „Wegspur“ anlegen → ⋮ → Teilen → Person hinzufügen als „Bearbeiter“.</p>
      <p><b>2. Bevor du etwas einträgst:</b> „Laden“ tippen → im Auswahlfenster links „Drive“ → Ordner „Wegspur“ → <code>${SYNC_FILE}</code>.</p>
      <p><b>3. Danach:</b> „Speichern“ tippen. Die Datei landet in „Downloads“ (oder im Teilen-Menü → „Drive“). In der Drive-App im Ordner „Wegspur“ die alte Datei löschen und die neue hochladen (+ → Hochladen).</p>`
      : `
      <p><b>1. Einmalig:</b> In der Dateien-App in iCloud Drive einen Ordner „Wegspur“ anlegen → lange drücken → Teilen → Person hinzufügen, Berechtigung „Kann Änderungen vornehmen“.</p>
      <p><b>2. Bevor du etwas einträgst:</b> „Laden“ tippen und <code>${SYNC_FILE}</code> aus dem Ordner wählen.</p>
      <p><b>3. Danach:</b> „Speichern“ tippen → „In Dateien sichern“ → Ordner „Wegspur“ → „Ersetzen“.</p>`}
      <p class="hint"><b>iPhone und Android gemischt?</b> Dann nehmt einen geteilten Google-Drive-Ordner – Google Drive erscheint auf dem iPhone auch in der Dateien-App (Google-Drive-App installieren).</p>
      <p class="hint">Neue Einträge von beiden Seiten werden zusammengeführt. Wurde derselbe Eintrag auf beiden Geräten geändert, gewinnt die neuere Änderung. Vor jedem Laden legt Wegspur eine Sicherheitskopie an. Ganz allein unterwegs? Dann ist die Datei einfach deine Sicherung.</p>
    </div>

    <div class="section-title">Sicherung</div>
    <div class="row"><button class="btn" id="backup">Sicherung speichern</button><button class="btn" id="restore">Wiederherstellen</button></div>
    <p class="hint">„Wiederherstellen“ ersetzt alle Daten auf diesem Gerät durch die gewählte Datei – praktisch für ein neues Handy. Zum Zusammenführen nimm „Laden“.</p>

    ${backups.length ? `<div class="section-title">Automatische Sicherheitskopien</div>
      ${backups.map(b => `<div class="list-item"><span class="thumb">🗂️</span><span class="txt"><b>${esc(fmtDateTime(b.created_at))}</b><small>${esc(b.reason)} · ${b.trips} Reisen · ${b.footprints} Footprints · ${fmtSize(b.size)}</small></span>
        <button class="btn ghost" data-restore-backup="${b.id}" style="flex:none;min-height:38px;padding:6px 12px;font-size:14px">Zurück</button></div>`).join('')}` : ''}

    <div class="section-title">Weiteres</div>
    <button class="btn ghost block" id="seed">Beispieldaten laden</button>
    <button class="btn danger block" id="wipe" style="margin-top:10px">Alle Daten auf diesem Gerät löschen</button>
    <p class="hint" style="margin-top:14px">Alles bleibt auf diesem Gerät, es gibt keinen Server. Karten, die du einmal angesehen hast, sind auch offline verfügbar.</p>`;

  $('#savename').onclick = async () => {
    const name = $('#myname').value.trim(); if (!name) return toast('Name fehlt');
    me = await store.updateProfile({ display_name: name, bio: me.bio || '' }); toast('Name gespeichert');
  };
  $('#backup').onclick = () => syncSave(`wegspur-sicherung-${today()}.json`);
  $('#restore').onclick = async () => {
    const file = await pickFile(); if (!file) return;
    try {
      const data = await readJsonFile(file);
      const trips = data.trips?.length ?? 0, fps = data.footprints?.length ?? 0;
      if (!(await askConfirm(`Alle Daten auf diesem Gerät durch die Sicherung ersetzen (${trips} Reisen, ${fps} Footprints)?`, 'Ersetzen'))) return;
      toast('Wird wiederhergestellt …', 6000);
      await store.sync.replaceAll(data); toast('Wiederhergestellt'); route();
    } catch (e) { toast(e.message, 5000); }
  };
  view.querySelectorAll('[data-restore-backup]').forEach(b => b.onclick = async () => {
    if (!(await askConfirm('Zu diesem Stand zurückkehren? Der aktuelle Stand wird vorher ebenfalls gesichert.', 'Zurückkehren'))) return;
    try { await store.sync.restoreBackup(b.dataset.restoreBackup); toast('Stand wiederhergestellt'); route(); } catch (e) { toast(e.message); }
  });
  $('#seed').onclick = async () => { toast('Beispieldaten werden erzeugt …'); await seedDemo(store, { social: SOCIAL }); toast('Beispieldaten geladen'); location.hash = '#/start'; };
  $('#wipe').onclick = async () => {
    if (!(await askConfirm('Wirklich alle Reisen, Footprints, Fotos und Routen auf diesem Gerät löschen? (Eine Sicherheitskopie bleibt hier erhalten.)'))) return;
    await tracker.stop(); await store.sync.wipe(); toast('Alle Daten gelöscht'); location.hash = '#/start';
  };
}

// ---------------------------------------------------------------------
//  Erinnerungen: Reisebuch (PDF), Webseite, Flyover-Video
// ---------------------------------------------------------------------
function progressSheet(title) {
  const p = openSheet(`<h3>${esc(title)}</h3><div class="pbar"><i style="width:0%"></i></div><p class="hint" data-ptext>Wird vorbereitet …</p>`);
  $('#sheet').onclick = null; // nicht versehentlich schließen
  return {
    set(v, text) { $('.pbar i', p).style.width = `${Math.round(v * 100)}%`; if (text) $('[data-ptext]', p).textContent = text; },
    done() { closeSheet(); },
  };
}

let memBusy = false;
async function exportMemory(kind, tripId) {
  if (memBusy) return; memBusy = true;
  const ui = progressSheet(kind === 'pdf' ? 'Reisebuch wird erstellt' : 'Webseite wird erstellt');
  try {
    const exp = await import('./export.js');
    const res = kind === 'pdf' ? await exp.buildPdf(store, tripId, (v, t) => ui.set(v, t)) : await exp.buildHtml(store, tripId, (v, t) => ui.set(v, t));
    ui.done();
    const ok = await saveFile(res.filename, res.blob);
    if (ok) toast(kind === 'pdf' ? `Reisebuch erstellt (${res.pages} Seiten, ${fmtSize(res.blob.size)})` : `Webseite erstellt (${fmtSize(res.blob.size)}) – öffnet sich in jedem Browser, auch offline`, 5000);
  } catch (e) { console.error(e); ui.done(); toast('Erstellen fehlgeschlagen: ' + e.message, 5000); }
  finally { memBusy = false; }
}

async function viewFlyover(ctx, tripId) {
  const t = await store.getTrip(tripId);
  if (!t) throw new Error('Reise nicht gefunden');
  let landscape = false, fly = null, video = null, wake = null, recording = false, ownMusic = null;
  const supported = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
  const expMod = await import('./export.js');
  if (!ctx.alive()) return;
  view.innerHTML = `${backBar('Flyover-Video')}
    <p class="hint" style="margin-top:-8px">${esc(t.title)} – eine Kamerafahrt entlang deiner Route mit Fotos und Stationen.</p>
    <div class="seg" id="fmt" style="margin-bottom:12px"><button data-f="p" class="on">📱 Hochformat</button><button data-f="l">🖥️ Querformat</button></div>
    <div class="field" style="margin-bottom:10px"><label>Musik</label>
      <select class="input" id="music">
        <option value="auto">🎲 Automatisch – jedes Video ein anderes Stück</option>
        ${expMod.MUSIC.map(m => `<option value="${m.id}">♪ ${esc(m.title)} – ${esc(m.mood)}</option>`).join('')}
        <option value="own">📁 Eigene Datei …</option>
        <option value="none">Keine Musik</option>
      </select>
      <input type="file" accept="audio/*" id="ownfile" hidden>
      <label class="row" style="align-items:center;margin-top:8px"><span>Soundeffekte (Flug-Rauschen & Glöckchen an den Stationen)</span><input type="checkbox" id="sfx" checked style="flex:none;width:22px;height:22px"></label>
    </div>
    <div class="fly-stage" id="stage"><canvas id="fly"></canvas><div class="fly-wait" id="wait"><div class="spinner" style="margin:0 auto 10px"></div><span id="waittext">Wird vorbereitet …</span></div></div>
    <div class="pbar" id="fpbar" hidden><i style="width:0%"></i></div>
    <div class="row" style="margin-top:12px"><button class="btn" id="preview" disabled>▶ Vorschau</button><button class="btn primary" id="record" disabled>🎬 Video erstellen</button></div>
    <div id="result"></div>
    <details class="credits"><summary>Musik-Quellen (CC0, frei verwendbar)</summary>
      <ul>${expMod.MUSIC.map(m => `<li>„${esc(m.title)}“ von ${esc(m.artist)}</li>`).join('')}</ul>
      <p class="hint">Alle Stücke sind gemeinfrei (CC0) und stammen von OpenGameArt.org – du darfst die Videos frei teilen. Bei eigener Musik gelten deren Rechte.</p>
    </details>
    <p class="hint" id="flyhint">${supported ? 'Das Video wird in Echtzeit aufgenommen. Lass den Bildschirm währenddessen an und wechsle nicht die App.' : 'Dieser Browser kann keine Videos aufnehmen – die Vorschau funktioniert trotzdem.'}</p>`;
  const canvas = $('#fly');

  async function prepare() {
    fly?.stop(); fly = null;
    $('#wait').hidden = false; $('#preview').disabled = $('#record').disabled = true;
    $('#stage').classList.toggle('land', landscape);
    try {
      fly = await createFly(canvas, landscape, (v, txt) => { if (ctx.alive()) $('#waittext').textContent = `${txt} ${Math.round(v * 100)} %`; });
      if (!ctx.alive()) return;
      $('#wait').hidden = true; $('#preview').disabled = false; $('#record').disabled = !supported;
      $('#flyhint').textContent = `${Math.round(fly.duration)} Sekunden · ${fly.stops} Stationen · ${fly.photosShown} Fotos${fly.fullMoments ? ` (${fly.fullMoments}× bildfüllend)` : ''} · ${fly.usedTiles ? 'mit Kartenbild' : 'Offline-Karte (Länderumrisse)'}. ` + (supported ? 'Das Video wird in Echtzeit aufgenommen – Bildschirm anlassen und nicht die App wechseln.' : 'Dieser Browser kann keine Videos aufnehmen.');
    } catch (e) {
      $('#wait').innerHTML = `<p style="padding:20px;text-align:center">${esc(e.message)}</p>`;
    }
  }
  async function createFly(cv, land, onP) {
    return expMod.createFlyover(store, tripId, cv, { landscape: land, onProgress: onP });
  }
  // Musik für diesen Durchlauf bestimmen und laden
  async function resolveAudio() {
    const sel = $('#music').value, sfx = $('#sfx').checked;
    if (sel === 'none') return sfx ? { buffer: null, sfx, credit: '', label: 'ohne Musik' } : null;
    if (sel === 'own') {
      if (!ownMusic) return sfx ? { buffer: null, sfx, credit: '', label: 'ohne Musik' } : null;
      return { buffer: await expMod.loadAudio(ownMusic), sfx, credit: '', label: ownMusic.name };
    }
    const m = sel === 'auto' ? expMod.autoMusic() : expMod.MUSIC.find(x => x.id === sel);
    return { buffer: await expMod.loadAudio(expMod.musicUrl(m.id)), sfx, credit: `Musik: ${m.title} – ${m.artist} (CC0)`, label: `„${m.title}“ von ${m.artist}` };
  }
  $('#music').onchange = () => { if ($('#music').value === 'own') $('#ownfile').click(); };
  $('#ownfile').onchange = e => {
    ownMusic = e.target.files[0] || null;
    const opt = $('#music option[value="own"]');
    opt.textContent = ownMusic ? `📁 ${ownMusic.name}` : '📁 Eigene Datei …';
    if (!ownMusic) $('#music').value = 'auto';
  };
  const lockOn = async () => { try { wake = await navigator.wakeLock?.request('screen'); } catch {} };
  const lockOff = () => { try { wake?.release(); } catch {} wake = null; };

  $('#fmt').onclick = e => {
    const b = e.target.closest('button'); if (!b || recording) return;
    landscape = b.dataset.f === 'l';
    $$('#fmt button').forEach(x => x.classList.toggle('on', x === b));
    prepare();
  };
  $('#preview').onclick = async () => {
    if (!fly) return;
    expMod.audioContext(); // Ton freischalten – muss direkt im Fingertipp passieren
    $('#preview').disabled = $('#record').disabled = true;
    $('#fpbar').hidden = false;
    let audio = null;
    try { audio = await resolveAudio(); } catch (e) { toast(e.message); }
    if (audio?.label) toast(`Vorschau mit ${audio.label}`, 2500);
    await fly.play({ audio, onTick: v => { $('#fpbar i').style.width = `${v * 100}%`; } }).catch(() => {});
    if (!ctx.alive()) return;
    $('#fpbar').hidden = true; $('#preview').disabled = false; $('#record').disabled = !supported;
  };
  $('#record').onclick = async () => {
    if (!fly) return;
    expMod.audioContext(); // Ton freischalten – muss direkt im Fingertipp passieren
    recording = true; $('#preview').disabled = $('#record').disabled = true; $('#result').innerHTML = '';
    $('#fpbar').hidden = false; await lockOn();
    let audio = null;
    try {
      try { audio = await resolveAudio(); } catch (e) { toast(e.message + ' – Video wird ohne Musik erstellt.', 4000); audio = { buffer: null, sfx: $('#sfx').checked, credit: '' }; }
      toast(`Aufnahme läuft${audio?.label ? ` mit ${audio.label}` : ''} – Bildschirm anlassen …`, 4500);
      const res = await fly.play({ record: true, audio, onTick: v => { $('#fpbar i').style.width = `${v * 100}%`; } });
      if (!ctx.alive() || !res) return;
      if (video) URL.revokeObjectURL(video);
      video = URL.createObjectURL(res.blob);
      const name = `flyover-${expMod.slug(t.title)}.${res.ext}`;
      $('#result').innerHTML = `<div class="section-title">Dein Video</div>
        <video src="${video}" controls playsinline class="fly-video ${landscape ? 'land' : ''}"></video>
        <button class="btn primary block" id="savevid" style="margin-top:10px">Video speichern / teilen</button>
        <p class="hint">${esc(res.ext.toUpperCase())} · ${fmtSize(res.blob.size)}${audio?.label ? ` · Musik: ${esc(audio.label)}` : ' · ohne Musik'}${res.ext === 'webm' ? ' · WebM spielt Android ab; für WhatsApp/iPhone ggf. in MP4 umwandeln.' : ''}</p>`;
      $('#savevid').onclick = async () => {
        const ok = await saveFile(name, res.blob);
        if (ok === 'download') toast('Video in „Downloads“ gespeichert');
      };
    } catch (e) { toast('Aufnahme fehlgeschlagen: ' + e.message, 5000); }
    finally {
      recording = false; lockOff();
      if (ctx.alive()) { $('#fpbar').hidden = true; $('#preview').disabled = false; $('#record').disabled = !supported; }
    }
  };
  ctx.onLeave(() => { fly?.stop(); lockOff(); if (video) setTimeout(() => URL.revokeObjectURL(video), 1000); });
  prepare();
}

// ---------------------------------------------------------------------
//  Statistiken
// ---------------------------------------------------------------------
const CONTINENTS = { EU: 'Europa', AS: 'Asien', AF: 'Afrika', NA: 'Nordamerika', SA: 'Südamerika', OC: 'Ozeanien', AN: 'Antarktis' };

function tripDays(t, fps) {
  const own = fps.filter(f => f.trip_id === t.id).map(f => f.taken_at.slice(0, 10)).sort();
  const a = t.start_date || own[0];
  if (!a) return 0;
  let b = t.end_date || own[own.length - 1] || a;
  if (!t.end_date && t.start_date && t.start_date <= today() && own.length && own[own.length - 1] < today()) b = own[own.length - 1];
  return Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1);
}

function worldMapSvg(TOPO, COUNTRIES, visitedCc, points) {
  const W = 960, H = 500;
  const proj = d3.geoNaturalEarth1().fitExtent([[4, 4], [W - 4, H - 4]], { type: 'Sphere' });
  const path = d3.geoPath(proj);
  const visitedNum = new Set([...visitedCc].map(cc => COUNTRIES[cc]?.[0]).filter(Boolean));
  const feats = topojson.feature(TOPO, TOPO.objects.countries).features;
  const drawn = new Set();
  const shapes = feats.map(f => {
    const v = visitedNum.has(f.id);
    if (v) drawn.add(f.id);
    return `<path d="${path(f)}" class="c${v ? ' v' : ''}"><title>${esc(f.properties.name)}</title></path>`;
  }).join('');
  // Kleine Länder ohne Umriss in 1:110m als Punkt
  const small = [...visitedCc].filter(cc => COUNTRIES[cc] && !drawn.has(COUNTRIES[cc][0])).map(cc => {
    const [x, y] = proj([COUNTRIES[cc][4], COUNTRIES[cc][3]]);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" class="v"><title>${esc(geo.countryName(cc))}</title></circle>`;
  }).join('');
  const dots = points.map(p => { const xy = proj([p.lng, p.lat]); return xy ? `<circle cx="${xy[0].toFixed(1)}" cy="${xy[1].toFixed(1)}" r="2.6" class="fp"/>` : ''; }).join('');
  return `<svg class="worldmap" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weltkarte der besuchten Länder">
    <path d="${path({ type: 'Sphere' })}" class="sphere"/><path d="${path(d3.geoGraticule10())}" class="grat"/>
    ${shapes}${small}${dots}</svg>`;
}

async function viewStats(ctx, userId) {
  spinner();
  const profile = userId ? await store.getProfile(userId) : me;
  if (!profile) throw new Error('Mitglied nicht gefunden');
  const isMe = profile.id === me.id;
  const [{ TOPO, COUNTRIES }, trips, fps] = await Promise.all([
    import('./world-data.js'), store.listTrips(isMe && LOCAL ? {} : { ownerId: profile.id }), store.listFootprints(isMe && LOCAL ? {} : { ownerId: profile.id }),
  ]);
  const tracks = {};
  for (const t of trips) tracks[t.id] = await store.getTrack(t.id);
  if (!ctx.alive()) return;

  // --- Kennzahlen ---
  const geoFps = fps.filter(f => f.lat != null);
  const ccs = [...new Set(fps.map(f => f.country_code).filter(cc => cc && COUNTRIES[cc]))];
  const unVisited = ccs.filter(cc => COUNTRIES[cc][2]).length;
  const pct = unVisited / 193 * 100;
  const kmByYear = {}, fpByYear = {}, tripsByYear = {};
  let km = 0;
  for (const t of trips) {
    const tr = tracks[t.id];
    const pts = tr.length > 1 ? tr.map(p => ({ ...p, at: p.recorded_at }))
      : geoFps.filter(f => f.trip_id === t.id).sort((a, b) => a.taken_at.localeCompare(b.taken_at)).map(f => ({ lat: f.lat, lng: f.lng, at: f.taken_at }));
    for (let i = 1; i < pts.length; i++) {
      const d = geo.distanceM(pts[i - 1], pts[i]) / 1000;
      km += d;
      const y = pts[i].at.slice(0, 4);
      kmByYear[y] = (kmByYear[y] || 0) + d;
    }
    const ty = (t.start_date || t.created_at).slice(0, 4);
    tripsByYear[ty] = (tripsByYear[ty] || 0) + 1;
  }
  fps.forEach(f => { const y = f.taken_at.slice(0, 4); fpByYear[y] = (fpByYear[y] || 0) + 1; });
  const days = trips.reduce((s, t) => s + tripDays(t, fps), 0);
  const photos = fps.reduce((s, f) => s + (f.photos?.length || 0), 0);
  const likes = fps.reduce((s, f) => s + (f.like_count || 0), 0);
  const places = new Set(fps.map(f => (f.place_name || '').trim().toLowerCase()).filter(Boolean)).size;
  const earth = km / 40075;
  const nf = n => Math.round(n).toLocaleString('de-DE');

  // --- Kontinente ---
  const contTotal = {}, contVisited = {};
  Object.values(COUNTRIES).forEach(c => { if (c[2]) contTotal[c[1]] = (contTotal[c[1]] || 0) + 1; });
  ccs.forEach(cc => { const k = COUNTRIES[cc][1]; contVisited[k] = (contVisited[k] || 0) + 1; });
  const contRows = Object.entries(CONTINENTS).filter(([k]) => k !== 'AN' || contVisited.AN).map(([k, name]) => {
    const v = contVisited[k] || 0, tot = contTotal[k] || 1;
    return `<div class="bar-row ${v ? '' : 'off'}"><span>${name}</span><div class="meter"><i style="width:${Math.min(100, v / tot * 100)}%"></i></div><b>${v}<small> / ${k === 'AN' ? '–' : tot}</small></b></div>`;
  }).join('');

  // --- Reisearten ---
  const catCount = {};
  trips.forEach(t => { if (t.category) catCount[t.category] = (catCount[t.category] || 0) + 1; });
  const catMax = Math.max(1, ...Object.values(catCount));
  const catRows = Object.entries(catCount).sort((a, b) => b[1] - a[1]).map(([c, n]) => {
    const i = catInfo(c);
    return `<div class="bar-row"><span>${i.emoji} ${esc(i.label)}</span><div class="meter"><i style="width:${n / catMax * 100}%"></i></div><b>${n}</b></div>`;
  }).join('');

  // --- Jahre ---
  const years = [...new Set([...Object.keys(fpByYear), ...Object.keys(kmByYear), ...Object.keys(tripsByYear)])].sort().reverse();
  const maxKm = Math.max(1, ...Object.values(kmByYear));
  const yearRows = years.map(y => `<div class="year">
    <div class="yh"><b>${y}</b><span>${tripsByYear[y] || 0} Reisen · ${fpByYear[y] || 0} Footprints</span></div>
    <div class="meter"><i style="width:${(kmByYear[y] || 0) / maxKm * 100}%"></i></div><small>${nf(kmByYear[y] || 0)} km</small></div>`).join('');

  // --- Extrempunkte ---
  const ext = geoFps.length ? [
    ['Nördlichster', geoFps.reduce((a, b) => b.lat > a.lat ? b : a), '⬆️'],
    ['Südlichster', geoFps.reduce((a, b) => b.lat < a.lat ? b : a), '⬇️'],
    ['Westlichster', geoFps.reduce((a, b) => b.lng < a.lng ? b : a), '⬅️'],
    ['Östlichster', geoFps.reduce((a, b) => b.lng > a.lng ? b : a), '➡️'],
  ] : [];

  // --- Länderliste ---
  const byCc = {};
  fps.forEach(f => {
    if (!f.country_code) return;
    const e = byCc[f.country_code] ||= { n: 0, first: f.taken_at, trips: new Set() };
    e.n++; e.trips.add(f.trip_id);
    if (f.taken_at < e.first) e.first = f.taken_at;
  });
  const countryRows = Object.entries(byCc).sort((a, b) => a[1].first.localeCompare(b[1].first)).map(([cc, e]) => `
    <div class="list-item"><span class="thumb" style="font-size:30px">${geo.flag(cc)}</span>
      <span class="txt"><b>${esc(geo.countryName(cc))}</b><small>${e.n} Footprint${e.n === 1 ? '' : 's'} · ${e.trips.size} Reise${e.trips.size === 1 ? '' : 'n'} · seit ${fmtDate(e.first)}</small></span></div>`).join('');

  view.innerHTML = `${backBar(isMe ? 'Meine Statistiken' : `Statistiken · ${profile.display_name}`)}
    <div class="stat-hero">
      ${worldMapSvg(TOPO, COUNTRIES, new Set(ccs), geoFps)}
      <div class="hero-nums"><div><b>${ccs.length}</b><span>Länder</span></div><div><b>${pct.toLocaleString('de-DE', { maximumFractionDigits: 1 })} %</b><span>der Welt</span></div><div><b>${Object.keys(contVisited).length}</b><span>Kontinente</span></div></div>
    </div>
    ${!fps.length ? `<div class="empty" style="margin-top:16px"><p>${isMe ? 'Sobald du Footprints postest, füllt sich hier deine Weltkarte.' : 'Noch keine sichtbaren Footprints.'}</p>${isMe ? '<a class="btn primary" href="#/footprint/neu">+ Footprint posten</a>' : ''}</div>` : ''}
    <div class="kpis">
      <div><b>${nf(km)}</b><span>Kilometer</span></div>
      <div><b>${earth >= 0.1 ? earth.toLocaleString('de-DE', { maximumFractionDigits: 1 }) + '×' : '–'}</b><span>um die Erde</span></div>
      <div><b>${days}</b><span>Reisetage</span></div>
      <div><b>${trips.length}</b><span>Reisen</span></div>
      <div><b>${fps.length}</b><span>Footprints</span></div>
      <div><b>${photos}</b><span>Fotos</span></div>
      <div><b>${places}</b><span>Orte</span></div>
      ${SOCIAL ? `<div><b>${likes}</b><span>Likes erhalten</span></div>` : `<div><b>${trips.reduce((m, t) => Math.max(m, tripDays(t, fps)), 0)}</b><span>Tage längste Reise</span></div>`}
    </div>
    <div class="section-title">Kontinente</div><div class="card-pad">${contRows}</div>
    ${catRows ? `<div class="section-title">Reisearten</div><div class="card-pad">${catRows}</div>` : ''}
    ${years.length ? `<div class="section-title">Jahr für Jahr</div><div class="card-pad">${yearRows}</div>` : ''}
    ${ext.length ? `<div class="section-title">Extreme</div><div class="ext">${ext.map(([l, f, ic]) => `<a href="#/footprint/${f.id}"><span>${ic} ${l}</span><b>${esc(f.place_name || f.title)} ${geo.flag(f.country_code)}</b><small>${l === 'Nördlichster' || l === 'Südlichster' ? `${Math.abs(f.lat).toFixed(2)}° ${f.lat >= 0 ? 'N' : 'S'}` : `${Math.abs(f.lng).toFixed(2)}° ${f.lng >= 0 ? 'O' : 'W'}`}</small></a>`).join('')}</div>` : ''}
    ${countryRows ? `<div class="section-title">Länder <small>${ccs.length}</small></div>${countryRows}` : ''}`;
}

// ---------------------------------------------------------------------
//  Kommentare
// ---------------------------------------------------------------------
function commentHtml(c, fp) {
  const canDelete = c.user_id === me.id || fp.owner_id === me.id;
  return `<div class="comment" data-cid="${c.id}">
    <a href="#/u/${c.user_id}">${avatar(c.author)}</a>
    <div class="cbody"><div><a href="#/u/${c.user_id}"><b>${esc(c.author?.display_name)}</b></a> <small>${ago(c.created_at)}</small></div>
      <p>${esc(c.body)}</p></div>
    ${canDelete ? `<button class="cdel" data-cdel="${c.id}" aria-label="Kommentar löschen">✕</button>` : ''}
  </div>`;
}

async function setupComments(ctx, fp) {
  const box = $('#comments'), form = $('#cform'), ta = $('#ctext');
  let list = [];
  const paint = () => {
    $('#ccount').textContent = list.length ? String(list.length) : '';
    const cnt = $(`.fp-actions a[href^="#/footprint/${fp.id}"] span`); if (cnt) cnt.textContent = list.length || '';
    box.innerHTML = list.length ? list.map(c => commentHtml(c, fp)).join('')
      : '<p class="hint" style="margin:0 0 10px">Noch keine Kommentare. Schreib den ersten!</p>';
  };
  try { list = await store.listComments(fp.id); } catch (e) { box.innerHTML = `<p class="hint">${esc(e.message)}</p>`; return; }
  if (!ctx.alive()) return;
  paint();
  if (ctx.query.get('kommentare')) $('#kommentare').scrollIntoView({ behavior: 'smooth', block: 'start' });

  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 160) + 'px'; });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !L.Browser.mobile) { e.preventDefault(); form.requestSubmit(); } });
  form.onsubmit = async e => {
    e.preventDefault();
    const body = ta.value.trim(); if (!body) return;
    const btn = $('button', form); btn.disabled = true;
    try {
      list.push(await store.addComment(fp.id, body));
      ta.value = ''; ta.style.height = 'auto'; paint();
      box.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (err) { toast(err.message); }
    btn.disabled = false;
  };
  box.onclick = async e => {
    const b = e.target.closest('[data-cdel]'); if (!b) return;
    if (!(await askConfirm('Kommentar löschen?'))) return;
    try { await store.deleteComment(b.dataset.cdel); list = list.filter(c => c.id !== b.dataset.cdel); paint(); }
    catch (err) { toast(err.message); }
  };
}

// ---------------------------------------------------------------------
//  Benachrichtigungen
// ---------------------------------------------------------------------
async function refreshBadge() {
  try {
    const n = await store.unreadCount();
    const b = document.getElementById('bell-badge');
    if (b) { b.hidden = !n; b.textContent = n > 9 ? '9+' : String(n); }
    $('#tabs .dot').hidden = !n;
    if (navigator.setAppBadge) n ? navigator.setAppBadge(n).catch(() => {}) : navigator.clearAppBadge?.().catch(() => {});
  } catch { /* offline o. ä. – beim nächsten Mal */ }
}

function notifText(n) {
  const who = `<b>${esc(n.actor?.display_name || 'Jemand')}</b>`;
  const t = n.footprint ? `„${esc(n.footprint.title)}“` : 'einen Footprint';
  const quote = n.comment_body ? `<span class="nq">„${esc(n.comment_body.length > 90 ? n.comment_body.slice(0, 90) + '…' : n.comment_body)}“</span>` : '';
  switch (n.type) {
    case 'like': return `${who} gefällt dein Footprint ${t}`;
    case 'comment': return `${who} hat deinen Footprint ${t} kommentiert ${quote}`;
    case 'comment_reply': return `${who} hat ebenfalls ${t} kommentiert ${quote}`;
    case 'footprint': return `${who} hat einen neuen Footprint gepostet: ${t}`;
    default: return who;
  }
}
const notifIcon = { like: '❤️', comment: '💬', comment_reply: '💬', footprint: '📍' };

function notifItem(n) {
  const href = !n.footprint ? '#/benachrichtigungen'
    : `#/footprint/${n.footprint.id}${n.type.startsWith('comment') ? '?kommentare=1' : ''}`;
  return `<a class="notif ${n.read_at ? '' : 'unread'}" href="${href}">
    <span class="nav-av">${avatar(n.actor)}<i>${notifIcon[n.type] || '•'}</i></span>
    <span class="ntxt">${notifText(n)}<small>${ago(n.created_at)}${n.footprint ? '' : ' · nicht mehr sichtbar'}</small></span>
    ${n.footprint?.photo_url ? `<span class="thumb" style="background-image:url('${n.footprint.photo_url}')"></span>` : ''}
  </a>`;
}

async function viewNotifications(ctx) {
  spinner();
  const list = await store.listNotifications(60);
  if (!ctx.alive()) return;
  const fresh = list.filter(n => !n.read_at), old = list.filter(n => n.read_at);
  view.innerHTML = `${backBar('Benachrichtigungen', list.length ? '<button class="btn ghost" id="readall" style="min-height:38px;padding:8px 14px;font-size:14px">Alle gelesen</button>' : '')}
    ${!list.length ? `<div class="empty"><div class="art">🔔</div><h2>Alles ruhig</h2><p>Hier siehst du, wenn jemand aus deinem Kreis deine Footprints mag, kommentiert oder etwas Neues postet.</p></div>` : ''}
    ${fresh.length ? `<div class="section-title" style="margin-top:4px">Neu</div>${fresh.map(notifItem).join('')}` : ''}
    ${old.length ? `<div class="section-title">Früher</div>${old.map(notifItem).join('')}` : ''}`;
  const markRead = async () => { try { await store.markAllRead(); } catch {} refreshBadge(); };
  $('#readall')?.addEventListener('click', async () => { await markRead(); $$('.notif.unread').forEach(el => el.classList.remove('unread')); });
  // Beim Verlassen gilt alles als gelesen (Hervorhebung bleibt, solange man hinschaut)
  if (fresh.length) ctx.onLeave(markRead);
}

// ---------------------------------------------------------------------
//  Ansicht: Footprint posten / bearbeiten
// ---------------------------------------------------------------------
async function viewFpEdit(ctx, id) {
  const trips = await editableTrips();
  if (!ctx.alive()) return;

  if (!id && !trips.length) {
    view.innerHTML = `${backBar('')}
      <div style="text-align:center;margin-top:30px">
        <h1 style="font-size:34px;margin-bottom:10px">Doch zuvor …</h1>
        <p style="color:var(--muted);font-size:17px;line-height:1.45;margin:0 0 30px">Bevor du Footprints posten kannst, lege deine erste Reise an.</p>
        <div style="font-size:90px;margin-bottom:30px">🧳</div>
        <a class="btn primary block" href="#/reise/neu" style="font-size:18px">+ Neue Reise</a>
      </div>`;
    return;
  }

  const existing = id ? await store.getFootprint(id) : null;
  if (id && !existing) throw new Error('Footprint nicht gefunden');
  if (existing && !canEdit(existing)) throw new Error('Nur der Autor kann bearbeiten');

  const presetTrip = existing?.trip_id || ctx.query.get('reise') || tracker.state?.tripId || trips[0].id;
  const st = {
    lat: existing?.lat ?? null, lng: existing?.lng ?? null,
    place_name: existing?.place_name || '', country_code: existing?.country_code || null,
    taken_at: existing?.taken_at || new Date().toISOString(),
    keep: existing ? [...existing.photos] : [], removed: [], added: [], // added: {blob,url}
    locFromPhoto: false, dateTouched: !!existing,
  };

  view.innerHTML = `${backBar(id ? 'Footprint bearbeiten' : 'Neuer Footprint')}
    <div class="field"><label>Reise</label><select class="input" id="trip">${trips.map(t => `<option value="${t.id}" ${t.id === presetTrip ? 'selected' : ''}>${esc(t.title)}</option>`).join('')}</select></div>
    <div class="field"><label>Fotos</label><div class="photo-grid" id="photos"></div>
      <div class="hint">Ort und Aufnahmezeit werden – wenn vorhanden – automatisch aus dem ersten Foto übernommen.</div></div>
    <div class="field"><label>Titel</label><input class="input" id="title" maxlength="100" placeholder="Was erlebst du gerade?" value="${esc(existing?.title || '')}"></div>
    <div class="field"><label>Text</label><textarea class="input" id="body" placeholder="Erzähl davon …">${esc(existing?.body || '')}</textarea></div>
    <div class="field"><label>Datum & Uhrzeit</label><input class="input" type="datetime-local" id="when" value="${toLocalInput(st.taken_at)}"></div>
    <div class="field"><label>Ort – tippe auf die Karte, um ihn zu setzen</label>
      <div class="minimap" id="pick"></div>
      <div class="loc-row"><button class="btn" id="here">${I.locate.replace('<svg', '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"')} Mein Standort</button><button class="btn" id="clearloc">Kein Ort</button></div>
      <div class="searchbox" style="margin-top:8px"><input id="q" placeholder="Ort suchen …" enterkeyhint="search"><button class="btn" id="qgo" style="min-height:38px;padding:8px 14px">Suchen</button></div>
      <div class="results" id="results"></div>
      <div class="row" style="margin-top:8px"><input class="input" id="place" placeholder="Ortsname" value="${esc(st.place_name)}"><span class="chip" id="cc" style="flex:none;align-self:center">${geo.flag(st.country_code) || '–'}</span></div>
    </div>
    <button class="btn primary block" id="save" style="margin-top:8px">${id ? 'Speichern' : 'Footprint posten'}</button>
    ${id ? '<button class="btn danger block" id="delfp" style="margin-top:12px">🗑️ Footprint löschen</button>' : ''}`;
  $('#delfp')?.addEventListener('click', () => confirmDeleteFootprint(existing));

  // ---- Fotos ----
  function renderPhotos() {
    $('#photos').innerHTML = [
      ...st.keep.map(p => `<div class="ph" style="background-image:url('${p.url}')"><button data-rm-keep="${p.id}" aria-label="Entfernen">✕</button></div>`),
      ...st.added.map((p, i) => `<div class="ph" style="background-image:url('${p.url}')"><button data-rm-add="${i}" aria-label="Entfernen">✕</button></div>`),
      `<label class="add">+<input type="file" accept="image/*" multiple hidden id="file"></label>`,
    ].join('');
    $('#file').onchange = onFiles;
  }
  $('#photos').onclick = e => {
    const k = e.target.closest('[data-rm-keep]'), a = e.target.closest('[data-rm-add]');
    if (k) { st.removed.push(k.dataset.rmKeep); st.keep = st.keep.filter(p => p.id !== k.dataset.rmKeep); renderPhotos(); }
    if (a) { st.added.splice(+a.dataset.rmAdd, 1); renderPhotos(); }
  };
  async function onFiles(e) {
    const files = [...e.target.files];
    if (!files.length) return;
    toast('Fotos werden vorbereitet …');
    const firstEver = !st.keep.length && !st.added.length;
    for (const [i, f] of files.entries()) {
      if (i === 0 && firstEver) {
        const ex = await geo.readExif(f);
        if (ex.lat != null) { setLoc(ex.lat, ex.lng, true); st.locFromPhoto = true; toast('Ort aus Foto übernommen'); }
        else if (isAndroid) toast('Foto ohne Ortsdaten – Android entfernt sie beim Auswählen oft. Es bleibt beim aktuellen Standort.', 5000);
        if (ex.date && !st.dateTouched) { st.taken_at = ex.date.toISOString(); $('#when').value = toLocalInput(ex.date); }
      }
      const blob = await geo.compressImage(f);
      st.added.push({ blob, url: URL.createObjectURL(blob) });
    }
    renderPhotos();
  }
  renderPhotos();
  $('#when').onchange = () => { st.dateTouched = true; };

  // ---- Ort ----
  const map = baseMap($('#pick'), { layers: false });
  ctx.onLeave(() => map.remove());
  let marker = null;
  map.setView(st.lat != null ? [st.lat, st.lng] : [51.16, 10.45], st.lat != null ? 12 : 5);

  async function setLoc(lat, lng, fly = true, known = null) {
    st.lat = lat; st.lng = lng;
    if (!marker) marker = L.marker([lat, lng], { draggable: true }).addTo(map).on('dragend', ev => { const p = ev.target.getLatLng(); setLoc(p.lat, p.lng, false); });
    else marker.setLatLng([lat, lng]);
    if (fly) map.setView([lat, lng], Math.max(map.getZoom(), 12));
    const g = known || await geo.reverseGeocode(lat, lng);
    if (!ctx.alive()) return;
    if (g.place_name) $('#place').value = g.place_name;
    st.country_code = g.country_code;
    $('#cc').textContent = geo.flag(g.country_code) || '–';
  }
  if (st.lat != null) { marker = L.marker([st.lat, st.lng], { draggable: true }).addTo(map).on('dragend', ev => { const p = ev.target.getLatLng(); setLoc(p.lat, p.lng, false); }); }
  map.on('click', ev => setLoc(ev.latlng.lat, ev.latlng.lng, false));

  $('#here').onclick = async () => {
    try { const p = await geo.getPosition(); setLoc(p.lat, p.lng); } catch (e) { toast(e.message); }
  };
  $('#clearloc').onclick = () => {
    st.lat = st.lng = null; st.country_code = null; $('#place').value = ''; $('#cc').textContent = '–';
    if (marker) { marker.remove(); marker = null; }
  };
  const doSearch = async () => {
    const q = $('#q').value.trim(); if (!q) return;
    let res = [], offline = false;
    try { res = await geo.searchPlace(q); } catch { offline = true; }
    $('#results').innerHTML = res.length ? res.map((r, i) => `<button data-i="${i}">${esc(r.label)}</button>`).join('')
      : `<button disabled>${offline ? 'Ortssuche gerade nicht erreichbar – tippe den Ort auf der Karte an' : 'Nichts gefunden'}</button>`;
    $('#results').onclick = e => {
      const b = e.target.closest('[data-i]'); if (!b) return;
      const r = res[+b.dataset.i];
      setLoc(r.lat, r.lng, true, { place_name: r.place_name, country_code: r.country_code });
      $('#results').innerHTML = '';
    };
  };
  $('#qgo').onclick = doSearch;
  $('#q').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); doSearch(); } };

  // Neuer Footprint: aktuellen Standort als Vorschlag (wird von Foto-GPS überschrieben)
  const qLat = parseFloat(ctx.query.get('lat')), qLng = parseFloat(ctx.query.get('lng'));
  if (!existing && !isNaN(qLat) && !isNaN(qLng)) {
    const qName = ctx.query.get('name') || '';
    if (qName && !$('#title').value) $('#title').value = qName;
    geo.countryAt(qLat, qLng).then(cc => setLoc(qLat, qLng, true, { place_name: '', country_code: cc }))
      .then(() => geo.reverseGeocode(qLat, qLng)).then(g => { if (ctx.alive() && g.place_name) $('#place').value = g.place_name; }).catch(() => {});
  } else if (!existing) geo.getPosition(8000).then(p => { if (ctx.alive() && st.lat == null && !st.locFromPhoto) setLoc(p.lat, p.lng); }).catch(() => {});

  // ---- Speichern ----
  $('#save').onclick = async () => {
    const title = $('#title').value.trim();
    if (!title) return toast('Bitte einen Titel eingeben');
    $('#save').disabled = true; $('#save').textContent = 'Wird gespeichert …';
    try {
      const saved = await store.saveFootprint({
        id, trip_id: $('#trip').value, title, body: $('#body').value.trim(),
        lat: st.lat, lng: st.lng, place_name: $('#place').value.trim(), country_code: st.country_code,
        taken_at: fromLocalInput($('#when').value),
      }, { newPhotos: st.added.map(a => a.blob), removePhotoIds: st.removed });
      toast(id ? 'Gespeichert' : 'Footprint gepostet');
      location.replace(`#/footprint/${saved.id}`);
    } catch (e) { toast(e.message, 4000); $('#save').disabled = false; $('#save').textContent = 'Erneut versuchen'; }
  };
}

// ---------------------------------------------------------------------
//  Ansicht: Karte (Erkunden)
// ---------------------------------------------------------------------
async function viewMap(ctx) {
  view.classList.add('full');
  const off = await import('./offline.js');
  let showPois = (() => { try { return localStorage.getItem('wegspur.pois') !== '0'; } catch { return true; } })();
  let listMode = 'fp';
  view.innerHTML = `<div class="mapwrap"><div id="bigmap"></div>
    <div class="map-search"><span>In meiner Nähe</span>
      <button class="iconbtn ${showPois ? 'on' : ''}" id="poitoggle" aria-label="Sehenswürdigkeiten ein/aus" title="Sehenswürdigkeiten">⭐</button>
      <a class="iconbtn" href="#/route" aria-label="Route planen" title="Route & Rundgang">🧭</a>
      <a class="iconbtn" href="#/offline" aria-label="Offline-Karten" title="Offline-Karten">${I.download}</a>
      <button class="iconbtn" id="locate" style="background:var(--accent);color:var(--accent-ink)" aria-label="Mein Standort">${I.locate}</button></div>
    <div class="map-sheet"><div class="grab"></div><div id="sheetseg"></div><div id="near"><div class="spinner" style="margin:10px auto"></div></div></div></div>`;
  const map = baseMap($('#bigmap'));
  ctx.onLeave(() => map.remove());
  map.setView([51.3, 9.5], 5);

  let [fps, allPois, areas] = await Promise.all([
    store.listFootprints({ limit: 1000 }).then(l => l.filter(f => f.lat != null)),
    off.allPois().catch(() => []), off.listAreas().catch(() => []),
  ]);
  if (!ctx.alive()) return;
  let hidden = poiHidden(off);
  let pois = allPois.filter(p => !hidden.has(off.groupOf(p.type)));
  const refilter = () => { pois = allPois.filter(p => !hidden.has(off.groupOf(p.type))); };
  // Ältere Bereiche (noch mit Stolpersteinen) im Hintergrund neu laden, wenn Internet da ist
  const stale = areas.filter(a => (a.poiVersion || 1) < off.POI_VERSION && !a.poiError && a.pois > 0);
  if (stale.length && navigator.onLine !== false) (async () => {
    for (const a of stale) { try { await off.refreshPois(a.id); } catch {} }
    if (!ctx.alive()) return;
    allPois = await off.allPois().catch(() => allPois); refilter(); draw();
  })();
  const focusArea = areas.find(a => a.id === ctx.query.get('bereich'));
  if (focusArea) { const b = focusArea.bounds; map.fitBounds([[b.s, b.w], [b.n, b.e]]); listMode = 'poi'; }
  else if (fps.length) map.fitBounds(fps.map(f => [f.lat, f.lng]), { padding: [60, 60], maxZoom: 12 });
  else if (areas.length) { const b = areas[0].bounds; map.fitBounds([[b.s, b.w], [b.n, b.e]]); }

  const poiLayer = L.layerGroup();
  const layer = L.layerGroup().addTo(map);
  const distTxt = d => d < 1000 ? Math.round(d) + ' m' : (d < 10000 ? (d / 1000).toFixed(1).replace('.', ',') : Math.round(d / 1000)) + ' km';

  function drawPois() {
    poiLayer.clearLayers();
    if (!showPois || !pois.length) { poiLayer.remove(); return; }
    poiLayer.addTo(map);
    const z = map.getZoom(), b = map.getBounds().pad(0.2);
    // Je nach Zoom nur die wichtigsten zeigen, damit die Karte lesbar bleibt
    const minScore = z >= 13 ? -1 : z >= 11 ? 2 : z >= 9 ? 4 : z >= 7 ? 6 : 99;
    const vis = pois.filter(p => p.score >= minScore && b.contains([p.lat, p.lng]));
    const taken = [];
    for (const p of vis) {
      const pt = map.latLngToLayerPoint([p.lat, p.lng]);
      if (taken.some(t => t.distanceTo(pt) < 30)) continue;
      taken.push(pt);
      L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html: `<div class="poi-pin" title="${esc(p.name)}">${off.poiInfo(p.type)[0]}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }), zIndexOffset: -100 })
        .addTo(poiLayer).on('click', () => poiSheet(p));
    }
  }

  function draw() {
    layer.clearLayers();
    const clusters = [];
    for (const f of fps) {
      const pt = map.latLngToLayerPoint([f.lat, f.lng]);
      const c = clusters.find(c => c.pt.distanceTo(pt) < 56);
      if (c) c.items.push(f); else clusters.push({ pt, items: [f] });
    }
    for (const c of clusters) {
      const f = c.items[0];
      L.marker([f.lat, f.lng], { icon: photoPin(f, '', c.items.length) }).addTo(layer).on('click', () => {
        if (c.items.length === 1 || map.getZoom() >= 17) location.hash = `#/footprint/${f.id}`;
        else map.fitBounds(c.items.map(i => [i.lat, i.lng]), { padding: [60, 60] });
      });
    }
    drawPois();
    renderList();
  }

  function renderList() {
    const center = map.getCenter(), c = { lat: center.lat, lng: center.lng };
    const vb = map.getBounds();
    const nearPois = showPois && pois.length ? pois.filter(p => vb.contains([p.lat, p.lng])).map(p => ({ p, d: geo.distanceM(c, p) })).sort((a, b) => a.d - b.d) : [];
    const chips = showPois && allPois.length && listMode === 'poi' ? `<div class="hscroll poibar">${off.POI_GROUPS.map(g => {
        const n = allPois.filter(p => off.groupOf(p.type) === g.id).length;
        return n ? `<button class="catchip ${hidden.has(g.id) ? '' : 'on'}" data-pg="${g.id}">${g.icon} ${esc(g.label)}<small>${n}</small></button>` : '';
      }).join('')}</div>` : '';
    $('#sheetseg').innerHTML = nearPois.length || (showPois && allPois.length)
      ? `<div class="seg" style="margin-bottom:6px"><button data-lm="fp" class="${listMode === 'fp' ? 'on' : ''}">Meine Footprints</button><button data-lm="poi" class="${listMode === 'poi' ? 'on' : ''}">⭐ Hotspots (${nearPois.length})</button></div>${chips}` : '';
    $$('#sheetseg [data-lm]').forEach(b => b.onclick = () => { listMode = b.dataset.lm; renderList(); });
    $$('#sheetseg [data-pg]').forEach(b => b.onclick = () => {
      const keep = $('.poibar')?.scrollLeft || 0;
      hidden.has(b.dataset.pg) ? hidden.delete(b.dataset.pg) : hidden.add(b.dataset.pg);
      try { localStorage.setItem('wegspur.poihidden', JSON.stringify([...hidden])); } catch {}
      refilter(); draw();
      if ($('.poibar')) $('.poibar').scrollLeft = keep;
    });
    if (listMode === 'poi' && showPois) {
      $('#near').innerHTML = nearPois.length ? nearPois.slice(0, 40).map(({ p, d }) => `<button class="list-item poi-item" data-poi="${esc(p.osm)}">
          <span class="thumb">${off.poiInfo(p.type)[0]}</span>
          <span class="txt"><b>${esc(p.name)}</b><small>${esc(off.poiInfo(p.type)[1])} · ${distTxt(d)}</small></span></button>`).join('')
        : `<p class="hint" style="text-align:center">${pois.length ? `In diesem Kartenausschnitt sind keine Hotspots gespeichert.${areas.length ? ` ${areas.map(a => `<a href="#/karte?bereich=${a.id}" style="color:var(--accent)">${esc(a.name)}</a>`).join(' · ')}` : ''}` : '<a href="#/offline" style="color:var(--accent)">Bereich mit Sehenswürdigkeiten herunterladen</a>'}</p>`;
      $$('#near [data-poi]').forEach(b => b.onclick = () => poiSheet(pois.find(p => p.osm === b.dataset.poi)));
      return;
    }
    const near = fps.map(f => ({ f, d: geo.distanceM(c, f) })).sort((a, b) => a.d - b.d).slice(0, 25);
    $('#near').innerHTML = near.length ? near.map(({ f, d }) => `<a class="list-item" href="#/footprint/${f.id}">
        <span class="thumb" style="${f.photos[0] ? `background-image:url('${f.photos[0].url}')` : ''}">${f.photos[0] ? '' : '📍'}</span>
        <span class="txt"><b>${esc(f.title)}</b><small>${companions ? esc(f.author?.display_name) + ' · ' : ''}${esc(f.place_name || '')} · ${distTxt(d)}</small></span></a>`).join('')
      : `<p class="hint" style="text-align:center">Noch keine Footprints mit Ort.${pois.length ? '' : ' Tipp: Unter ⤓ lädst du Karten und Sehenswürdigkeiten für unterwegs herunter.'}</p>`;
  }

  map.on('zoomend moveend', draw);
  draw();
  if (!fps.length && pois.length && listMode !== 'poi') { listMode = 'poi'; renderList(); }

  $('#poitoggle').onclick = () => {
    showPois = !showPois;
    try { localStorage.setItem('wegspur.pois', showPois ? '1' : '0'); } catch {}
    $('#poitoggle').classList.toggle('on', showPois);
    if (!allPois.length && showPois) toast('Noch keine Sehenswürdigkeiten gespeichert – lade über ⤓ einen Bereich herunter.', 4000);
    if (!showPois) listMode = 'fp';
    draw();
  };

  // Lange tippen: Route hierher / als Ziel merken
  map.on('contextmenu', e => {
    const { lat, lng } = e.latlng;
    const pnl = openSheet(`<h3 style="margin-top:0">Dieser Punkt</h3><p class="hint">${lat.toFixed(5)}, ${lng.toFixed(5)}</p>
      <a class="btn primary block" href="#/route?to=${lat},${lng}">🧭 Route hierher</a>
      <button class="btn ghost block" style="margin-top:8px" data-addstop>➕ Zum Rundgang hinzufügen</button>
      <a class="btn ghost block" style="margin-top:8px" href="#/footprint/neu?lat=${lat}&lng=${lng}">📍 Footprint hier posten</a>`);
    $$('a[href^="#/"]', pnl).forEach(a => a.onclick = closeSheet);
    $('[data-addstop]', pnl).onclick = () => { addStop({ lat, lng, name: 'Punkt auf der Karte' }); closeSheet(); };
  });

  let meMarker = null;
  $('#locate').onclick = async () => {
    try {
      const p = await geo.getPosition();
      if (!meMarker) meMarker = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000 }).addTo(map);
      else meMarker.setLatLng([p.lat, p.lng]);
      map.setView([p.lat, p.lng], Math.max(map.getZoom(), 13));
    } catch (e) { toast(e.message); }
  };
}

// Details zu einem Hotspot (funktioniert offline – alles ist gespeichert)
async function poiSheet(p) {
  if (!p) return;
  const off = await import('./offline.js');
  const [emoji, label] = off.poiInfo(p.type);
  let dist = '';
  try { const me2 = await geo.getPosition(3000); const d = geo.distanceM(me2, p); dist = d < 1000 ? `${Math.round(d)} m entfernt` : `${(d / 1000).toFixed(1).replace('.', ',')} km entfernt`; } catch {}
  const wiki = p.wikipedia ? (() => { const [lang, ...rest] = p.wikipedia.split(':'); return `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(rest.join(':').replace(/ /g, '_'))}`; })() : '';
  const fee = p.fee === 'no' ? 'Eintritt frei' : p.fee === 'yes' ? 'Eintritt kostenpflichtig' : '';
  const pnl = openSheet(`<div class="poi-head"><span class="poi-big">${emoji}</span><div><h3 style="margin:0">${esc(p.name)}</h3><small class="hint">${esc(label)}${dist ? ' · ' + esc(dist) : ''}</small></div></div>
    ${p.description ? `<p style="line-height:1.5">${esc(p.description)}</p>` : ''}
    <div class="poi-facts">
      ${p.address ? `<div>📮 ${esc(p.address)}</div>` : ''}
      ${p.opening_hours ? `<div>🕒 ${esc(p.opening_hours)}</div>` : ''}
      ${fee ? `<div>🎟️ ${esc(fee)}</div>` : ''}
      ${p.wheelchair === 'yes' ? '<div>♿ rollstuhlgerecht</div>' : ''}
    </div>
    <div class="row"><a class="btn primary" href="#/route?to=${p.lat},${p.lng}&name=${encodeURIComponent(p.name)}">🧭 Route hierher</a><button class="btn ghost" data-addstop>➕ Rundgang</button></div>
    <a class="btn ghost block" style="margin-top:8px" href="#/footprint/neu?lat=${p.lat}&lng=${p.lng}&name=${encodeURIComponent(p.name)}">📍 Hier einen Footprint posten</a>
    <div class="row" style="margin-top:8px">
      ${wiki ? `<a class="btn ghost" href="${esc(wiki)}" target="_blank" rel="noopener">📖 Wikipedia</a>` : ''}
      ${p.website ? `<a class="btn ghost" href="${esc(p.website)}" target="_blank" rel="noopener">🌐 Website</a>` : ''}
    </div>
    <p class="hint" style="margin-top:10px">Daten: © OpenStreetMap-Mitwirkende. Route berechnen, Wikipedia und Website brauchen Internet. <a href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}" target="_blank" rel="noopener" style="color:var(--muted)">In Google Maps öffnen</a></p>`);
  $$('a[href^="#/"]', pnl).forEach(a => a.onclick = closeSheet);
  $('[data-addstop]', pnl).onclick = () => { addStop({ lat: p.lat, lng: p.lng, name: p.name }); closeSheet(); };
}

// ---------------------------------------------------------------------
//  Routen-Navigation: Planung (Ziel / Rundgang) und Live-Navigation
// ---------------------------------------------------------------------
function poiHidden(off) {
  try { const v = localStorage.getItem('wegspur.poihidden'); if (v) return new Set(JSON.parse(v)); } catch {}
  return new Set(off.POI_GROUPS.filter(g => g.off).map(g => g.id));
}
const PLAN_KEY = 'wegspur.plan';
function loadPlan() {
  try { const p = JSON.parse(localStorage.getItem(PLAN_KEY)); if (p && Array.isArray(p.stops)) return { mode: 'foot', back: false, optimize: true, ...p }; } catch {}
  return { stops: [], mode: 'foot', back: false, optimize: true };
}
function savePlan(p) { try { localStorage.setItem(PLAN_KEY, JSON.stringify(p)); } catch {} }
function addStop(pt) {
  const plan = loadPlan();
  if (plan.stops.some(s => geo.distanceM(s, pt) < 15)) { toast(`„${pt.name}“ ist schon im Rundgang.`); return; }
  if (plan.stops.length >= 15) { toast('Höchstens 15 Ziele pro Rundgang.'); return; }
  plan.stops.push({ lat: pt.lat, lng: pt.lng, name: pt.name || 'Ziel' });
  savePlan(plan);
  toast(`„${pt.name}“ zum Rundgang hinzugefügt (${plan.stops.length} ${plan.stops.length === 1 ? 'Ziel' : 'Ziele'}) – 🧭 auf der Karte öffnet die Planung.`, 4000);
}
const numPin = (n, cls = '') => L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [14, 14], html: `<div class="stop-pin ${cls}">${n}</div>` });

async function viewRoutePlan(ctx) {
  view.classList.add('full');
  const [R, off] = await Promise.all([import('./route.js'), import('./offline.js')]);
  const plan = loadPlan();
  const to = ctx.query.get('to');
  if (to) {
    const [lat, lng] = to.split(',').map(Number);
    if (isFinite(lat) && isFinite(lng)) plan.stops = [{ lat, lng, name: ctx.query.get('name') || 'Ziel' }];
    savePlan(plan); history.replaceState(null, '', '#/route');
  }
  let rt = R.getCurrent() && !to ? R.getCurrent() : null;
  let start = null, gpsState = 'wait', busy = false;
  view.innerHTML = `<div class="mapwrap"><div id="rmap"></div>
    <div class="map-search"><button class="iconbtn" data-back aria-label="Zurück">${I.back}</button><span>Route & Rundgang</span></div>
    <div class="map-sheet route-sheet"><div class="grab"></div><div id="rsheet"></div></div></div>`;
  const map = baseMap($('#rmap'));
  ctx.onLeave(() => map.remove());
  map.setView([51.3, 9.5], 5);
  const stopLayer = L.layerGroup().addTo(map);
  let line = null, meMarker = null;
  const [allPois, saved] = await Promise.all([off.allPois().catch(() => []), R.listRoutes().catch(() => [])]);
  if (!ctx.alive()) return;
  const hidden = poiHidden(off);
  const pois = allPois.filter(p => !hidden.has(off.groupOf(p.type)));

  const invalidate = () => { rt = null; R.setCurrent(null); };
  function points() {
    const st = plan.stops;
    const s = start ? { ...start, name: 'Start' } : st[0];
    const rest = start ? st : st.slice(1);
    const pts = [s, ...rest];
    if (plan.back && pts.length > 1) pts.push({ ...s, name: start ? 'Start' : s.name });
    return pts;
  }
  function drawMap(fit) {
    stopLayer.clearLayers();
    plan.stops.forEach((s, i) => L.marker([s.lat, s.lng], { icon: numPin(i + 1) }).addTo(stopLayer).on('click', () => toast(s.name)));
    if (line) { line.remove(); line = null; }
    if (rt) line = L.polyline(rt.coords, { color: '#ffb547', weight: 6, opacity: .95 }).addTo(map);
    if (start) {
      if (!meMarker) meMarker = L.marker([start.lat, start.lng], { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1000 }).addTo(map);
      else meMarker.setLatLng([start.lat, start.lng]);
    }
    if (fit) {
      const b = rt ? rt.coords : [...plan.stops.map(s => [s.lat, s.lng]), ...(start ? [[start.lat, start.lng]] : [])];
      if (b.length > 1) map.fitBounds(b, { padding: [40, 40], paddingTopLeft: [20, 80], paddingBottomRight: [20, Math.round(innerHeight * .58)], maxZoom: 16 });
      else if (b.length) map.setView(b[0], 15);
    }
  }
  function render() {
    const enough = (start ? 1 : 0) + plan.stops.length >= 2;
    $('#rsheet').innerHTML = `
      <div class="seg" style="margin-bottom:10px">${Object.entries(R.MODES).map(([k, m]) => `<button data-mode="${k}" class="${plan.mode === k ? 'on' : ''}">${m.icon} ${m.label}</button>`).join('')}</div>
      ${rt ? `<div class="route-sum" style="margin-top:0"><b>${R.fmtDist(rt.length_m)}</b> · ${R.fmtTime(rt.time_s)} · ${R.MODES[rt.mode].icon} ${R.MODES[rt.mode].label}</div>
        <div class="row"><button class="btn primary" id="rgo">▶ Navigation starten</button><button class="btn ghost" id="rsave" ${rt.saved ? 'disabled' : ''}>${rt.saved ? '✓ Gespeichert' : '💾 Speichern'}</button></div>
        <details class="credits"><summary>Wegbeschreibung (${rt.maneuvers.length} Schritte)</summary>
          <ol class="mvlist">${rt.maneuvers.map(m => `<li><span>${R.maneuverIcon(m)}</span><div>${esc(m.waypoint ? `Ziel erreicht: ${m.stopName}` : m.text)}${m.dist ? `<small>${R.fmtDist(m.dist)}</small>` : ''}</div></li>`).join('')}</ol></details>` : ''}
      <div class="stops">
        <div class="stop"><span class="stop-num start">●</span><span class="stop-name">${start ? 'Start: Mein Standort' : gpsState === 'wait' ? 'Standort wird gesucht …' : `Kein GPS – Start ist ${plan.stops[0] ? `„${esc(plan.stops[0].name)}“` : 'das erste Ziel'}`}</span></div>
        ${plan.stops.map((s, i) => `<div class="stop"><span class="stop-num">${i + 1}</span><span class="stop-name">${esc(s.name)}</span>
          ${i ? `<button class="iconbtn sm" data-up="${i}" aria-label="nach oben">↑</button>` : ''}<button class="iconbtn sm" data-rm="${i}" aria-label="entfernen">✕</button></div>`).join('')}
      </div>
      <p class="hint" style="margin:8px 0">${plan.stops.length ? 'Weitere Ziele: auf die Karte tippen oder Hotspot wählen.' : 'Tippe auf die Karte, um ein Ziel zu setzen – oder wähle einen Hotspot.'}</p>
      <div class="row">${pois.length ? '<button class="btn ghost" data-pick>⭐ Hotspot hinzufügen</button>' : ''}${plan.stops.length ? '<button class="btn ghost" data-clear>Alle entfernen</button>' : ''}</div>
      ${plan.stops.length >= 2 ? `<label class="row chk"><span>Beste Reihenfolge berechnen</span><input type="checkbox" id="ropt" ${plan.optimize ? 'checked' : ''}></label>` : ''}
      ${plan.stops.length ? `<label class="row chk"><span>Zurück zum Start (Rundweg)</span><input type="checkbox" id="rback" ${plan.back ? 'checked' : ''}></label>` : ''}
      ${rt ? ''         : `<button class="btn primary block" id="rcalc" style="margin-top:6px" ${enough && !busy ? '' : 'disabled'}>${busy ? 'Wird berechnet …' : 'Route berechnen'}</button>`}
      <p class="hint" style="margin-top:8px">Berechnen braucht Internet. Gespeicherte Routen kannst du mit einer Offline-Karte auch ohne Netz ablaufen. Routing: Valhalla/FOSSGIS, © OpenStreetMap-Mitwirkende.</p>
      ${saved.length ? `<div class="section-title" style="margin-top:14px">Gespeicherte Routen</div>${saved.map(s => `<div class="list-item">
          <span class="thumb">${R.MODES[s.mode]?.icon || '🧭'}</span>
          <span class="txt"><b>${esc(s.name)}</b><small>${R.fmtDist(s.length_m)} · ${R.fmtTime(s.time_s)} · ${fmtDate(s.created_at)}</small></span>
          <button class="iconbtn sm" data-show="${s.id}" aria-label="Ansehen">🗺️</button><a class="iconbtn sm" href="#/navi/${s.id}" aria-label="Navigieren">▶</a><button class="iconbtn sm" data-delr="${s.id}" aria-label="Löschen">🗑️</button></div>`).join('')}` : ''}`;
    bind();
  }
  const changed = () => { invalidate(); savePlan(plan); render(); drawMap(false); };
  function bind() {
    $$('[data-mode]').forEach(b => b.onclick = () => { plan.mode = b.dataset.mode; changed(); });
    $$('[data-rm]').forEach(b => b.onclick = () => { plan.stops.splice(+b.dataset.rm, 1); changed(); });
    $$('[data-up]').forEach(b => b.onclick = () => { const i = +b.dataset.up; [plan.stops[i - 1], plan.stops[i]] = [plan.stops[i], plan.stops[i - 1]]; plan.optimize = false; changed(); });
    $('[data-clear]')?.addEventListener('click', () => { plan.stops = []; changed(); });
    $('#ropt')?.addEventListener('change', e => { plan.optimize = e.target.checked; changed(); });
    $('#rback')?.addEventListener('change', e => { plan.back = e.target.checked; changed(); });
    $('[data-pick]')?.addEventListener('click', pickPoi);
    $('#rcalc')?.addEventListener('click', calc);
    $('#rgo')?.addEventListener('click', () => { R.setCurrent(rt); location.hash = `#/navi/${rt.id}`; });
    $('#rsave')?.addEventListener('click', async () => {
      const name = prompt('Name der Route', rt.name); if (name === null) return;
      rt.name = name.trim() || rt.name; await R.saveRoute(rt); rt.saved = true;
      saved.unshift(rt); toast('Route gespeichert'); render();
    });
    $$('[data-show]').forEach(b => b.onclick = async () => { rt = await R.getRoute(b.dataset.show); R.setCurrent(rt); render(); drawMap(true); });
    $$('[data-delr]').forEach(b => b.onclick = async () => {
      if (!(await askConfirm('Diese gespeicherte Route löschen?'))) return;
      await R.deleteRoute(b.dataset.delr); saved.splice(saved.findIndex(s => s.id === b.dataset.delr), 1);
      if (rt?.id === b.dataset.delr) invalidate(); render(); drawMap(false);
    });
  }
  async function calc() {
    if (busy) return;
    busy = true; render();
    try {
      if (plan.optimize && plan.stops.length >= 2) {
        const from = start || plan.stops[0];
        plan.stops = start ? R.bestOrder(from, plan.stops, plan.back) : [plan.stops[0], ...R.bestOrder(from, plan.stops.slice(1), plan.back)];
        savePlan(plan);
      }
      rt = await R.compute(points(), plan.mode);
      R.setCurrent(rt);
    } catch (e) { toast(e.message, 5000); }
    busy = false;
    if (!ctx.alive()) return;
    render(); drawMap(!!rt);
  }
  function pickPoi() {
    const c = map.getCenter();
    const list = pois.map(p => ({ p, d: geo.distanceM({ lat: c.lat, lng: c.lng }, p) })).sort((a, b) => a.d - b.d).slice(0, 60);
    const pnl = openSheet(`<h3 style="margin-top:0">Hotspot hinzufügen</h3><p class="hint">Sortiert nach Entfernung zur Kartenmitte.</p>
      ${list.map(({ p, d }) => { const on = plan.stops.some(s => geo.distanceM(s, p) < 15);
        return `<button class="list-item poi-item" data-add="${esc(p.osm)}"><span class="thumb">${off.poiInfo(p.type)[0]}</span>
        <span class="txt"><b>${esc(p.name)}</b><small>${esc(off.poiInfo(p.type)[1])} · ${R.fmtDist(d)}</small></span><span class="addmark">${on ? '✓' : '＋'}</span></button>`; }).join('')}
      <button class="btn primary block" style="margin-top:10px" data-done>Fertig</button>`);
    $$('[data-add]', pnl).forEach(b => b.onclick = () => {
      const p = pois.find(x => x.osm === b.dataset.add);
      const i = plan.stops.findIndex(s => geo.distanceM(s, p) < 15);
      if (i >= 0) plan.stops.splice(i, 1);
      else if (plan.stops.length < R.MAX_STOPS) plan.stops.push({ lat: p.lat, lng: p.lng, name: p.name });
      else return toast(`Höchstens ${R.MAX_STOPS} Ziele.`);
      $('.addmark', b).textContent = i >= 0 ? '＋' : '✓';
      changed();
    });
    $('[data-done]', pnl).onclick = () => { closeSheet(); drawMap(true); };
  }
  map.on('click', e => {
    if (plan.stops.length >= R.MAX_STOPS) return toast(`Höchstens ${R.MAX_STOPS} Ziele.`);
    const near = pois.map(p => ({ p, d: geo.distanceM({ lat: e.latlng.lat, lng: e.latlng.lng }, p) })).sort((a, b) => a.d - b.d)[0];
    const pt = near && near.d < 40 ? { lat: near.p.lat, lng: near.p.lng, name: near.p.name } : { lat: e.latlng.lat, lng: e.latlng.lng, name: `Punkt ${plan.stops.length + 1}` };
    plan.stops.push(pt); changed();
  });

  render(); drawMap(true);
  try { start = await geo.getPosition(10000); gpsState = 'ok'; } catch { gpsState = 'fail'; }
  if (!ctx.alive()) return;
  render(); drawMap(!rt && !plan.stops.length ? false : !rt);
  if (start && !plan.stops.length) map.setView([start.lat, start.lng], 15);
}

async function viewNav(ctx, id) {
  view.classList.add('full');
  const R = await import('./route.js');
  const rt0 = await R.findRoute(id);
  if (!ctx.alive()) return;
  if (!rt0) {
    view.innerHTML = `${backBar('Navigation')}<div class="empty"><div class="art">🧭</div><h2>Route nicht gefunden</h2><p>Nicht gespeicherte Routen gehen beim Neuladen verloren.</p><a class="btn primary" href="#/route">Neue Route planen</a></div>`;
    return;
  }
  tabs.classList.add('hide');
  view.innerHTML = `<div class="navwrap"><div id="nmap"></div>
    <div class="nav-top" id="ntop"><div class="nav-ico">🛰️</div><div class="nav-txt"><b>Standort wird gesucht …</b><small>${esc(rt0.name)}</small></div></div>
    <button class="iconbtn nav-center" id="ncenter" hidden aria-label="Zentrieren">${I.locate}</button>
    <div class="nav-bot"><div id="nstat" class="nav-stat"><b>${R.fmtDist(rt0.length_m)}</b><small>${R.fmtTime(rt0.time_s)}</small></div>
      ${R.voiceSupported() ? `<button class="iconbtn" id="nvoice" aria-label="Sprachansage">${R.isVoiceOn() ? '🔊' : '🔇'}</button>` : ''}
      <button class="btn danger" id="nend">Beenden</button></div></div>`;
  const map = baseMap($('#nmap'), { layers: false });
  const zoom = { foot: 17, bike: 16, car: 15 }[rt0.mode] || 17;
  let rt = null, done = null, todo = null, follow = true, lastPos = null;
  const meIcon = deg => L.divIcon({ className: '', iconSize: [34, 34], iconAnchor: [17, 17], html: `<div class="nav-me" style="transform:rotate(${deg || 0}deg)"><span></span></div>` });
  let me2 = null;
  const pins = L.layerGroup().addTo(map);
  function drawRoute(r) {
    rt = r; done?.remove(); todo?.remove();
    done = L.polyline([], { color: '#8a8f98', weight: 6, opacity: .8 }).addTo(map);
    todo = L.polyline(r.coords, { color: '#ffb547', weight: 7, opacity: .95 }).addTo(map);
    pins.clearLayers();
    const arr = r.points.slice(1);
    arr.forEach((p, i) => {
      const lastOne = i === arr.length - 1;
      if (lastOne && arr.length > 1 && geo.distanceM(p, r.points[0]) < 15) return; // Rundweg zurück zum Start
      L.marker([p.lat, p.lng], { icon: numPin(lastOne ? '🏁' : i + 1, 'nav'), interactive: false }).addTo(pins);
    });
  }
  drawRoute(rt0);
  map.fitBounds(rt0.coords, { padding: [60, 60] });
  map.on('dragstart', () => { follow = false; $('#ncenter').hidden = false; });
  $('#ncenter').onclick = () => { follow = true; $('#ncenter').hidden = true; if (lastPos) map.setView([lastPos.lat, lastPos.lng], zoom); };

  const nav = R.createNavigator(rt0, {
    onReroute: pts => R.compute(pts, rt0.mode),
    onUpdate: st => {
      if (!ctx.alive()) return;
      if (st.error && lastPos && !/Zugriff/.test(st.error)) return; // kurzer GPS-Aussetzer: letzte Anzeige stehen lassen
      if (st.error) { $('#ntop').innerHTML = `<div class="nav-ico">🛰️</div><div class="nav-txt"><b>${esc(st.error)}</b></div>`; return; }
      if (st.route !== rt) drawRoute(st.route);
      const { pos, snap } = st; lastPos = pos;
      const segDeg = rt.coords[snap.seg + 1] ? R.bearing({ lat: rt.coords[snap.seg][0], lng: rt.coords[snap.seg][1] }, { lat: rt.coords[snap.seg + 1][0], lng: rt.coords[snap.seg + 1][1] }) : 0;
      const deg = pos.heading != null && !isNaN(pos.heading) && pos.speed > 0.8 ? pos.heading : segDeg;
      if (!me2) me2 = L.marker([pos.lat, pos.lng], { icon: meIcon(deg), zIndexOffset: 1000, interactive: false }).addTo(map);
      else { me2.setLatLng([pos.lat, pos.lng]); const el = me2.getElement()?.firstChild; if (el) el.style.transform = `rotate(${deg}deg)`; }
      done.setLatLngs([...rt.coords.slice(0, snap.seg + 1), snap.point]);
      todo.setLatLngs([snap.point, ...rt.coords.slice(snap.seg + 1)]);
      if (follow) map.setView([pos.lat, pos.lng], Math.max(map.getZoom(), zoom - 1), { animate: true });
      const eta = new Date(Date.now() + st.timeLeft * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      $('#nstat').innerHTML = `<b>${R.fmtDist(st.left + (st.offRoute ? st.snap.off : 0))}</b><small>${R.fmtTime(st.timeLeft)} · an ${eta}</small>`;
      const top = $('#ntop');
      if (st.arrived) {
        const last = rt.maneuvers.at(-1);
        top.className = 'nav-top ok';
        top.innerHTML = `<div class="nav-ico">🏁</div><div class="nav-txt"><b>Ziel erreicht</b><small>${esc(last?.stopName || '')}</small></div>
          <a class="btn primary" href="#/footprint/neu?lat=${pos.lat}&lng=${pos.lng}&name=${encodeURIComponent(last?.stopName || '')}">📍 Posten</a>`;
      } else if (st.offRoute) {
        top.className = 'nav-top warn';
        top.innerHTML = `<div class="nav-ico"><span class="nav-arrow" style="transform:rotate(${st.back.deg}deg)">⬆</span></div><div class="nav-txt"><b>Abseits der Route</b>
          <small>${st.rerouting ? 'Neue Route wird berechnet …' : `Route liegt ${R.fmtDist(st.back.dist)} Richtung ${R.compass(st.back.deg)}${navigator.onLine === false ? ' · ohne Internet keine Neuberechnung' : ''}`}${st.rerouteError ? ` · ${esc(st.rerouteError)}` : ''}</small></div>`;
      } else if (st.next) {
        const after = rt.maneuvers[st.nextIdx + 1];
        top.className = 'nav-top';
        top.innerHTML = `<div class="nav-ico">${R.maneuverIcon(st.next)}</div><div class="nav-txt"><b>${R.fmtDist(st.toNext)}</b>
          <span>${esc(st.next.waypoint ? `Ziel: ${st.next.stopName}` : st.next.text)}</span>
          ${after && st.toNext < 250 && !after.waypoint ? `<small>danach ${R.maneuverIcon(after)} ${esc(after.text)}</small>` : ''}</div>`;
      }
    },
  });
  try { await nav.start(); } catch (e) { toast(e.message, 5000); }
  const onVis = () => { if (document.visibilityState === 'visible') nav.regainWake(); };
  document.addEventListener('visibilitychange', onVis);
  ctx.onLeave(() => { nav.stop(); document.removeEventListener('visibilitychange', onVis); tabs.classList.remove('hide'); map.remove(); });
  $('#nvoice')?.addEventListener('click', e => { R.setVoice(!R.isVoiceOn()); e.currentTarget.textContent = R.isVoiceOn() ? '🔊' : '🔇'; if (R.isVoiceOn()) R.say('Sprachansage an.'); });
  $('#nend').onclick = () => goBack('#/route');
  window.__wegspurNav = nav; // für Tests
}

// ---------------------------------------------------------------------
//  Ansicht: Offline-Karten (Bereich wählen & herunterladen)
// ---------------------------------------------------------------------
async function viewOffline(ctx) {
  const off = await import('./offline.js');
  const [areas, info] = await Promise.all([off.listAreas(), off.storageInfo()]);
  if (!ctx.alive()) return;
  let detail = (() => { try { return localStorage.getItem('wegspur.dlDetail') || 'streets'; } catch { return 'streets'; } })();
  let nameTouched = false, ctrl = null;
  view.innerHTML = `${backBar('Offline-Karten')}
    <p class="hint" style="margin-top:-8px">Verschiebe und zoome die Karte, bis der <b>Rahmen</b> das Gebiet zeigt, das du ohne Internet brauchst.</p>
    ${navigator.onLine === false ? '<div class="banner">Du bist gerade offline. Zum Herunterladen brauchst du Internet – am besten WLAN.</div>' : ''}
    ${inFrame ? '<div class="banner">In der Claude-Vorschau kann nichts heruntergeladen werden. Auf deiner Seite (GitHub Pages) funktioniert es.</div>' : ''}
    <div class="dl-map"><div id="dlmap"></div><div class="dl-frame" id="dlframe"></div></div>
    <div class="field" style="margin-top:12px"><label>Name des Bereichs</label><input class="input" id="dlname" maxlength="60" placeholder="z. B. Amsterdam"></div>
    <div class="field"><label>Detailstufe</label>
      <div class="seg" id="dldetail">${Object.entries(off.DETAIL).map(([k, v]) => `<button data-d="${k}" class="${k === detail ? 'on' : ''}">${v.label}<br><small style="font-weight:400;font-size:11px">${v.hint}</small></button>`).join('')}</div></div>
    <label class="row" style="align-items:center;margin-bottom:10px"><span>⭐ Sehenswürdigkeiten mitspeichern (Museen, Burgen, Aussichtspunkte …)</span><input type="checkbox" id="dlpois" checked style="flex:none;width:22px;height:22px"></label>
    <div class="dl-est" id="dlest"></div>
    <div class="pbar" id="dlbar" hidden><i style="width:0%"></i></div>
    <button class="btn primary block" id="dlgo">⤓ Bereich herunterladen</button>

    <div class="section-title">Gespeicherte Bereiche <small>${areas.length || ''}</small></div>
    ${areas.length ? areas.map(a => `<div class="area-card">
        <div class="area-main"><b>${esc(a.name)}</b>
          <small>${esc(off.DETAIL[a.detail]?.label || '')} · ${a.tiles.toLocaleString('de-DE')} Kartenteile · ${fmtSize(a.bytes || 0)}${a.pois ? ` · ⭐ ${a.pois} Hotspots` : ''} · ${esc(fmtDate(a.created_at))}</small>
          ${a.poiError ? `<small style="color:var(--accent)">Hotspots fehlen (${esc(a.poiError)}) – <a href="#" data-poiretry="${a.id}" style="color:var(--accent);font-weight:700">jetzt nachladen</a></small>` : ''}
          ${a.failed ? `<small style="color:var(--accent)">${a.failed} Kartenteile fehlen – einfach noch einmal herunterladen.</small>` : ''}
          ${a.stoppedForSize ? '<small style="color:var(--accent)">Bei 50 MB gestoppt – den Rest als zweiten, kleineren Bereich laden.</small>' : ''}
          ${a.kind !== 'vector' ? '<small style="color:var(--accent)">Alte Kartenart – bitte löschen und neu herunterladen.</small>' : ''}</div>
        <div class="area-btns"><a class="btn ghost" href="#/karte?bereich=${a.id}">Karte</a><button class="btn danger" data-delarea="${a.id}" aria-label="Löschen">🗑️</button></div>
      </div>`).join('') : '<div class="empty"><p>Noch keine Bereiche gespeichert. Tipp: Lade die Karte zu Hause im WLAN herunter, dann hast du sie unterwegs auch ohne Netz.</p></div>'}
    ${info ? `<p class="hint">Speicher dieser App: ${fmtSize(info.used)}${info.quota ? ` von ca. ${fmtSize(info.quota)} verfügbar` : ''}.</p>` : ''}
    <p class="hint">Karten: © OpenFreeMap, © OpenMapTiles, © OpenStreetMap-Mitwirkende – kostenlos und ohne Konto. Pro Download max. ${off.MAX_TILES.toLocaleString('de-DE')} Kartenteile und 50 MB (Regel von OpenFreeMap); größere Gebiete einfach in mehrere Bereiche teilen. Satellitenbilder dürfen nicht offline gespeichert werden.</p>`;

  const map = baseMap($('#dlmap'), { layers: false, forceVector: true });
  ctx.onLeave(() => { map.remove(); ctrl?.abort(); });
  // Startausschnitt: Reise (?reise=), sonst letzter Bereich, sonst Standort/Deutschland
  const tripId = ctx.query.get('reise');
  let fitted = false;
  if (tripId) {
    const [fpsT, track] = await Promise.all([store.listFootprints({ tripId }), store.getTrack(tripId)]);
    const pts = [...track, ...fpsT.filter(f => f.lat != null)].map(p => [p.lat, p.lng]);
    if (pts.length) { map.fitBounds(pts, { padding: [70, 70], maxZoom: 13 }); fitted = true; }
    const t = await store.getTrip(tripId); if (t) { $('#dlname').value = t.title; nameTouched = true; }
  }
  if (!fitted && areas.length) { const b = areas[0].bounds; map.fitBounds([[b.s, b.w], [b.n, b.e]]); fitted = true; }
  if (!fitted) { map.setView([51.16, 10.45], 6); geo.getPosition(6000).then(p => { if (ctx.alive()) map.setView([p.lat, p.lng], 12); }).catch(() => {}); }

  areas.forEach(a => L.rectangle([[a.bounds.s, a.bounds.w], [a.bounds.n, a.bounds.e]], { color: '#4fc3b0', weight: 2, fillOpacity: 0.08, interactive: false }).addTo(map));

  function frameBounds() {
    const fr = $('#dlframe').getBoundingClientRect(), mr = $('#dlmap').getBoundingClientRect();
    const nw = map.containerPointToLatLng([fr.left - mr.left, fr.top - mr.top]);
    const se = map.containerPointToLatLng([fr.right - mr.left, fr.bottom - mr.top]);
    return { n: nw.lat, w: nw.lng, s: se.lat, e: se.lng };
  }
  let geoTimer = null;
  function update() {
    if (!ctx.alive() || ctrl) return; // während des Downloads zeigt die Zeile den Fortschritt
    const b = frameBounds(), n = off.tileCount(b, off.DETAIL[detail].z), tooBig = n > off.MAX_TILES || off.estimateBytes(n) > off.MAX_BYTES;
    const km = geo.distanceM({ lat: b.n, lng: b.w }, { lat: b.n, lng: b.e }) / 1000, km2 = geo.distanceM({ lat: b.n, lng: b.w }, { lat: b.s, lng: b.w }) / 1000;
    $('#dlest').innerHTML = `<b>${Math.round(km)} × ${Math.round(km2)} km</b> · ≈ ${n.toLocaleString('de-DE')} Kartenteile · ca. ${fmtSize(off.estimateBytes(n))}`
      + (tooBig ? `<br><span style="color:var(--danger)">Zu groß für einen Download – zoome hinein, wähle eine geringere Detailstufe oder teile das Gebiet in mehrere Bereiche (max. ${off.MAX_TILES.toLocaleString('de-DE')} Kartenteile / 50 MB).</span>` : '');
    $('#dlgo').disabled = tooBig && !ctrl;
    if (!nameTouched && navigator.onLine !== false) {
      clearTimeout(geoTimer);
      geoTimer = setTimeout(async () => {
        const c = map.getCenter(); const g = await geo.reverseGeocode(c.lat, c.lng);
        if (ctx.alive() && !nameTouched && g.place_name) $('#dlname').value = g.place_name;
      }, 700);
    }
  }
  map.on('moveend zoomend', update);
  setTimeout(update, 50);
  $('#dlname').oninput = () => { nameTouched = true; };
  $('#dldetail').onclick = e => {
    const b = e.target.closest('button'); if (!b || ctrl) return;
    detail = b.dataset.d; try { localStorage.setItem('wegspur.dlDetail', detail); } catch {}
    $$('#dldetail button').forEach(x => x.classList.toggle('on', x === b)); update();
  };
  view.querySelectorAll('[data-poiretry]').forEach(lnk => lnk.onclick = async e => {
    e.preventDefault(); lnk.textContent = 'wird geladen …';
    try { const a = await off.refreshPois(lnk.dataset.poiretry); toast(`${a.pois} Hotspots gespeichert`); route(); }
    catch (err) { toast(err.message + ' – später noch einmal versuchen.', 5000); lnk.textContent = 'erneut versuchen'; }
  });
  view.querySelectorAll('[data-delarea]').forEach(btn => btn.onclick = async () => {
    const a = areas.find(x => x.id === btn.dataset.delarea);
    if (!(await askConfirm(`Offline-Karte „${a.name}“ löschen? (Deine Reisen bleiben erhalten.)`, 'Löschen'))) return;
    await off.deleteArea(a.id); toast('Bereich gelöscht'); route();
  });
  $('#dlgo').onclick = async () => {
    if (ctrl) { ctrl.abort(); return; }
    const b = frameBounds();
    ctrl = new AbortController();
    $('#dlgo').textContent = 'Abbrechen'; $('#dlgo').classList.replace('primary', 'danger'); $('#dlbar').hidden = false;
    let wake = null; try { wake = await navigator.wakeLock?.request('screen'); } catch {}
    try {
      const area = await off.downloadArea({ name: $('#dlname').value.trim() || 'Bereich', bounds: b, detail, withPois: $('#dlpois').checked }, {
        signal: ctrl.signal,
        onProgress: pr => {
          if (!ctx.alive()) return;
          $('#dlbar i').style.width = `${Math.round(pr.done / pr.total * (pr.phase === 'pois' ? 100 : 90))}%`;
          $('#dlest').textContent = pr.phase === 'pois' ? 'Karte gespeichert ✓ – Sehenswürdigkeiten werden geladen (kann bis zu 1 Minute dauern) …' : pr.phase === 'assets' ? 'Kartenstil und Schriften werden geladen …' : `${pr.done.toLocaleString('de-DE')} von ${pr.total.toLocaleString('de-DE')} Kartenteilen · ${fmtSize(pr.bytes)}${pr.failed ? ` · ${pr.failed} fehlgeschlagen` : ''}`;
        },
      });
      toast(area.poiError
        ? `Karte „${area.name}“ gespeichert. Sehenswürdigkeiten fehlen noch (${area.poiError}) – unten „jetzt nachladen“ tippen.`
        : `„${area.name}“ ist offline verfügbar${area.pois ? ` – mit ${area.pois} Hotspots` : ''}.`, 6000);
      ctrl = null; route();
    } catch (e) {
      toast(e.name === 'AbortError' ? 'Download abgebrochen – bereits geladene Teile bleiben erhalten.' : e.message, 5500);
      ctrl = null;
      if (ctx.alive()) { $('#dlgo').textContent = '⤓ Bereich herunterladen'; $('#dlgo').classList.replace('danger', 'primary'); $('#dlbar').hidden = true; update(); }
    } finally { try { wake?.release(); } catch {} }
  };
}

// ---------------------------------------------------------------------
//  Ansicht: Entdecken
// ---------------------------------------------------------------------
async function viewDiscover(ctx) {
  spinner();
  const [members, trips, fps] = await Promise.all([store.listMembers(), store.listTrips(), store.listFootprints({ limit: 500 })]);
  if (!ctx.alive()) return;
  const t0 = today();
  const lastFp = {};
  fps.forEach(f => { if (!lastFp[f.trip_id] || f.taken_at > lastFp[f.trip_id]) lastFp[f.trip_id] = f.taken_at; });
  const onTheRoad = trips.filter(t => (t.start_date && t.start_date <= t0 && (!t.end_date || t.end_date >= t0))
    || (lastFp[t.id] && Date.now() - Date.parse(lastFp[t.id]) < 7 * 86400000));
  const countByOwner = {};
  trips.forEach(t => { countByOwner[t.owner_id] = (countByOwner[t.owner_id] || 0) + 1; });
  const countries = {};
  fps.forEach(f => { if (f.country_code) countries[f.country_code] = (countries[f.country_code] || 0) + 1; });

  view.innerHTML = `
    <div class="searchbox" style="margin-bottom:6px"><input id="q" placeholder="Personen & Reisen suchen" type="search"></div>
    <div id="results"></div>
    <div id="sections">
      <h1 style="font-size:30px;margin:18px 0 0">${SOCIAL ? 'Entdecken' : 'Suchen & Stöbern'}</h1>
      ${onTheRoad.length ? `<div class="section-title">Aktuell unterwegs</div><div class="hscroll">${onTheRoad.map(tripCard).join('')}</div>` : ''}
      ${!SOCIAL && members.length < 2 ? '' : `<div class="section-title">${SOCIAL ? 'Mein Kreis' : 'Mitreisende'} <small>${members.length} Mitglied${members.length === 1 ? '' : 'er'}</small></div>
      <div class="hscroll">${members.map(m => `<a class="member" href="#/u/${m.id}">${avatar(m, 'lg')}<b>${esc(m.display_name)}</b><small>${countByOwner[m.id] || 0} Reise${countByOwner[m.id] === 1 ? '' : 'n'}</small></a>`).join('')}</div>`}
      ${store.mode === 'cloud' ? '<p class="hint">Neue Mitglieder lädst du im Supabase-Dashboard unter Authentication → Users → „Invite user“ ein.</p>' : ''}
      ${Object.keys(countries).length ? `<div class="section-title">${SOCIAL ? 'Länder im Kreis' : 'Länder'}</div><div style="display:flex;flex-wrap:wrap;gap:8px">${Object.entries(countries).sort((a, b) => b[1] - a[1]).map(([c, n]) => `<span class="chip">${geo.flag(c)} ${esc(geo.countryName(c))} · ${n}</span>`).join('')}</div>` : ''}
      <div class="section-title">Alle Reisen</div>
      ${trips.length ? `<div class="trip-grid">${trips.map(tripCard).join('')}</div>` : '<div class="empty"><p>Noch keine Reisen im Kreis.</p></div>'}
    </div>`;

  $('#q').oninput = e => {
    const q = e.target.value.trim().toLowerCase();
    $('#sections').hidden = !!q;
    if (!q) { $('#results').innerHTML = ''; return; }
    const ms = members.filter(m => m.display_name.toLowerCase().includes(q));
    const ts = trips.filter(t => (t.title + ' ' + (t.description || '') + ' ' + (catInfo(t.category)?.label || '')).toLowerCase().includes(q));
    const fs = fps.filter(f => (f.title + ' ' + (f.place_name || '')).toLowerCase().includes(q)).slice(0, 20);
    $('#results').innerHTML = `
      ${ms.map(m => `<a class="list-item" href="#/u/${m.id}">${avatar(m)}<span class="txt"><b>${esc(m.display_name)}</b><small>Mitglied</small></span></a>`).join('')}
      ${ts.map(t => `<a class="list-item" href="#/reise/${t.id}"><span class="thumb" style="${bgStyle(t.cover_url, t.id)}"></span><span class="txt"><b>${esc(t.title)}</b><small>Reise · ${esc(t.owner?.display_name)}</small></span></a>`).join('')}
      ${fs.map(f => `<a class="list-item" href="#/footprint/${f.id}"><span class="thumb" style="${f.photos[0] ? `background-image:url('${f.photos[0].url}')` : ''}">${f.photos[0] ? '' : '📍'}</span><span class="txt"><b>${esc(f.title)}</b><small>Footprint · ${esc(f.place_name || '')}</small></span></a>`).join('')}
      ${!ms.length && !ts.length && !fs.length ? '<p class="hint" style="text-align:center;margin-top:20px">Nichts gefunden.</p>' : ''}`;
  };
}

// ---------------------------------------------------------------------
//  Start
// ---------------------------------------------------------------------
(async function boot() {
  view.innerHTML = '<div class="spinner"></div>';
  try {
    await store.init();
    if (await store.session()) me = await store.me();
    tracker.resume();
  } catch (e) {
    view.innerHTML = `<div class="empty"><div class="art">⚠️</div><h2>Start fehlgeschlagen</h2><p>${esc(e.message)}</p></div>`;
    return;
  }
  if (!SOCIAL) {
    const t = $('#tabs a[data-tab="entdecken"]');
    t.href = '#/statistik'; t.dataset.tab = 'statistik';
    t.innerHTML = `${I.chart}<span>Statistik</span>`;
  }
  window.addEventListener('hashchange', async () => {
    if (!me && (await store.session())) me = await store.me();
    route();
  });
  if (!location.hash) location.replace('#/start');
  route();
  if (SOCIAL) {
    setInterval(() => { if (document.visibilityState === 'visible' && me) refreshBadge(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && me) refreshBadge(); });
  } else setInterval(refreshSyncBar, 60000);
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
