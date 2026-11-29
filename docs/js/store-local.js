// =====================================================================
//  Lokaler Speicher (offline): alles in IndexedDB auf diesem Gerät.
//  Abgleich mit Mitreisenden über eine Datei (z. B. im geteilten
//  iCloud-Drive-Ordner) – jeder Eintrag trägt einen Änderungszeitpunkt,
//  Löschungen werden als Löschmarke mitgeschickt. Bei Konflikten
//  gewinnt die neuere Änderung.
//  Gleiche Schnittstelle wie store-supabase.js (+ Abgleich-Funktionen).
// =====================================================================
const DB_NAME = 'wegspur-local';
const SYNC_KEY = 'wegspur.sync';
const FILE_FORMAT = 1;

const now = () => new Date().toISOString();
const ts = row => row?.updated_at || row?.created_at || '1970-01-01T00:00:00.000Z';

function uuid() {
  return crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
      });
}

const blobToDataUrl = blob => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob);
});
async function dataUrlToBlob(url) { return (await fetch(url)).blob(); }
function dataUrlToBlobSync(url) {
  const [head, b64] = url.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
  const bin = atob(b64); const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('trips', { keyPath: 'id' });
      db.createObjectStore('footprints', { keyPath: 'id' }).createIndex('trip_id', 'trip_id');
      db.createObjectStore('photos', { keyPath: 'id' }).createIndex('footprint_id', 'footprint_id');
      db.createObjectStore('track', { keyPath: 'uid' }).createIndex('trip_id', 'trip_id');
      db.createObjectStore('likes', { keyPath: 'footprint_id' });
      db.createObjectStore('comments', { keyPath: 'id' }).createIndex('footprint_id', 'footprint_id');
      db.createObjectStore('notifications', { keyPath: 'id' });
      db.createObjectStore('backups', { keyPath: 'id' });
      db.createObjectStore('kv', { keyPath: 'k' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function createLocalStore() {
  let db, ME = null;
  const urlCache = new Map();

  const tx = (names, mode = 'readonly') => db.transaction(names, mode);
  const p = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
  const all = (store, index, key) => {
    const s = tx(store).objectStore(store);
    return p(index ? s.index(index).getAll(key) : s.getAll());
  };
  const get = (store, key) => p(tx(store).objectStore(store).get(key));
  const put = (store, val) => p(tx(store, 'readwrite').objectStore(store).put(val));
  const del = (store, key) => p(tx(store, 'readwrite').objectStore(store).delete(key));
  const clear = store => p(tx(store, 'readwrite').objectStore(store).clear());
  const kvGet = async (k, fallback) => (await get('kv', k))?.v ?? fallback;
  const kvSet = (k, v) => put('kv', { k, v });

  // ---------- Abgleich-Status ----------
  const syncState = () => { try { return JSON.parse(localStorage.getItem(SYNC_KEY) || '{}'); } catch { return {}; } };
  const setSync = patch => {
    try { localStorage.setItem(SYNC_KEY, JSON.stringify({ ...syncState(), ...patch })); } catch {}
    window.dispatchEvent(new CustomEvent('wegspur-sync'));
  };
  const markChange = () => setSync({ changed: now() });

  async function tomb(keys) {
    const t = await kvGet('tomb', {});
    const stamp = now();
    keys.forEach(k => { t[k] = stamp; });
    await kvSet('tomb', t);
  }

  const photoUrl = ph => {
    if (!ph) return null;
    if (!urlCache.has(ph.id)) urlCache.set(ph.id, URL.createObjectURL(ph.blob));
    return urlCache.get(ph.id);
  };

  // ---------- Profile ----------
  async function profile() {
    const prof = { ...(await kvGet('me')) };
    const av = await kvGet('avatar');
    if (av) {
      if (!urlCache.has('avatar')) urlCache.set('avatar', URL.createObjectURL(av));
      prof.avatar_url = urlCache.get('avatar');
    } else prof.avatar_url = null;
    return prof;
  }
  async function members() { return kvGet('members', []); }
  async function anyProfile(id) {
    if (id === ME) return profile();
    return (await members()).find(m => m.id === id) || { id, display_name: 'Mitreisende(r)', avatar_url: null };
  }

  async function hydrateTrip(t) {
    if (!t) return null;
    let cover = t.cover_photo_id ? await get('photos', t.cover_photo_id) : null;
    if (!cover) {
      // Titelbild fehlt (z. B. nach Löschen): erstes Foto der Reise nehmen
      const fps = (await all('footprints', 'trip_id', t.id)).sort((a, b) => a.taken_at.localeCompare(b.taken_at));
      for (const f of fps) { cover = (await all('photos', 'footprint_id', f.id)).sort((a, b) => a.sort - b.sort)[0]; if (cover) break; }
    }
    return { ...t, cover_url: photoUrl(cover), owner: await anyProfile(t.owner_id) };
  }

  async function hydrateFp(f) {
    if (!f) return null;
    const photos = (await all('photos', 'footprint_id', f.id)).sort((a, b) => a.sort - b.sort);
    const trip = await get('trips', f.trip_id);
    const like = await get('likes', f.id);
    const comments = await all('comments', 'footprint_id', f.id);
    return {
      ...f,
      photos: photos.map(ph => ({ id: ph.id, url: photoUrl(ph) })),
      author: await anyProfile(f.owner_id),
      trip_title: trip?.title || '',
      like_count: (like ? 1 : 0) + (f.fake_likes || 0),
      liked: !!like,
      comment_count: comments.length,
    };
  }

  // ---------- Abgleich-Datei bauen ----------
  async function buildFile() {
    const me = await kvGet('me');
    const av = await kvGet('avatar');
    const photos = [];
    for (const ph of await all('photos')) {
      photos.push({ id: ph.id, footprint_id: ph.footprint_id, sort: ph.sort, created_at: ph.created_at, data: await blobToDataUrl(ph.blob) });
    }
    return {
      app: 'wegspur', format: FILE_FORMAT, exported_at: now(), exported_by: me.id,
      profiles: [{ ...me, avatar_data: av ? await blobToDataUrl(av) : null }, ...(await members())],
      trips: await all('trips'),
      footprints: (await all('footprints')).map(({ fake_likes, ...f }) => f),
      photos,
      track: await all('track'),
      comments: await all('comments'),
      tomb: await kvGet('tomb', {}),
    };
  }

  function validate(data) {
    if (!data || data.app !== 'wegspur') throw new Error('Das ist keine Wegspur-Datei.');
    if ((data.format || 0) > FILE_FORMAT) throw new Error('Die Datei stammt aus einer neueren Wegspur-Version – bitte erst die App aktualisieren.');
    for (const k of ['trips', 'footprints', 'photos', 'track', 'comments', 'profiles']) if (!Array.isArray(data[k] || [])) throw new Error('Datei ist beschädigt.');
    return data;
  }

  // Was würde ein Abgleich ändern? (ohne etwas zu ändern)
  async function plan(raw) {
    const data = validate(raw);
    const localTomb = await kvGet('tomb', {});
    const inTomb = data.tomb || {};
    const n = { tripNew: 0, tripUpd: 0, tripDel: 0, fpNew: 0, fpUpd: 0, fpDel: 0, photoNew: 0, photoDel: 0, trackNew: 0, commentNew: 0, commentDel: 0 };
    const count = async (store, prefix, items, kNew, kUpd) => {
      for (const it of items || []) {
        const key = `${prefix}:${it.id ?? it.uid}`;
        if (localTomb[key] && localTomb[key] >= ts(it)) continue;
        const loc = await get(store, it.id ?? it.uid);
        if (!loc) n[kNew]++;
        else if (kUpd && ts(it) > ts(loc)) n[kUpd]++;
      }
    };
    await count('trips', 't', data.trips, 'tripNew', 'tripUpd');
    await count('footprints', 'f', data.footprints, 'fpNew', 'fpUpd');
    await count('photos', 'p', data.photos, 'photoNew');
    await count('comments', 'c', data.comments, 'commentNew');
    const tripTombs = new Set(Object.keys({ ...localTomb, ...inTomb }).filter(k => k.startsWith('t:')).map(k => k.slice(2)));
    for (const pt of data.track || []) if (!tripTombs.has(pt.trip_id) && !(await get('track', pt.uid))) n.trackNew++;
    const map = { t: ['trips', 'tripDel'], f: ['footprints', 'fpDel'], p: ['photos', 'photoDel'], c: ['comments', 'commentDel'] };
    for (const [key, stamp] of Object.entries(inTomb)) {
      const [pre, id] = [key.slice(0, 1), key.slice(2)];
      if (!map[pre]) continue;
      const loc = await get(map[pre][0], id);
      if (loc && stamp >= ts(loc)) n[map[pre][1]]++;
    }
    const from = (data.profiles || []).find(pr => pr.id === data.exported_by);
    return { data, n, anything: Object.values(n).some(Boolean), exportedAt: data.exported_at, fromName: from?.display_name || '', sameDevice: data.exported_by === ME };
  }

  async function merge(data) {
    const localTomb = await kvGet('tomb', {});
    const inTomb = data.tomb || {};
    const tombAll = { ...localTomb };
    for (const [k, v] of Object.entries(inTomb)) if (!tombAll[k] || v > tombAll[k]) tombAll[k] = v;
    const dead = (pre, item) => tombAll[`${pre}:${item.id}`] && tombAll[`${pre}:${item.id}`] >= ts(item);

    for (const t of data.trips || []) {
      if (dead('t', t)) continue;
      const loc = await get('trips', t.id);
      if (!loc || ts(t) > ts(loc)) await put('trips', t);
    }
    for (const f of data.footprints || []) {
      if (dead('f', f)) continue;
      const loc = await get('footprints', f.id);
      if (!loc || ts(f) > ts(loc)) await put('footprints', { ...f, fake_likes: loc?.fake_likes });
    }
    for (const ph of data.photos || []) {
      if (dead('p', ph) || (await get('photos', ph.id))) continue;
      await put('photos', { id: ph.id, footprint_id: ph.footprint_id, sort: ph.sort, created_at: ph.created_at, blob: dataUrlToBlobSync(ph.data) });
    }
    for (const c of data.comments || []) {
      if (dead('c', c) || (await get('comments', c.id))) continue;
      await put('comments', c);
    }
    const deadTrips = new Set(Object.keys(tombAll).filter(k => k.startsWith('t:')).map(k => k.slice(2)));
    for (const pt of data.track || []) {
      if (deadTrips.has(pt.trip_id) || (await get('track', pt.uid))) continue;
      await put('track', pt);
    }
    // Löschmarken anwenden (auch auf Einträge, die hier neuer sind als die Marke, bleiben erhalten)
    const stores = { t: 'trips', f: 'footprints', p: 'photos', c: 'comments' };
    for (const [key, stamp] of Object.entries(tombAll)) {
      const pre = key.slice(0, 1), id = key.slice(2);
      if (!stores[pre]) continue;
      const loc = await get(stores[pre], id);
      if (loc && stamp >= ts(loc)) { await del(stores[pre], id); urlCache.delete(id); }
      if (pre === 't') for (const pt of await all('track', 'trip_id', id)) await del('track', pt.uid);
    }
    // Waisen entfernen (Fotos ohne Footprint, Footprints ohne Reise)
    const tripIds = new Set((await all('trips')).map(t => t.id));
    for (const f of await all('footprints')) if (!tripIds.has(f.trip_id)) await del('footprints', f.id);
    const fpIds = new Set((await all('footprints')).map(f => f.id));
    for (const ph of await all('photos')) if (!fpIds.has(ph.footprint_id)) { await del('photos', ph.id); urlCache.delete(ph.id); }
    await kvSet('tomb', tombAll);

    // Profile der Mitreisenden
    const ms = await members();
    for (const pr of data.profiles || []) {
      if (!pr?.id || pr.id === ME) continue;
      const i = ms.findIndex(m => m.id === pr.id);
      const row = { id: pr.id, display_name: pr.display_name, bio: pr.bio || '', created_at: pr.created_at, updated_at: pr.updated_at, avatar_url: pr.avatar_data || pr.avatar_url || null };
      if (i < 0) ms.push(row); else if (ts(pr) > ts(ms[i])) ms[i] = row;
    }
    await kvSet('members', ms);
  }

  async function makeBackup(reason) {
    const file = await buildFile();
    const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
    await put('backups', { id: uuid(), created_at: now(), reason, size: blob.size, trips: file.trips.length, footprints: file.footprints.length, blob });
    const list = (await all('backups')).sort((a, b) => b.created_at.localeCompare(a.created_at));
    for (const old of list.slice(3)) await del('backups', old.id);
  }

  async function wipeData() {
    for (const s of ['trips', 'footprints', 'photos', 'track', 'likes', 'comments', 'notifications']) await clear(s);
    await kvSet('tomb', {});
    urlCache.forEach((u, k) => { if (k !== 'avatar') URL.revokeObjectURL(u); });
    [...urlCache.keys()].forEach(k => { if (k !== 'avatar') urlCache.delete(k); });
  }

  return {
    mode: 'local',

    async init() {
      db = await openDB();
      let me = await kvGet('me');
      if (!me) { me = { id: uuid(), display_name: 'Ich', bio: '', created_at: now(), updated_at: now() }; await kvSet('me', me); }
      ME = me.id;
      try { await navigator.storage?.persist?.(); } catch {}
    },
    async session() { return { id: ME }; },
    async sendCode() { throw new Error('Keine Anmeldung nötig.'); },
    async verifyCode() { return { id: ME }; },
    async signOut() {},

    me: profile,
    async getProfile(id) { return id === ME ? profile() : (await members()).find(m => m.id === id) || null; },
    async updateProfile(patch, avatarBlob) {
      const cur = await kvGet('me');
      await kvSet('me', { ...cur, ...patch, updated_at: now() });
      if (avatarBlob) { urlCache.delete('avatar'); await kvSet('avatar', avatarBlob); }
      markChange();
      return profile();
    },
    async listMembers() { return [await profile(), ...(await members())]; },

    async listTrips({ ownerId } = {}) {
      let list = await all('trips');
      if (ownerId) list = list.filter(t => t.owner_id === ownerId);
      list.sort((a, b) => (b.start_date || b.created_at).localeCompare(a.start_date || a.created_at));
      return Promise.all(list.map(hydrateTrip));
    },
    async getTrip(id) { return hydrateTrip(await get('trips', id)); },
    async saveTrip(t) {
      const old = t.id ? await get('trips', t.id) : null;
      const row = {
        ...(old || { id: uuid(), owner_id: ME, created_at: now(), cover_photo_id: null }),
        title: t.title, category: t.category || null, description: t.description || '', start_date: t.start_date || null,
        end_date: t.end_date || null, visibility: t.visibility || 'kreis', updated_at: now(),
      };
      await put('trips', row);
      markChange();
      return hydrateTrip(row);
    },
    async deleteTrip(id) {
      for (const f of await all('footprints', 'trip_id', id)) await this.deleteFootprint(f.id, true);
      for (const tp of await all('track', 'trip_id', id)) await del('track', tp.uid);
      await del('trips', id);
      await tomb([`t:${id}`]);
      markChange();
    },

    async listFootprints({ tripId, ownerId, limit } = {}) {
      let list = tripId ? await all('footprints', 'trip_id', tripId) : await all('footprints');
      if (ownerId) list = list.filter(f => f.owner_id === ownerId);
      list.sort((a, b) => b.taken_at.localeCompare(a.taken_at));
      if (limit) list = list.slice(0, limit);
      return Promise.all(list.map(hydrateFp));
    },
    async getFootprint(id) { return hydrateFp(await get('footprints', id)); },
    async saveFootprint(fp, { newPhotos = [], removePhotoIds = [] } = {}) {
      const old = fp.id ? await get('footprints', fp.id) : null;
      const row = {
        ...(old || { id: uuid(), owner_id: ME, created_at: now() }),
        trip_id: fp.trip_id, title: fp.title, body: fp.body || '',
        lat: fp.lat ?? null, lng: fp.lng ?? null, place_name: fp.place_name || '',
        country_code: fp.country_code || null, taken_at: fp.taken_at || now(), updated_at: now(),
      };
      await put('footprints', row);
      for (const pid of removePhotoIds) { await del('photos', pid); urlCache.delete(pid); }
      if (removePhotoIds.length) await tomb(removePhotoIds.map(i => `p:${i}`));
      const existing = await all('photos', 'footprint_id', row.id);
      let sort = existing.length;
      let firstNew = null;
      for (const blob of newPhotos) {
        const ph = { id: uuid(), footprint_id: row.id, blob, sort: sort++, created_at: now() };
        await put('photos', ph);
        firstNew = firstNew || ph.id;
      }
      const trip = await get('trips', row.trip_id);
      if (trip && firstNew && (!trip.cover_photo_id || !(await get('photos', trip.cover_photo_id)))) {
        trip.cover_photo_id = firstNew; trip.updated_at = now(); await put('trips', trip);
      }
      markChange();
      return hydrateFp(row);
    },
    async deleteFootprint(id, silent = false) {
      const keys = [`f:${id}`];
      for (const ph of await all('photos', 'footprint_id', id)) { await del('photos', ph.id); urlCache.delete(ph.id); keys.push(`p:${ph.id}`); }
      for (const c of await all('comments', 'footprint_id', id)) { await del('comments', c.id); keys.push(`c:${c.id}`); }
      for (const n of await all('notifications')) if (n.footprint_id === id) await del('notifications', n.id);
      await del('likes', id);
      await del('footprints', id);
      await tomb(keys);
      if (!silent) markChange();
    },

    async toggleLike(fpId) {
      const had = await get('likes', fpId);
      if (had) await del('likes', fpId); else await put('likes', { footprint_id: fpId });
      const fp = await get('footprints', fpId);
      return { liked: !had, count: (had ? 0 : 1) + (fp?.fake_likes || 0) };
    },

    async addTrackPoints(tripId, pts) {
      for (const pt of pts) await put('track', { uid: uuid(), trip_id: tripId, owner_id: ME, lat: pt.lat, lng: pt.lng, accuracy: pt.accuracy, recorded_at: pt.recorded_at });
      if (pts.length) markChange();
    },
    async getTrack(tripId) {
      return (await all('track', 'trip_id', tripId)).sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
    },

    // --- Kommentare (in der Offline-Version ausgeblendet) ---
    async listComments(fpId) {
      const list = (await all('comments', 'footprint_id', fpId)).sort((a, b) => a.created_at.localeCompare(b.created_at));
      return Promise.all(list.map(async c => ({ ...c, author: await anyProfile(c.user_id) })));
    },
    async addComment(fpId, body) {
      const c = { id: uuid(), footprint_id: fpId, user_id: ME, body, created_at: now() };
      await put('comments', c);
      markChange();
      return { ...c, author: await profile() };
    },
    async deleteComment(id) { await del('comments', id); await tomb([`c:${id}`]); markChange(); },

    // --- Benachrichtigungen (in der Offline-Version ausgeblendet) ---
    async listNotifications(limit = 50) {
      const list = (await all('notifications')).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
      return Promise.all(list.map(async n => {
        const fp = n.footprint_id ? await get('footprints', n.footprint_id) : null;
        const ph = fp ? (await all('photos', 'footprint_id', fp.id)).sort((a, b) => a.sort - b.sort)[0] : null;
        const cm = n.comment_id ? await get('comments', n.comment_id) : null;
        return { ...n, actor: await anyProfile(n.actor_id), footprint: fp && { id: fp.id, title: fp.title, photo_url: photoUrl(ph) }, comment_body: cm?.body || null };
      }));
    },
    async unreadCount() { return (await all('notifications')).filter(n => !n.read_at).length; },
    async markAllRead() {
      const stamp = now();
      for (const n of await all('notifications')) if (!n.read_at) await put('notifications', { ...n, read_at: stamp });
    },

    // Nur Beispieldaten: erfundene Mitglieder, Kommentare, Likes & Meldungen
    async _seedSocial({ members: ms, comments = [], notifications = [], likes = {} }) {
      await kvSet('members', ms);
      for (const c of comments) await put('comments', { id: uuid(), ...c });
      for (const n of notifications) await put('notifications', { id: uuid(), read_at: null, ...n, user_id: ME });
      for (const [fpId, nLikes] of Object.entries(likes)) {
        const fp = await get('footprints', fpId); if (fp) await put('footprints', { ...fp, fake_likes: nLikes });
      }
    },

    // ---------- Abgleich & Sicherung ----------
    sync: {
      status: syncState,
      dirty() { const s = syncState(); return !!s.changed && (!s.saved || s.changed > s.saved); },
      async buildFile() { return buildFile(); },
      markSaved() { setSync({ saved: now() }); },
      markLoaded() { setSync({ loaded: now() }); },
      plan,
      async apply(pl) {
        await makeBackup('vor Abgleich');
        await merge(pl.data);
        setSync({ loaded: now() });
      },
      async listBackups() {
        return (await all('backups')).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(({ blob, ...b }) => b);
      },
      async restoreBackup(id) {
        const b = await get('backups', id);
        if (!b) throw new Error('Sicherheitskopie nicht gefunden.');
        const data = validate(JSON.parse(await b.blob.text()));
        await makeBackup('vor Wiederherstellung');
        await wipeData();
        await merge(data);
        markChange();
      },
      async replaceAll(raw) {
        const data = validate(raw);
        await makeBackup('vor Wiederherstellung');
        await wipeData();
        await merge(data);
        markChange();
      },
      async wipe() { await makeBackup('vor dem Löschen'); await wipeData(); await kvSet('members', []); markChange(); },
    },

    async exportAll() { return buildFile(); },
  };
}

export { dataUrlToBlob };
