// =====================================================================
//  Erinnerungen teilen: Routen-Karte als Bild, Reisebuch (PDF),
//  Reise als einzelne Webseite (HTML) und Flyover-Video.
//  Alles läuft auf dem Gerät – ohne Server.
// =====================================================================
import * as geo from './geo.js';

const TILE_URL = (z, x, y) => `https://${'abcd'[(x + y) % 4]}.basemaps.cartocdn.com/dark_all/${z}/${x}/${y}.png`;
const C = { bg: '#16202b', land: '#2c323a', border: '#4a525d', route: '#4fc3b0', accent: '#ffb547', text: '#f2f0eb', muted: '#a3a7ae', gap: '#a3a7ae' };
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// ---------------------------------------------------------------------
//  Hilfen
// ---------------------------------------------------------------------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDate = d => d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
const fmtShort = d => new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtTime = d => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
export const slug = s => (String(s || 'reise').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'reise');

function loadScript(src) {
  return new Promise((res, rej) => {
    if ([...document.scripts].some(s => s.src.endsWith(src))) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error(`${src} konnte nicht geladen werden`));
    document.head.append(s);
  });
}

async function urlToBitmap(url) {
  try {
    const blob = await (await fetch(url)).blob();
    return await createImageBitmap(blob);
  } catch { return null; }
}

// Bild auf Seitenverhältnis zuschneiden → JPEG-DataURL
function cropToDataUrl(img, aspect, maxW = 1400, quality = 0.84) {
  const iw = img.width, ih = img.height;
  let sw = iw, sh = iw / aspect;
  if (sh > ih) { sh = ih; sw = ih * aspect; }
  const sx = (iw - sw) / 2, sy = (ih - sh) / 2;
  const w = Math.min(maxW, Math.round(sw)), h = Math.round(w / aspect);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return c.toDataURL('image/jpeg', quality);
}
function scaleToDataUrl(img, maxW = 1280, quality = 0.8) {
  const s = Math.min(1, maxW / img.width);
  const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function wrapLines(ctx, text, maxW, maxLines = 99) {
  const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    if (lines.length >= maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + ' …';
  return lines;
}

// ---------------------------------------------------------------------
//  Reisedaten sammeln
// ---------------------------------------------------------------------
export async function tripBundle(store, tripId) {
  const trip = await store.getTrip(tripId);
  if (!trip) throw new Error('Reise nicht gefunden');
  const fps = (await store.listFootprints({ tripId })).sort((a, b) => a.taken_at.localeCompare(b.taken_at));
  const track = await store.getTrack(tripId);
  const geoFps = fps.filter(f => f.lat != null);
  const route = track.length > 1
    ? track.map(p => ({ lat: p.lat, lng: p.lng, t: p.recorded_at }))
    : geoFps.map(f => ({ lat: f.lat, lng: f.lng, t: f.taken_at }));
  const countries = [...new Set(fps.map(f => f.country_code).filter(Boolean))];
  const km = geo.pathKm(route);
  const first = trip.start_date || fps[0]?.taken_at?.slice(0, 10);
  const last = trip.end_date || fps[fps.length - 1]?.taken_at?.slice(0, 10) || first;
  const days = first ? Math.max(1, Math.round((Date.parse(last) - Date.parse(first)) / 86400000) + 1) : 0;
  const authors = [...new Set(fps.map(f => f.author?.display_name).filter(Boolean))];
  return { trip, fps, geoFps, track, route, countries, km, days, first, last, authors, photoCount: fps.reduce((s, f) => s + f.photos.length, 0) };
}

async function loadPhotos(bundle, onProgress = () => {}) {
  const out = new Map(); // photoId -> ImageBitmap
  const all = bundle.fps.flatMap(f => f.photos);
  let i = 0;
  for (const ph of all) {
    const bmp = await urlToBitmap(ph.url);
    if (bmp) out.set(ph.id, bmp);
    onProgress(++i / Math.max(1, all.length));
  }
  return out;
}

// ---------------------------------------------------------------------
//  Karte rendern (Web-Mercator, Kacheln wenn möglich, sonst Umrisse)
// ---------------------------------------------------------------------
const mx = (lng, z) => (lng + 180) / 360 * 256 * 2 ** z;
const my = (lat, z) => {
  const r = Math.max(-85, Math.min(85, lat)) * Math.PI / 180;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 256 * 2 ** z;
};

function chooseZoom(pts, maxW, maxH, maxZ = 15) {
  const lats = pts.map(p => p.lat), lngs = pts.map(p => p.lng);
  for (let z = maxZ; z >= 1; z--) {
    const w = mx(Math.max(...lngs), z) - mx(Math.min(...lngs), z);
    const h = my(Math.min(...lats), z) - my(Math.max(...lats), z);
    if (w <= maxW && h <= maxH) return z;
  }
  return 1;
}

async function fetchTile(z, x, y, timeoutMs = 6000) {
  const n = 2 ** z;
  const xx = ((x % n) + n) % n;
  if (y < 0 || y >= n) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(TILE_URL(z, xx, y), { mode: 'cors', signal: ctrl.signal });
    if (!r.ok) return null;
    return await createImageBitmap(await r.blob());
  } catch { return null; } finally { clearTimeout(timer); }
}

async function drawOutlines(ctx, z, x0, y0, w, h) {
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
  // dezentes Gradnetz
  ctx.strokeStyle = 'rgba(255,255,255,.04)'; ctx.lineWidth = 1;
  for (let lng = -180; lng <= 180; lng += 10) { const x = mx(lng, z) - x0; if (x >= 0 && x <= w) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); } }
  for (let lat = -80; lat <= 80; lat += 10) { const y = my(lat, z) - y0; if (y >= 0 && y <= h) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); } }
  try {
    const { features } = await geo.getWorld();
    ctx.fillStyle = C.land; ctx.strokeStyle = C.border; ctx.lineWidth = 1;
    for (const f of features) {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      ctx.beginPath();
      for (const poly of polys) for (const ring of poly) {
        ring.forEach(([lng, lat], i) => { const x = mx(lng, z) - x0, y = my(lat, z) - y0; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
        ctx.closePath();
      }
      ctx.fill('evenodd'); ctx.stroke();
    }
  } catch { /* ohne Umrisse */ }
}

// Grundkarte: Kartenausschnitt w×h px, Route darin mit Rand eingepasst
export async function renderBase(pts, w, h, { pad = 60, maxZ = 15, tiles = true, onProgress = () => {} } = {}) {
  const [padX, padY] = Array.isArray(pad) ? pad : [pad, pad];
  const z = pts.length > 1 ? chooseZoom(pts, w - 2 * padX, h - 2 * padY, maxZ) : 12;
  const cx = (Math.min(...pts.map(p => mx(p.lng, z))) + Math.max(...pts.map(p => mx(p.lng, z)))) / 2;
  const cy = (Math.min(...pts.map(p => my(p.lat, z))) + Math.max(...pts.map(p => my(p.lat, z)))) / 2;
  const x0 = Math.round(cx - w / 2), y0 = Math.round(cy - h / 2);
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  await drawOutlines(ctx, z, x0, y0, w, h);
  let ok = 0, total = 0;
  if (tiles && navigator.onLine !== false) {
    const jobs = [];
    for (let tx = Math.floor(x0 / 256); tx <= Math.floor((x0 + w) / 256); tx++)
      for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + h) / 256); ty++) jobs.push([tx, ty]);
    total = jobs.length;
    let done = 0;
    const worker = async () => {
      while (jobs.length) {
        const [tx, ty] = jobs.shift();
        const bmp = await fetchTile(z, tx, ty);
        if (bmp) { ctx.drawImage(bmp, tx * 256 - x0, ty * 256 - y0); ok++; }
        onProgress(++done / total);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
  }
  const usedTiles = ok > 0;
  return {
    canvas, z, x0, y0, usedTiles,
    project: p => [mx(p.lng, z) - x0, my(p.lat, z) - y0],
    attribution: usedTiles ? '© OpenStreetMap © CARTO' : 'Karte: Natural Earth',
  };
}

function splitGaps(route) {
  const segs = [[route[0]]], gaps = [];
  for (let i = 1; i < route.length; i++) {
    const dt = route[i].t && route[i - 1].t ? (Date.parse(route[i].t) - Date.parse(route[i - 1].t)) / 60000 : 0;
    // Pause = länger als 10 Min. ohne Punkt UND über 1 km weiter (Stillstand erzeugt bewusst keine Punkte)
    if (dt > 10 && geo.distanceM(route[i - 1], route[i]) > 1000) { gaps.push([route[i - 1], route[i]]); segs.push([route[i]]); } else segs[segs.length - 1].push(route[i]);
  }
  return { segs, gaps };
}

function drawRoute(ctx, route, project, { width = 6, upto = Infinity, alpha = 1 } = {}) {
  if (route.length < 2) return;
  const { segs, gaps } = splitGaps(route.slice(0, Math.max(2, Math.min(route.length, upto))));
  ctx.save(); ctx.globalAlpha = alpha; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  for (const sg of segs) {
    if (sg.length < 2) continue;
    ctx.beginPath(); sg.forEach((p, i) => { const [x, y] = project(p); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = width + 4; ctx.stroke();
    ctx.strokeStyle = C.route; ctx.lineWidth = width; ctx.stroke();
  }
  ctx.setLineDash([width * 0.8, width * 1.8]);
  for (const [a, b] of gaps) {
    ctx.beginPath(); const [x1, y1] = project(a), [x2, y2] = project(b);
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = C.gap; ctx.lineWidth = width * 0.6; ctx.stroke();
  }
  ctx.restore();
}

function drawPin(ctx, x, y, label, r = 16) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r + 3, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = C.accent; ctx.fill();
  if (label != null) { ctx.fillStyle = '#2a1a00'; ctx.font = `800 ${Math.round(r * 1.05)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(label), x, y + 1); }
  ctx.restore();
}

// Fertiges Kartenbild mit Route und nummerierten Stationen
export async function renderRouteImage(bundle, w = 1400, h = 1000, opts = {}) {
  const pts = bundle.route.length ? bundle.route : bundle.geoFps;
  if (!pts.length) return null;
  const base = await renderBase(pts, w, h, { pad: Math.round(Math.min(w, h) * 0.1), ...opts });
  const ctx = base.canvas.getContext('2d');
  drawRoute(ctx, bundle.route, base.project, { width: Math.max(4, w / 260) });
  bundle.geoFps.forEach((f, i) => { const [x, y] = base.project(f); drawPin(ctx, x, y, i + 1, Math.max(12, w / 90)); });
  ctx.font = `500 ${Math.max(12, Math.round(w / 110))}px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.65)'; ctx.textAlign = 'right';
  ctx.fillText(base.attribution, w - 10, h - 10);
  return base.canvas;
}

// ---------------------------------------------------------------------
//  Reisebuch als PDF (A5)
// ---------------------------------------------------------------------
// Standardschrift im PDF kennt nur Latin-1 (+ ein paar Zeichen): Rest ersetzen
const pdfText = s => String(s ?? '')
  .replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}]/gu, '')
  .replace(/[‘’‚]/g, "'").replace(/[“”„]/g, '"')
  .replace(/[–—]/g, '-').replace(/…/g, '...').replace(/ /g, ' ')
  .replace(/[^\x00-\xFF€]/g, '');

export async function buildPdf(store, tripId, onProgress = () => {}) {
  await loadScript('vendor/jspdf.umd.min.js');
  const { jsPDF } = window.jspdf;
  const b = await tripBundle(store, tripId);
  onProgress(0.05, 'Fotos werden geladen …');
  const photos = await loadPhotos(b, p => onProgress(0.05 + p * 0.45, 'Fotos werden geladen …'));
  onProgress(0.5, 'Karte wird gezeichnet …');
  const mapCanvas = await renderRouteImage(b, 1400, 1150);

  const doc = new jsPDF({ unit: 'mm', format: 'a5', orientation: 'portrait', compress: true });
  const W = 148, H = 210, M = 12;
  const ink = [24, 26, 30], grey = [110, 114, 120], accent = [214, 140, 30];
  const footer = n => { doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...grey); doc.text(pdfText(`${b.trip.title}  ·  ${n}`), W / 2, H - 6, { align: 'center' }); };
  let page = 1;

  // --- Titelseite ---
  const coverFp = b.fps.find(f => f.photos.length);
  const coverImg = coverFp && photos.get(coverFp.photos[0].id);
  if (coverImg) doc.addImage(cropToDataUrl(coverImg, W / 128), 'JPEG', 0, 0, W, 128, undefined, 'FAST');
  else { doc.setFillColor(30, 36, 44); doc.rect(0, 0, W, 128, 'F'); }
  doc.setFillColor(...accent); doc.rect(M, 136, 18, 1.4, 'F');
  doc.setTextColor(...ink); doc.setFont('helvetica', 'bold'); doc.setFontSize(24);
  const tl = doc.splitTextToSize(pdfText(b.trip.title), W - 2 * M);
  doc.text(tl.slice(0, 3), M, 148);
  let y = 148 + tl.slice(0, 3).length * 9;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(...grey);
  const range = b.first ? (b.last && b.last !== b.first ? `${fmtDate(b.first)} - ${fmtDate(b.last)}` : fmtDate(b.first)) : '';
  if (range) { doc.text(pdfText(range), M, y); y += 7; }
  doc.setTextColor(...ink); doc.setFontSize(10.5);
  doc.text(pdfText(`${b.fps.length} Footprints  ·  ${b.countries.length} ${b.countries.length === 1 ? 'Land' : 'Länder'}  ·  ${Math.round(b.km).toLocaleString('de-DE')} km  ·  ${b.days} ${b.days === 1 ? 'Tag' : 'Tage'}`), M, y); y += 6;
  if (b.authors.length) { doc.setTextColor(...grey); doc.text(pdfText(`Mit ${b.authors.join(', ')}`), M, y); }
  if (b.trip.description) {
    doc.setFontSize(10); doc.setTextColor(...ink);
    const dl = doc.splitTextToSize(pdfText(b.trip.description), W - 2 * M);
    doc.text(dl.slice(0, 4), M, Math.min(y + 9, 186));
  }
  doc.setFontSize(8); doc.setTextColor(...grey); doc.text('Wegspur', W - M, H - 8, { align: 'right' });

  // --- Karte & Stationen ---
  if (mapCanvas) {
    doc.addPage(); page++;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.setTextColor(...ink); doc.text('Die Route', M, M + 6);
    const mw = W - 2 * M, mh = mw * mapCanvas.height / mapCanvas.width;
    doc.addImage(mapCanvas.toDataURL('image/jpeg', 0.86), 'JPEG', M, M + 11, mw, mh, undefined, 'FAST');
    y = M + 11 + mh + 8;
    doc.setFontSize(9);
    b.geoFps.forEach((f, i) => {
      if (y > H - 14) { footer(page); doc.addPage(); page++; y = M + 6; }
      doc.setFont('helvetica', 'bold'); doc.setTextColor(...accent); doc.text(String(i + 1), M, y);
      doc.setTextColor(...ink); doc.text(pdfText(f.title).slice(0, 48), M + 7, y);
      doc.setFont('helvetica', 'normal'); doc.setTextColor(...grey);
      doc.text(pdfText(`${f.place_name || ''}${f.place_name ? '  ·  ' : ''}${fmtShort(f.taken_at)}`), W - M, y, { align: 'right' });
      y += 5.4;
    });
    footer(page);
  }

  // --- Eine Seite je Footprint ---
  const stopNo = new Map(b.geoFps.map((f, i) => [f.id, i + 1]));
  for (const [idx, f] of b.fps.entries()) {
    onProgress(0.6 + 0.38 * idx / Math.max(1, b.fps.length), 'Seiten werden gesetzt …');
    doc.addPage(); page++;
    y = M + 4;
    const imgs = f.photos.map(p => photos.get(p.id)).filter(Boolean);
    if (imgs[0]) {
      const iw = W - 2 * M, ih = iw * 0.75;
      doc.addImage(cropToDataUrl(imgs[0], 4 / 3), 'JPEG', M, y, iw, ih, undefined, 'FAST');
      y += ih + 3;
      if (imgs.length > 1) {
        const gap = 3, tw = (iw - gap * 2) / 3, th = tw * 0.75;
        imgs.slice(1, 4).forEach((im, i) => doc.addImage(cropToDataUrl(im, 4 / 3, 700), 'JPEG', M + i * (tw + gap), y, tw, th, undefined, 'FAST'));
        y += th + 3;
      }
      y += 4;
    }
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor(...ink);
    const head = doc.splitTextToSize(pdfText((stopNo.has(f.id) ? `${stopNo.get(f.id)}. ` : '') + f.title), W - 2 * M);
    doc.text(head, M, y + 4); y += 4 + head.length * 6.2;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...grey);
    const meta = [fmtDate(f.taken_at) + ', ' + fmtTime(f.taken_at) + ' Uhr', f.place_name, f.country_code ? geo.countryName(f.country_code) : '', b.authors.length > 1 ? f.author?.display_name : ''].filter(Boolean).join('  ·  ');
    doc.text(doc.splitTextToSize(pdfText(meta), W - 2 * M), M, y); y += 7;
    if (f.body) {
      doc.setFontSize(10.5); doc.setTextColor(...ink);
      const lines = doc.splitTextToSize(pdfText(f.body), W - 2 * M);
      for (const line of lines) {
        if (y > H - 14) { footer(page); doc.addPage(); page++; y = M + 6; }
        doc.text(line, M, y); y += 5.1;
      }
    }
    footer(page);
  }

  // --- Schluss ---
  doc.addPage(); page++;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...ink); doc.text('Bis zur nächsten Reise.', W / 2, H / 2 - 6, { align: 'center' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...grey);
  doc.text(pdfText(`Erstellt mit Wegspur am ${fmtDate(new Date().toISOString())}`), W / 2, H / 2 + 3, { align: 'center' });
  onProgress(1, 'Fertig');
  return { blob: doc.output('blob'), pages: page, filename: `reisebuch-${slug(b.trip.title)}.pdf` };
}

// ---------------------------------------------------------------------
//  Reise als einzelne Webseite (HTML mit eingebetteten Fotos)
// ---------------------------------------------------------------------
export async function buildHtml(store, tripId, onProgress = () => {}) {
  const b = await tripBundle(store, tripId);
  onProgress(0.05, 'Fotos werden geladen …');
  const photos = await loadPhotos(b, p => onProgress(0.05 + p * 0.5, 'Fotos werden geladen …'));
  onProgress(0.6, 'Karte wird gezeichnet …');
  const mapCanvas = await renderRouteImage(b, 1200, 900);
  const coverFp = b.fps.find(f => f.photos.length);
  const coverImg = coverFp && photos.get(coverFp.photos[0].id);
  const range = b.first ? (b.last && b.last !== b.first ? `${fmtDate(b.first)} – ${fmtDate(b.last)}` : fmtDate(b.first)) : '';
  const stopNo = new Map(b.geoFps.map((f, i) => [f.id, i + 1]));
  onProgress(0.75, 'Seite wird gebaut …');
  const cards = b.fps.map(f => {
    const imgs = f.photos.map(p => photos.get(p.id)).filter(Boolean).map(im => scaleToDataUrl(im, 1280, 0.8));
    const place = [f.place_name, f.country_code ? `${geo.flag(f.country_code)} ${geo.countryName(f.country_code)}` : ''].filter(Boolean).join(' · ');
    return `<article class="fp">
      ${imgs.length ? `<div class="gal">${imgs.map(src => `<img src="${src}" alt="" loading="lazy">`).join('')}</div>${imgs.length > 1 ? `<div class="cnt">${imgs.length} Fotos – wischen</div>` : ''}` : ''}
      <div class="in"><div class="meta">${stopNo.has(f.id) ? `<span class="no">${stopNo.get(f.id)}</span>` : ''}${esc(fmtDate(f.taken_at))}, ${esc(fmtTime(f.taken_at))} Uhr${b.authors.length > 1 ? ` · ${esc(f.author?.display_name)}` : ''}</div>
      <h2>${esc(f.title)}</h2>${place ? `<div class="place">📍 ${esc(place)}</div>` : ''}
      ${f.body ? `<p>${esc(f.body)}</p>` : ''}</div></article>`;
  }).join('\n');

  const html = `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(b.trip.title)} – Reise</title>
<style>
:root{color-scheme:dark;--bg:#121417;--s:#1c1f24;--t:#f2f0eb;--m:#a3a7ae;--a:#ffb547;--teal:#4fc3b0}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--t);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.hero{position:relative;height:min(62vh,520px);background:#222 center/cover}.hero::after{content:"";position:absolute;inset:0;background:linear-gradient(transparent 40%,var(--bg))}
.wrap{max-width:720px;margin:0 auto;padding:0 18px 60px}
h1{font-size:clamp(30px,7vw,46px);line-height:1.08;margin:-70px 0 8px;position:relative;z-index:1;text-wrap:balance}
.sub{color:var(--m);margin-bottom:18px}.desc{white-space:pre-line;color:#ddd}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid #2f343c;border-bottom:1px solid #2f343c;margin:20px 0}
.stats div{text-align:center;padding:12px 4px}.stats b{display:block;font-size:22px}.stats span{font-size:12px;color:var(--m)}
.map{width:100%;border-radius:18px;display:block;margin:10px 0 28px}
h3{font-size:20px;margin:28px 0 14px}
.fp{background:var(--s);border-radius:18px;overflow:hidden;margin:0 0 18px;position:relative}
.gal{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none}.gal::-webkit-scrollbar{display:none}
.gal img{flex:none;width:100%;aspect-ratio:4/3;object-fit:cover;scroll-snap-align:center;display:block}
.cnt{position:absolute;top:10px;right:10px;background:rgba(0,0,0,.6);border-radius:99px;padding:3px 10px;font-size:12px}
.in{padding:14px 16px 16px}.meta{color:var(--m);font-size:13px;display:flex;align-items:center;gap:8px}
.no{background:var(--a);color:#2a1a00;font-weight:800;border-radius:99px;min-width:22px;height:22px;display:inline-grid;place-items:center;font-size:12px;padding:0 6px}
h2{font-size:21px;margin:6px 0 2px;line-height:1.25}.place{color:var(--m);font-size:14px}
.fp p{white-space:pre-line;margin:10px 0 0;color:#e4e2dc}
footer{color:var(--m);font-size:13px;text-align:center;margin-top:30px}
@media(max-width:420px){.stats b{font-size:18px}}
</style></head><body>
<div class="hero" style="${coverImg ? `background-image:url('${cropToDataUrl(coverImg, 16 / 10, 1600, 0.82)}')` : 'background:linear-gradient(135deg,#2b4a5a,#1a2430)'}"></div>
<div class="wrap">
<h1>${esc(b.trip.title)}</h1>
<div class="sub">${esc(range)}${b.authors.length ? ` · mit ${esc(b.authors.join(', '))}` : ''}</div>
${b.trip.description ? `<p class="desc">${esc(b.trip.description)}</p>` : ''}
<div class="stats"><div><b>${b.fps.length}</b><span>Footprints</span></div><div><b>${b.countries.length}</b><span>Länder</span></div><div><b>${Math.round(b.km).toLocaleString('de-DE')}</b><span>km</span></div><div><b>${b.days}</b><span>Tage</span></div></div>
${mapCanvas ? `<img class="map" src="${mapCanvas.toDataURL('image/jpeg', 0.85)}" alt="Karte der Route">` : ''}
<h3>Unterwegs</h3>
${cards}
<footer>Erstellt mit Wegspur · ${esc(fmtDate(new Date().toISOString()))}<br>Diese Datei funktioniert offline – einfach im Browser öffnen.</footer>
</div></body></html>`;
  onProgress(1, 'Fertig');
  return { blob: new Blob([html], { type: 'text/html' }), filename: `reise-${slug(b.trip.title)}.html` };
}

// ---------------------------------------------------------------------
//  Musik & Soundeffekte (CC0, siehe music/CREDITS.md)
// ---------------------------------------------------------------------
export const MUSIC = [
  { id: 'exploration', title: 'Exploration', artist: 'johnclark', mood: 'Akustikgitarre, Aufbruch' },
  { id: 'etirwer', title: 'Etirwer', artist: 'Kistol', mood: 'Nylongitarre, entspannt' },
  { id: 'champ-de-tournesol', title: 'Champ de tournesol', artist: 'Komiku', mood: 'luftig, fröhlich' },
  { id: 'a-small-fire-will-do', title: 'A Small Fire Will Do', artist: 'Trex0n', mood: 'Lagerfeuer, ruhig' },
  { id: 'sunset-plains', title: 'Sunset Plains', artist: 'Yoiyami', mood: 'weit, Sonnenuntergang' },
  { id: 'morning-sky', title: 'Morning Sky', artist: 'Centurion_of_war', mood: 'Morgen, sanft' },
  { id: 'apple-cider', title: 'Apple Cider', artist: 'Zane Little Music', mood: 'gemütlich, verspielt' },
];
export const musicUrl = id => `music/${id}.mp3`;

// Automatisch: jedes Mal ein anderes Stück (nicht das zuletzt benutzte)
export function autoMusic() {
  let last = null; try { last = localStorage.getItem('wegspur.lastMusic'); } catch {}
  const pool = MUSIC.filter(m => m.id !== last);
  const pick = pool[Math.floor(Math.random() * pool.length)];
  try { localStorage.setItem('wegspur.lastMusic', pick.id); } catch {}
  return pick;
}

let actx = null;
// Muss direkt im Klick aufgerufen werden (iPhone erlaubt Ton nur nach Fingertipp)
export function audioContext() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!actx || actx.state === 'closed') actx = new AC();
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  return actx;
}
const bufCache = new Map();
export async function loadAudio(src) {
  const ctx = audioContext(); if (!ctx) return null;
  const key = typeof src === 'string' ? src : src;
  if (bufCache.has(key)) return bufCache.get(key);
  const ab = typeof src === 'string' ? await (await fetch(src)).arrayBuffer() : await src.arrayBuffer();
  const buf = await new Promise((res, rej) => {
    const p = ctx.decodeAudioData(ab, res, rej);
    if (p?.then) p.then(res, rej);
  }).catch(() => { throw new Error('Diese Audiodatei kann der Browser nicht abspielen.'); });
  if (typeof src === 'string') bufCache.set(key, buf);
  return buf;
}

function chime(ctx, out, t, vol = 0.11) {
  [[880, 1], [1318.5, 0.6], [1760, 0.3]].forEach(([f, a]) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * a, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    o.connect(g).connect(out); o.start(t); o.stop(t + 1.5);
  });
}
let noiseBuf = null;
function whoosh(ctx, out, t, dur = 1, vol = 0.07) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf; bp.type = 'bandpass'; bp.Q.value = 0.9;
  bp.frequency.setValueAtTime(350, t); bp.frequency.exponentialRampToValueAtTime(1800, t + dur * 0.55); bp.frequency.exponentialRampToValueAtTime(500, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.45); g.gain.linearRampToValueAtTime(0, t + dur);
  src.connect(bp).connect(g).connect(out); src.start(t); src.stop(t + dur + 0.05);
}

// ---------------------------------------------------------------------
//  Flyover-Video
// ---------------------------------------------------------------------
export function pickVideoType(withAudio = false) {
  if (!window.MediaRecorder) return null;
  const types = [
    // MP4 bevorzugt (spielt überall, auch auf dem iPhone und in WhatsApp); AAC-Ton zuerst, sonst Opus
    ...(withAudio ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,opus', 'video/mp4;codecs=avc1,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus'] : []),
    'video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return types.find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || null;
}

export async function createFlyover(store, tripId, canvas, { landscape = false, onProgress = () => {} } = {}) {
  const b = await tripBundle(store, tripId);
  const route = b.route.length > 1 ? b.route : null;
  if (!route) throw new Error('Für ein Flyover-Video braucht die Reise eine aufgezeichnete Route oder mindestens zwei Footprints mit Ort.');
  const W = landscape ? 1280 : 720, H = landscape ? 720 : 1280;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  onProgress(0.05, 'Fotos werden geladen …');
  const photos = await loadPhotos(b, p => onProgress(0.05 + p * 0.35, 'Fotos werden geladen …'));
  // Grundkarte: Route passt in ~1,4 Bildbreiten → beim Mitfliegen wird ca. 1:1 gezeigt (scharf)
  onProgress(0.45, 'Karte wird geladen …');
  const fitW = W * 1.4, fitH = H * 1.4;
  const base = await renderBase(route, Math.round(fitW + W), Math.round(fitH + H), { pad: [Math.round(W / 2), Math.round(H / 2)], maxZ: 16, onProgress: p => onProgress(0.45 + p * 0.5, 'Karte wird geladen …') });

  // Route in Grundkarten-Pixel + kumulierte Länge
  const P = route.map(p => base.project(p));
  const cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const total = cum[cum.length - 1] || 1;
  const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  const bbox = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const overview = { cx: (bbox.x0 + bbox.x1) / 2, cy: (bbox.y0 + bbox.y1) / 2, s: Math.min(W / (bbox.x1 - bbox.x0 + W * 0.3), H / (bbox.y1 - bbox.y0 + H * 0.35), 1.6) };
  const followS = Math.max(overview.s * 1.6, Math.min(1.15, overview.s * 3));

  const pointAt = d => {
    let i = cum.findIndex(c => c >= d); if (i <= 0) return { xy: P[0], idx: 1 };
    const k = (d - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    return { xy: [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * k, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * k], idx: i };
  };

  // Stationen auf der Route verorten:
  //  – mit Ort: nächster Routenpunkt
  //  – ohne Ort: Routenpunkt mit der passendsten Uhrzeit
  const routeT = route.map(p => (p.t ? Date.parse(p.t) : NaN));
  const many = b.fps.length > 14;
  const maxImgs = many ? 2 : 4;
  const stops = b.fps.map(f => {
    let best = 0, xy;
    if (f.lat != null) {
      const [fx, fy] = base.project(f); xy = [fx, fy];
      let bd = Infinity;
      P.forEach(([x, y], i) => { const d = (x - fx) ** 2 + (y - fy) ** 2; if (d < bd) { bd = d; best = i; } });
    } else {
      const tf = Date.parse(f.taken_at);
      let bd = Infinity;
      routeT.forEach((t, i) => { if (!isNaN(t) && Math.abs(t - tf) < bd) { bd = Math.abs(t - tf); best = i; } });
      if (bd === Infinity) return null;
      xy = P[best];
    }
    const imgs = f.photos.map(ph => photos.get(ph.id)).filter(Boolean).slice(0, maxImgs);
    return { f, i: best, d: cum[best], xy, imgs, geo: f.lat != null };
  }).filter(Boolean);
  // Ohne Ort: zeitlich zwischen die benachbarten Stationen mit Ort klemmen
  const geoByTime = stops.filter(sp => sp.geo).sort((a, c) => a.f.taken_at.localeCompare(c.f.taken_at));
  for (const sp of stops.filter(x => !x.geo)) {
    const prev = [...geoByTime].reverse().find(g => g.f.taken_at <= sp.f.taken_at);
    const next = geoByTime.find(g => g.f.taken_at > sp.f.taken_at);
    const lo = prev ? prev.d : 0, hi = next ? next.d : total;
    if (lo <= hi) sp.d = Math.min(hi, Math.max(lo, sp.d));
    if (prev && sp.d === prev.d) sp.xy = prev.xy; else if (next && sp.d === next.d) sp.xy = next.xy; else sp.xy = pointAt(sp.d).xy;
  }
  stops.sort((a, c) => a.d - c.d || a.f.taken_at.localeCompare(c.f.taken_at));
  let pinCount = 0;
  stops.forEach(sp => { if (sp.geo) sp.no = ++pinCount; });

  // Vollbild-Momente: erste und letzte Station mit Foto + die mit den meisten Fotos (max. 3)
  const withImgs = stops.filter(sp => sp.imgs.length);
  const fullSet = new Set();
  if (withImgs.length) {
    fullSet.add(withImgs[0]);
    if (withImgs.length > 2) fullSet.add(withImgs[withImgs.length - 1]);
    const richest = [...withImgs].sort((a, c) => c.imgs.length - a.imgs.length)[0];
    if (richest.imgs.length >= 3 && withImgs.length > 3) fullSet.add(richest);
  }

  // Ablauf (Sekunden)
  const perPhoto = many ? 1.3 : 1.7;
  const stopDur = sp => Math.min(7, (many ? 2.2 : 2.8) + perPhoto * Math.max(0, sp.imgs.length - 1));
  const travel = Math.min(26, Math.max(7, 5 + stops.length * 0.8));
  const seq = [{ type: 'intro', dur: 2.6 }];
  let at = 0;
  const marks = [...stops.map(sp => sp.d), total];
  for (const [k, m] of marks.entries()) {
    const len = m - at;
    if (len > total * 0.003) seq.push({ type: 'move', from: at, to: m, dur: Math.max(0.9, travel * len / total) });
    if (k < stops.length) {
      const sp = stops[k];
      seq.push({ type: fullSet.has(sp) ? 'full' : 'stop', stop: sp, dur: stopDur(sp) + (fullSet.has(sp) ? 0.6 : 0) });
    }
    at = m;
  }
  seq.push({ type: 'outro', dur: 4.2 });
  let t0 = 0; for (const s of seq) { s.start = t0; t0 += s.dur; }
  const duration = t0;

  const ease = x => x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
  const clamp01 = x => Math.max(0, Math.min(1, x));

  let cam = { cx: overview.cx, cy: overview.cy, s: overview.s };
  let lastT = 0;

  function stateAt(t) {
    const seg = seq.find(s => t >= s.start && t < s.start + s.dur) || seq[seq.length - 1];
    const k = clamp01((t - seg.start) / seg.dur);
    let d = 0, target = { cx: overview.cx, cy: overview.cy, s: overview.s }, card = null, intro = 0, outro = 0;
    if (seg.type === 'intro') { d = 0; intro = 1; }
    else if (seg.type === 'move') { d = seg.from + (seg.to - seg.from) * ease(k); const p = pointAt(d).xy; target = { cx: p[0], cy: p[1], s: followS }; }
    else if (seg.type === 'stop' || seg.type === 'full') { d = seg.stop.d; target = { cx: seg.stop.xy[0], cy: seg.stop.xy[1] + (H * 0.16) / followS, s: followS * 1.08 }; card = { stop: seg.stop, k, dur: seg.dur, full: seg.type === 'full' }; }
    else { d = total; outro = k; }
    return { seg, k, d, target, card, intro, outro };
  }

  // Foto bildfüllend in einen Rahmen zeichnen (mit langsamem Zoom/Schwenk)
  function drawCover(im, x, y, w, h, zoom = 1, panX = 0) {
    const ar = w / h; let sw = im.width, sh = im.width / ar; if (sh > im.height) { sh = im.height; sw = sh * ar; }
    const zw = sw / zoom, zh = sh / zoom;
    const maxPan = (im.width - zw) / 2;
    ctx.drawImage(im, (im.width - zw) / 2 + panX * maxPan, (im.height - zh) / 2, zw, zh, x, y, w, h);
  }
  // Welche Fotos sind gerade zu sehen? (Überblendung zwischen den Fotos einer Station)
  function photoPhase(stop, k, dur) {
    const n = stop.imgs.length; if (!n) return [];
    const local = k * dur, slot = n > 1 ? dur / n : dur;
    const idx = Math.min(n - 1, Math.floor(local / slot));
    const into = local - idx * slot, fade = 0.4;
    const out = [{ im: stop.imgs[idx], a: 1, p: clamp01(local / dur), i: idx }];
    if (idx > 0 && into < fade) out.unshift({ im: stop.imgs[idx - 1], a: 1, p: clamp01(local / dur), i: idx - 1 }), out[1].a = into / fade;
    return out;
  }

  function drawFull(st) {
    const { stop, k, dur } = st.card;
    const local = k * dur, a = Math.min(clamp01(local / 0.55), clamp01((dur - local) / 0.5));
    if (a <= 0 || !stop.imgs.length) return;
    ctx.save(); ctx.globalAlpha = ease(a);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    for (const ph of photoPhase(stop, k, dur)) {
      ctx.save(); ctx.globalAlpha = ease(a) * ph.a;
      drawCover(ph.im, 0, 0, W, H, 1.02 + 0.09 * ph.p, (ph.i % 2 ? -1 : 1) * (ph.p - 0.5) * 0.5);
      ctx.restore();
    }
    const g = ctx.createLinearGradient(0, H * 0.55, 0, H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.78)');
    ctx.fillStyle = g; ctx.fillRect(0, H * 0.55, W, H * 0.45);
    const pad = Math.round(Math.min(W, H) * 0.07), lh = Math.round(Math.min(W, H) * (landscape ? 0.065 : 0.075));
    ctx.font = `800 ${lh}px ${FONT}`; ctx.fillStyle = C.text;
    const lines = wrapLines(ctx, stop.f.title, W - pad * 2, 2);
    let y = H - pad - lh * 0.9 - (lines.length - 1) * lh * 1.1;
    const slide = (1 - ease(clamp01(local / 0.8))) * 30;
    lines.forEach(l => { ctx.fillText(l, pad, y + slide); y += lh * 1.1; });
    ctx.font = `500 ${Math.round(lh * 0.5)}px ${FONT}`; ctx.fillStyle = 'rgba(242,240,235,.8)';
    const meta = [fmtShort(stop.f.taken_at), stop.f.place_name, stop.f.country_code ? geo.countryName(stop.f.country_code) : ''].filter(Boolean).join(' · ');
    ctx.fillText(wrapLines(ctx, meta, W - pad * 2, 1)[0] || '', pad, y - lh * 0.35 + slide);
    if (stop.imgs.length > 1) {
      const cur = photoPhase(stop, k, dur).slice(-1)[0].i;
      for (let i = 0; i < stop.imgs.length; i++) {
        ctx.beginPath(); ctx.arc(W - pad - (stop.imgs.length - 1 - i) * 18, pad, 5, 0, 7);
        ctx.fillStyle = i === cur ? '#fff' : 'rgba(255,255,255,.4)'; ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawCard(st) {
    const { stop, k, dur } = st.card;
    const tIn = clamp01((k * dur) / 0.45), tOut = clamp01((dur - k * dur) / 0.35), a = Math.min(tIn, tOut);
    if (a <= 0) return;
    const pad = Math.round(Math.min(W, H) * 0.05), cw = W - pad * 2;
    const cardW = landscape ? Math.round(W * 0.4) : cw;
    ctx.font = `700 ${Math.round(W * (landscape ? 0.03 : 0.052))}px ${FONT}`;
    const titleLines = wrapLines(ctx, stop.f.title, cardW - pad * 1.2, 2);
    const lh = Math.round(W * (landscape ? 0.032 : 0.062));
    const textH = pad * 0.8 + titleLines.length * lh + Math.round(lh * 0.95) + pad * 0.6;
    const ph = stop.imgs.length ? Math.round(Math.min(cardW * 0.62, H - pad * 2 - textH)) : 0;
    const chH = ph + textH;
    const cx = landscape ? W - cardW - pad : pad;
    const cy = H - chH - pad - (1 - ease(a)) * 60;
    ctx.save(); ctx.globalAlpha = a;
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 30;
    roundRect(ctx, cx, cy, cardW, chH, 26); ctx.fillStyle = 'rgba(22,24,28,.94)'; ctx.fill(); ctx.shadowBlur = 0;
    if (stop.imgs.length) {
      ctx.save(); roundRect(ctx, cx, cy, cardW, ph + 26, 26); ctx.clip();
      ctx.fillStyle = '#000'; ctx.fillRect(cx, cy, cardW, ph);
      for (const p of photoPhase(stop, k, dur)) {
        ctx.save(); ctx.globalAlpha = p.a;
        drawCover(p.im, cx, cy, cardW, ph, 1 + 0.07 * p.p); // leichter Ken-Burns-Effekt
        ctx.restore();
      }
      ctx.restore();
      if (stop.imgs.length > 1) { // Punkte: welches Foto gerade läuft
        const cur = photoPhase(stop, k, dur).slice(-1)[0].i;
        for (let i = 0; i < stop.imgs.length; i++) {
          ctx.beginPath(); ctx.arc(cx + cardW - pad * 0.6 - (stop.imgs.length - 1 - i) * 16, cy + pad * 0.6, 4.5, 0, 7);
          ctx.fillStyle = i === cur ? '#fff' : 'rgba(255,255,255,.45)'; ctx.fill();
        }
      }
    }
    let ty = cy + ph + pad * 0.8 + lh * 0.75;
    ctx.fillStyle = C.text; ctx.font = `700 ${Math.round(lh * 0.84)}px ${FONT}`;
    titleLines.forEach(l => { ctx.fillText(l, cx + pad * 0.6, ty); ty += lh; });
    ctx.fillStyle = C.muted; ctx.font = `500 ${Math.round(lh * 0.56)}px ${FONT}`;
    const meta = [fmtShort(stop.f.taken_at) + (stop.geo ? '' : ', ' + fmtTime(stop.f.taken_at) + ' Uhr'), stop.f.place_name, stop.f.country_code ? geo.countryName(stop.f.country_code) : ''].filter(Boolean).join(' · ');
    ctx.fillText(wrapLines(ctx, meta, cardW - pad * 1.2, 1)[0] || '', cx + pad * 0.6, ty - lh * 0.15);
    ctx.restore();
  }

  function drawTitle(alpha, sub) {
    if (alpha <= 0) return;
    ctx.save(); ctx.globalAlpha = alpha;
    const g = ctx.createLinearGradient(0, 0, 0, H * 0.45); g.addColorStop(0, 'rgba(10,12,15,.85)'); g.addColorStop(1, 'rgba(10,12,15,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.45);
    const pad = W * 0.07;
    ctx.fillStyle = C.accent; ctx.fillRect(pad, H * 0.075, W * 0.08, Math.max(4, W * 0.006));
    ctx.fillStyle = C.text; ctx.font = `800 ${Math.round(W * (landscape ? 0.045 : 0.075))}px ${FONT}`;
    const lines = wrapLines(ctx, b.trip.title, W - pad * 2, 3); let y = H * 0.075 + W * (landscape ? 0.06 : 0.1);
    lines.forEach(l => { ctx.fillText(l, pad, y); y += W * (landscape ? 0.052 : 0.085); });
    ctx.fillStyle = C.muted; ctx.font = `500 ${Math.round(W * (landscape ? 0.02 : 0.036))}px ${FONT}`;
    ctx.fillText(sub, pad, y + W * 0.01);
    ctx.restore();
  }

  function drawOutro(a) {
    if (a <= 0) return;
    ctx.save(); ctx.globalAlpha = ease(clamp01(a * 1.6));
    const g = ctx.createLinearGradient(0, H * 0.5, 0, H); g.addColorStop(0, 'rgba(10,12,15,0)'); g.addColorStop(1, 'rgba(10,12,15,.92)');
    ctx.fillStyle = g; ctx.fillRect(0, H * 0.5, W, H * 0.5);
    const items = [[Math.round(b.km).toLocaleString('de-DE'), 'km'], [String(b.fps.length), 'Footprints'], [String(b.days), b.days === 1 ? 'Tag' : 'Tage'], [String(b.countries.length), b.countries.length === 1 ? 'Land' : 'Länder']];
    const cw = W / items.length, y = H * (landscape ? 0.82 : 0.86);
    items.forEach(([v, l], i) => {
      ctx.textAlign = 'center'; ctx.fillStyle = C.accent; ctx.font = `800 ${Math.round(W * (landscape ? 0.04 : 0.07))}px ${FONT}`;
      ctx.fillText(v, cw * i + cw / 2, y);
      ctx.fillStyle = C.muted; ctx.font = `500 ${Math.round(W * (landscape ? 0.018 : 0.032))}px ${FONT}`;
      ctx.fillText(l, cw * i + cw / 2, y + W * (landscape ? 0.03 : 0.05));
    });
    ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(242,240,235,.7)'; ctx.font = `700 ${Math.round(W * (landscape ? 0.02 : 0.034))}px ${FONT}`;
    ctx.fillText('Wegspur', W / 2, H - W * (landscape ? 0.025 : 0.045));
    if (credit) {
      ctx.fillStyle = 'rgba(242,240,235,.45)'; ctx.font = `500 ${Math.round(W * (landscape ? 0.013 : 0.022))}px ${FONT}`;
      ctx.fillText(credit, W / 2, H - W * (landscape ? 0.052 : 0.09));
    }
    ctx.restore(); ctx.textAlign = 'left';
  }

  function render(t, dt) {
    const st = stateAt(t);
    // Kamera weich nachführen (bei Intro/Outro sanft auf Übersicht)
    const target = st.seg.type === 'outro' ? { cx: overview.cx, cy: overview.cy, s: overview.s } : st.target;
    const f = 1 - Math.exp(-dt * (st.seg.type === 'stop' ? 2.6 : st.seg.type === 'outro' ? 1.8 : 3.4));
    cam = { cx: cam.cx + (target.cx - cam.cx) * f, cy: cam.cy + (target.cy - cam.cy) * f, s: cam.s + (target.s - cam.s) * f };
    const s = cam.s, sx = cam.cx - W / (2 * s), sy = cam.cy - H / (2 * s);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(base.canvas, sx, sy, W / s, H / s, 0, 0, W, H);
    const proj = p => { const [x, y] = base.project(p); return [(x - sx) * s, (y - sy) * s]; };
    const lw = Math.max(5, W / 120);
    drawRoute(ctx, route, proj, { width: lw, alpha: 0.28 });
    const head = pointAt(st.d);
    const done = route.slice(0, head.idx);
    if (st.d > 0) {
      const hp = { lat: 0, lng: 0 }; // Kopf als Pixelpunkt anhängen
      const projDone = p => p === hp ? [(head.xy[0] - sx) * s, (head.xy[1] - sy) * s] : proj(p);
      drawRoute(ctx, [...done, Object.assign(hp, { t: done[done.length - 1]?.t })], projDone, { width: lw });
    }
    stops.forEach(sp => { if (sp.geo && sp.d <= st.d + 0.5) { const [x, y] = proj(sp.f); drawPin(ctx, x, y, sp.no, Math.max(13, W / 48)); } });
    if (st.seg.type !== 'intro' && st.seg.type !== 'outro') {
      const [hx, hy] = [(head.xy[0] - sx) * s, (head.xy[1] - sy) * s];
      const pulse = (Math.sin(t * 6) + 1) / 2;
      ctx.beginPath(); ctx.arc(hx, hy, lw * (2.2 + pulse * 1.4), 0, 7); ctx.fillStyle = 'rgba(79,195,176,.25)'; ctx.fill();
      ctx.beginPath(); ctx.arc(hx, hy, lw * 1.3, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(hx, hy, lw * 0.85, 0, 7); ctx.fillStyle = C.route; ctx.fill();
    }
    if (st.card) { if (st.card.full) drawFull(st); else drawCard(st); }
    const sub = [b.first ? fmtShort(b.first) : '', `${Math.round(b.km).toLocaleString('de-DE')} km`, `${stops.length} Orte`].filter(Boolean).join(' · ');
    drawTitle(st.seg.type === 'intro' ? Math.min(1, st.k * 3, (1 - st.k) * 4 + 0.15) : 0, sub);
    if (st.seg.type === 'outro') { drawTitle(ease(clamp01(st.k * 1.5)) * 0.95, sub); drawOutro(st.k); }
    ctx.font = `500 ${Math.round(W / 70)}px ${FONT}`; ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.textAlign = 'right';
    ctx.fillText(base.attribution, W - 10, H - 8); ctx.textAlign = 'left';
  }

  let raf = 0, playing = false, recorder = null, credit = '', audioNodes = [];
  const stopAudio = () => { audioNodes.forEach(n => { try { n.stop?.(); } catch {} try { n.disconnect(); } catch {} }); audioNodes = []; };
  const reset = () => { cam = { cx: overview.cx, cy: overview.cy, s: overview.s }; lastT = 0; };
  reset();
  render(0, 1);
  onProgress(1, 'Bereit');

  return {
    duration, usedTiles: base.usedTiles, stops: stops.length, photosShown: stops.reduce((n, sp) => n + sp.imgs.length, 0), fullMoments: fullSet.size,
    // audio: { buffer: AudioBuffer|null, sfx: bool, credit: 'Titel – Künstler' }
    play({ record = false, onTick = () => {}, audio = null } = {}) {
      return new Promise((resolve, reject) => {
        if (playing) return reject(new Error('Läuft bereits'));
        playing = true; reset();
        const chunks = [];
        let type = null;
        credit = audio?.credit || '';
        // ---- Ton vorbereiten ----
        const ac = audio && (audio.buffer || audio.sfx) ? audioContext() : null;
        let audioDest = null, master = null;
        if (ac) {
          master = ac.createGain(); master.gain.value = 1;
          master.connect(ac.destination);
          if (record && ac.createMediaStreamDestination) { audioDest = ac.createMediaStreamDestination(); master.connect(audioDest); }
          audioNodes.push(master);
        }
        const startAudio = () => {
          if (!ac) return;
          const t0 = ac.currentTime + 0.05;
          if (audio.buffer) {
            const src = ac.createBufferSource(), g = ac.createGain();
            src.buffer = audio.buffer; src.loop = true;
            g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.85, t0 + 1.2);
            g.gain.setValueAtTime(0.85, t0 + Math.max(1.3, duration - 2.6)); g.gain.linearRampToValueAtTime(0, t0 + duration + 0.2);
            src.connect(g).connect(master); src.start(t0);
            audioNodes.push(src, g);
          }
          if (audio.sfx) {
            for (const sgm of seq) {
              if (sgm.type === 'stop' || sgm.type === 'full') chime(ac, master, t0 + sgm.start + 0.12);
              if (sgm.type === 'move' && sgm.dur > 1.4) whoosh(ac, master, t0 + sgm.start, Math.min(1.6, sgm.dur * 0.6));
            }
          }
        };
        if (record) {
          type = pickVideoType(!!audioDest);
          if (!type || !canvas.captureStream) { playing = false; stopAudio(); return reject(new Error('Dieser Browser kann keine Videos aufnehmen.')); }
          const vStream = canvas.captureStream(30);
          const stream = new MediaStream([...vStream.getVideoTracks(), ...(audioDest ? audioDest.stream.getAudioTracks() : [])]);
          recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: landscape ? 7_000_000 : 6_000_000 });
          recorder.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
          recorder.onstop = () => {
            vStream.getTracks().forEach(tr => tr.stop());
            stopAudio();
            const blob = new Blob(chunks, { type: type.split(';')[0] });
            resolve({ blob, ext: type.includes('mp4') ? 'mp4' : 'webm', type: type.split(';')[0] });
          };
          recorder.start(250);
        }
        const startAt = performance.now();
        let prev = startAt;
        startAudio();
        const frame = now => {
          if (!playing) return;
          const t = (now - startAt) / 1000, dt = Math.min(0.1, (now - prev) / 1000); prev = now;
          render(Math.min(t, duration), dt || 1 / 30);
          onTick(Math.min(1, t / duration));
          if (t >= duration + 0.4) {
            playing = false;
            if (recorder) { recorder.stop(); recorder = null; } else { stopAudio(); resolve(null); }
            return;
          }
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      });
    },
    stop() { playing = false; cancelAnimationFrame(raf); if (recorder?.state === 'recording') recorder.stop(); recorder = null; stopAudio(); },
  };
}
