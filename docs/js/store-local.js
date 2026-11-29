// =====================================================================
//  Demo-Modus: alles in IndexedDB auf diesem Gerät.
//  Gleiche Schnittstelle wie store-supabase.js
// =====================================================================
const DB_NAME = 'wegspur-demo';
const USER_ID = 'local-user';

function uuid() {
  return crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
      });
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = e => {
      const db = req.result;
      if (e.oldVersion < 1) {
        db.createObjectStore('trips', { keyPath: 'id' });
        db.createObjectStore('footprints', { keyPath: 'id' }).createIndex('trip_id', 'trip_id');
        db.createObjectStore('photos', { keyPath: 'id' }).createIndex('footprint_id', 'footprint_id');
        db.createObjectStore('track', { keyPath: 'id', autoIncrement: true }).createIndex('trip_id', 'trip_id');
        db.createObjectStore('likes', { keyPath: 'footprint_id' });
        db.createObjectStore('kv', { keyPath: 'k' });
      }
      if (e.oldVersion < 2) {
        db.createObjectStore('comments', { keyPath: 'id' }).createIndex('footprint_id', 'footprint_id');
        db.createObjectStore('notifications', { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function createLocalStore() {
  let db;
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

  const photoUrl = ph => {
    if (!ph) return null;
    if (!urlCache.has(ph.id)) urlCache.set(ph.id, URL.createObjectURL(ph.blob));
    return urlCache.get(ph.id);
  };

  async function profile() {
    const row = await get('kv', 'profile');
    const prof = row?.v || { id: USER_ID, display_name: 'Ich', bio: '', created_at: new Date().toISOString() };
    const av = await get('kv', 'avatar');
    if (av?.v) {
      if (!urlCache.has('avatar')) urlCache.set('avatar', URL.createObjectURL(av.v));
      prof.avatar_url = urlCache.get('avatar');
    } else prof.avatar_url = null;
    return prof;
  }

  async function members() { return (await get('kv', 'members'))?.v || []; }
  async function anyProfile(id) {
    if (id === USER_ID) return profile();
    return (await members()).find(m => m.id === id) || { id, display_name: 'Unbekannt', avatar_url: null };
  }

  async function hydrateTrip(t) {
    if (!t) return null;
    let cover = null;
    if (t.cover_photo_id) cover = await get('photos', t.cover_photo_id);
    return { ...t, cover_url: photoUrl(cover), owner: await profile() };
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
      author: await profile(),
      trip_title: trip?.title || '',
      like_count: (like ? 1 : 0) + (f.fake_likes || 0),
      liked: !!like,
      comment_count: comments.length,
    };
  }

  return {
    mode: 'demo',

    async init() { db = await openDB(); if (!(await get('kv', 'profile'))) await put('kv', { k: 'profile', v: { id: USER_ID, display_name: 'Ich', bio: '', created_at: new Date().toISOString() } }); },
    async session() { return { id: USER_ID }; },
    async sendCode() { throw new Error('Im Demo-Modus gibt es keine Anmeldung.'); },
    async verifyCode() { return { id: USER_ID }; },
    async signOut() {},

    me: profile,
    async getProfile(id) { return id === USER_ID ? profile() : (await members()).find(m => m.id === id) || null; },
    async updateProfile(patch, avatarBlob) {
      const cur = (await get('kv', 'profile')).v;
      await put('kv', { k: 'profile', v: { ...cur, ...patch } });
      if (avatarBlob) { urlCache.delete('avatar'); await put('kv', { k: 'avatar', v: avatarBlob }); }
      return profile();
    },
    async listMembers() { return [await profile(), ...(await members())]; },

    async listTrips({ ownerId } = {}) {
      const trips = await all('trips');
      const list = ownerId && ownerId !== USER_ID ? [] : trips;
      list.sort((a, b) => (b.start_date || b.created_at).localeCompare(a.start_date || a.created_at));
      return Promise.all(list.map(hydrateTrip));
    },
    async getTrip(id) { return hydrateTrip(await get('trips', id)); },
    async saveTrip(t) {
      const old = t.id ? await get('trips', t.id) : null;
      const row = {
        ...(old || { id: uuid(), owner_id: USER_ID, created_at: new Date().toISOString(), cover_photo_id: null }),
        title: t.title, description: t.description || '', start_date: t.start_date || null,
        end_date: t.end_date || null, visibility: t.visibility || 'kreis',
      };
      await put('trips', row);
      return hydrateTrip(row);
    },
    async deleteTrip(id) {
      for (const f of await all('footprints', 'trip_id', id)) await this.deleteFootprint(f.id);
      for (const tp of await all('track', 'trip_id', id)) await del('track', tp.id);
      await del('trips', id);
    },

    async listFootprints({ tripId, ownerId, limit } = {}) {
      let list = tripId ? await all('footprints', 'trip_id', tripId) : await all('footprints');
      if (ownerId && ownerId !== USER_ID) list = [];
      list.sort((a, b) => b.taken_at.localeCompare(a.taken_at));
      if (limit) list = list.slice(0, limit);
      return Promise.all(list.map(hydrateFp));
    },
    async getFootprint(id) { return hydrateFp(await get('footprints', id)); },
    async saveFootprint(fp, { newPhotos = [], removePhotoIds = [] } = {}) {
      const old = fp.id ? await get('footprints', fp.id) : null;
      const row = {
        ...(old || { id: uuid(), owner_id: USER_ID, created_at: new Date().toISOString() }),
        trip_id: fp.trip_id, title: fp.title, body: fp.body || '',
        lat: fp.lat ?? null, lng: fp.lng ?? null, place_name: fp.place_name || '',
        country_code: fp.country_code || null, taken_at: fp.taken_at || new Date().toISOString(),
      };
      await put('footprints', row);
      for (const pid of removePhotoIds) { await del('photos', pid); urlCache.delete(pid); }
      const existing = await all('photos', 'footprint_id', row.id);
      let sort = existing.length;
      let firstNew = null;
      for (const blob of newPhotos) {
        const ph = { id: uuid(), footprint_id: row.id, blob, sort: sort++ };
        await put('photos', ph);
        firstNew = firstNew || ph.id;
      }
      const trip = await get('trips', row.trip_id);
      if (trip && firstNew && (!trip.cover_photo_id || !(await get('photos', trip.cover_photo_id)))) {
        trip.cover_photo_id = firstNew; await put('trips', trip);
      }
      return hydrateFp(row);
    },
    async deleteFootprint(id) {
      for (const ph of await all('photos', 'footprint_id', id)) await del('photos', ph.id);
      for (const c of await all('comments', 'footprint_id', id)) await del('comments', c.id);
      for (const n of await all('notifications')) if (n.footprint_id === id) await del('notifications', n.id);
      await del('likes', id);
      await del('footprints', id);
    },

    async toggleLike(fpId) {
      const had = await get('likes', fpId);
      if (had) await del('likes', fpId); else await put('likes', { footprint_id: fpId });
      const fp = await get('footprints', fpId);
      return { liked: !had, count: (had ? 0 : 1) + (fp?.fake_likes || 0) };
    },

    async addTrackPoints(tripId, pts) {
      for (const pt of pts) await put('track', { trip_id: tripId, lat: pt.lat, lng: pt.lng, accuracy: pt.accuracy, recorded_at: pt.recorded_at });
    },
    async getTrack(tripId) {
      return (await all('track', 'trip_id', tripId)).sort((a, b) => a.recorded_at.localeCompare(b.recorded_at));
    },

    // --- Kommentare ---
    async listComments(fpId) {
      const list = (await all('comments', 'footprint_id', fpId)).sort((a, b) => a.created_at.localeCompare(b.created_at));
      return Promise.all(list.map(async c => ({ ...c, author: await anyProfile(c.user_id) })));
    },
    async addComment(fpId, body) {
      const c = { id: uuid(), footprint_id: fpId, user_id: USER_ID, body, created_at: new Date().toISOString() };
      await put('comments', c);
      return { ...c, author: await profile() };
    },
    async deleteComment(id) { await del('comments', id); },

    // --- Benachrichtigungen ---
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
      const now = new Date().toISOString();
      for (const n of await all('notifications')) if (!n.read_at) await put('notifications', { ...n, read_at: now });
    },

    // Nur Demo: erfundene Mitglieder, Kommentare, Likes & Meldungen
    async _seedSocial({ members: ms, comments = [], notifications = [], likes = {} }) {
      await put('kv', { k: 'members', v: ms });
      for (const c of comments) await put('comments', { id: uuid(), ...c });
      for (const n of notifications) await put('notifications', { id: uuid(), read_at: null, ...n });
      for (const [fpId, nLikes] of Object.entries(likes)) {
        const fp = await get('footprints', fpId); if (fp) await put('footprints', { ...fp, fake_likes: nLikes });
      }
    },

    async exportAll() {
      return { trips: await all('trips'), footprints: await all('footprints'), track: await all('track'), comments: await all('comments') };
    },
  };
}
