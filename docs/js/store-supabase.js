// =====================================================================
//  Cloud-Modus: Supabase (Auth per E-Mail-Code, Postgres, Storage)
//  Gleiche Schnittstelle wie store-local.js
// =====================================================================
export function createSupabaseStore(url, key) {
  const sb = window.supabase.createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  let uid = null;
  const signed = new Map(); // path -> { url, exp }

  const check = ({ data, error }) => { if (error) throw new Error(error.message); return data; };

  async function signUrls(paths) {
    const now = Date.now();
    const need = [...new Set(paths.filter(Boolean))].filter(pth => !(signed.get(pth)?.exp > now + 60_000));
    if (need.length) {
      const res = check(await sb.storage.from('photos').createSignedUrls(need, 3600 * 6));
      for (const r of res) if (r.signedUrl) signed.set(r.path, { url: r.signedUrl, exp: now + 3600 * 6 * 1000 });
    }
    return pth => (pth ? signed.get(pth)?.url || null : null);
  }

  async function upload(blob) {
    const path = `${uid}/${crypto.randomUUID()}.jpg`;
    check(await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false }));
    return path;
  }

  const PROFILE_COLS = 'id, display_name, avatar_path, bio, created_at';
  const TRIP_SELECT = `*, owner:profiles!trips_owner_id_fkey(${PROFILE_COLS})`;
  const FP_SELECT = `*, footprint_photos(id, path, sort),
    author:profiles!footprints_owner_id_fkey(${PROFILE_COLS}),
    trip:trips!footprints_trip_id_fkey(title), likes(user_id), comments(count)`;

  async function mapProfiles(list) {
    const u = await signUrls(list.map(p => p?.avatar_path));
    return list.map(p => p && ({ ...p, avatar_url: u(p.avatar_path) }));
  }
  async function mapTrips(rows) {
    const u = await signUrls(rows.flatMap(t => [t.cover_path, t.owner?.avatar_path]));
    return rows.map(t => ({ ...t, cover_url: u(t.cover_path), owner: t.owner && { ...t.owner, avatar_url: u(t.owner.avatar_path) } }));
  }
  async function mapFps(rows) {
    const u = await signUrls(rows.flatMap(f => [...(f.footprint_photos || []).map(p => p.path), f.author?.avatar_path]));
    return rows.map(f => ({
      ...f,
      photos: (f.footprint_photos || []).sort((a, b) => a.sort - b.sort).map(p => ({ id: p.id, url: u(p.path), path: p.path })),
      author: f.author && { ...f.author, avatar_url: u(f.author.avatar_path) },
      trip_title: f.trip?.title || '',
      like_count: (f.likes || []).length,
      liked: (f.likes || []).some(l => l.user_id === uid),
      comment_count: f.comments?.[0]?.count || 0,
    }));
  }

  return {
    mode: 'cloud',
    client: sb,

    async init() {
      const { data } = await sb.auth.getSession();
      uid = data.session?.user?.id || null;
      sb.auth.onAuthStateChange((_e, s) => { uid = s?.user?.id || null; });
    },
    async session() { return uid ? { id: uid } : null; },
    async sendCode(email) {
      check(await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }));
    },
    async verifyCode(email, token) {
      const data = check(await sb.auth.verifyOtp({ email, token, type: 'email' }));
      uid = data.user.id;
      return { id: uid };
    },
    async signOut() { await sb.auth.signOut(); uid = null; },

    async me() { return this.getProfile(uid); },
    async getProfile(id) {
      const row = check(await sb.from('profiles').select(PROFILE_COLS).eq('id', id).maybeSingle());
      return row ? (await mapProfiles([row]))[0] : null;
    },
    async updateProfile(patch, avatarBlob) {
      const upd = { display_name: patch.display_name, bio: patch.bio };
      if (avatarBlob) upd.avatar_path = await upload(avatarBlob);
      check(await sb.from('profiles').update(upd).eq('id', uid));
      return this.me();
    },
    async listMembers() {
      return mapProfiles(check(await sb.from('profiles').select(PROFILE_COLS).order('display_name')));
    },

    async listTrips({ ownerId } = {}) {
      let q = sb.from('trips').select(TRIP_SELECT).order('start_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false });
      if (ownerId) q = q.eq('owner_id', ownerId);
      return mapTrips(check(await q));
    },
    async getTrip(id) {
      const row = check(await sb.from('trips').select(TRIP_SELECT).eq('id', id).maybeSingle());
      return row ? (await mapTrips([row]))[0] : null;
    },
    async saveTrip(t) {
      const row = {
        title: t.title, category: t.category || null, description: t.description || null, start_date: t.start_date || null,
        end_date: t.end_date || null, visibility: t.visibility || 'kreis',
      };
      const res = t.id
        ? check(await sb.from('trips').update(row).eq('id', t.id).select(TRIP_SELECT).single())
        : check(await sb.from('trips').insert({ ...row, owner_id: uid }).select(TRIP_SELECT).single());
      return (await mapTrips([res]))[0];
    },
    async deleteTrip(id) {
      const photos = check(await sb.from('footprint_photos').select('path, footprints!inner(trip_id)').eq('footprints.trip_id', id));
      if (photos.length) await sb.storage.from('photos').remove(photos.map(p => p.path));
      check(await sb.from('trips').delete().eq('id', id));
    },

    async listFootprints({ tripId, ownerId, limit } = {}) {
      let q = sb.from('footprints').select(FP_SELECT).order('taken_at', { ascending: false });
      if (tripId) q = q.eq('trip_id', tripId);
      if (ownerId) q = q.eq('owner_id', ownerId);
      if (limit) q = q.limit(limit);
      return mapFps(check(await q));
    },
    async getFootprint(id) {
      const row = check(await sb.from('footprints').select(FP_SELECT).eq('id', id).maybeSingle());
      return row ? (await mapFps([row]))[0] : null;
    },
    async saveFootprint(fp, { newPhotos = [], removePhotoIds = [] } = {}) {
      const row = {
        trip_id: fp.trip_id, title: fp.title, body: fp.body || null,
        lat: fp.lat ?? null, lng: fp.lng ?? null, place_name: fp.place_name || null,
        country_code: fp.country_code || null, taken_at: fp.taken_at || new Date().toISOString(),
      };
      const saved = fp.id
        ? check(await sb.from('footprints').update(row).eq('id', fp.id).select('id').single())
        : check(await sb.from('footprints').insert({ ...row, owner_id: uid }).select('id').single());

      if (removePhotoIds.length) {
        const gone = check(await sb.from('footprint_photos').delete().in('id', removePhotoIds).select('path'));
        if (gone.length) await sb.storage.from('photos').remove(gone.map(g => g.path));
      }
      if (newPhotos.length) {
        const existing = check(await sb.from('footprint_photos').select('id').eq('footprint_id', saved.id));
        let sort = existing.length;
        const rows = [];
        for (const blob of newPhotos) rows.push({ footprint_id: saved.id, owner_id: uid, path: await upload(blob), sort: sort++ });
        check(await sb.from('footprint_photos').insert(rows));
        const trip = check(await sb.from('trips').select('cover_path').eq('id', row.trip_id).single());
        if (!trip.cover_path) await sb.from('trips').update({ cover_path: rows[0].path }).eq('id', row.trip_id);
      }
      return this.getFootprint(saved.id);
    },
    async deleteFootprint(id) {
      const photos = check(await sb.from('footprint_photos').select('path').eq('footprint_id', id));
      if (photos.length) await sb.storage.from('photos').remove(photos.map(p => p.path));
      check(await sb.from('footprints').delete().eq('id', id));
    },

    async toggleLike(fpId) {
      const had = check(await sb.from('likes').select('user_id').eq('footprint_id', fpId).eq('user_id', uid)).length > 0;
      if (had) check(await sb.from('likes').delete().eq('footprint_id', fpId).eq('user_id', uid));
      else check(await sb.from('likes').insert({ footprint_id: fpId, user_id: uid }));
      const { count } = await sb.from('likes').select('*', { count: 'exact', head: true }).eq('footprint_id', fpId);
      return { liked: !had, count: count || 0 };
    },

    async addTrackPoints(tripId, pts) {
      if (!pts.length) return;
      check(await sb.from('track_points').insert(pts.map(p => ({
        trip_id: tripId, owner_id: uid, lat: p.lat, lng: p.lng, accuracy: p.accuracy, recorded_at: p.recorded_at,
      }))));
    },
    async getTrack(tripId) {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const page = check(await sb.from('track_points').select('lat, lng, recorded_at')
          .eq('trip_id', tripId).order('recorded_at').range(from, from + 999));
        out.push(...page);
        if (page.length < 1000) break;
      }
      return out;
    },

    // --- Kommentare ---
    async listComments(fpId) {
      const rows = check(await sb.from('comments')
        .select(`id, footprint_id, user_id, body, created_at, author:profiles!comments_user_id_fkey(${PROFILE_COLS})`)
        .eq('footprint_id', fpId).order('created_at'));
      const u = await signUrls(rows.map(r => r.author?.avatar_path));
      return rows.map(r => ({ ...r, author: r.author && { ...r.author, avatar_url: u(r.author.avatar_path) } }));
    },
    async addComment(fpId, body) {
      const row = check(await sb.from('comments').insert({ footprint_id: fpId, user_id: uid, body })
        .select(`id, footprint_id, user_id, body, created_at, author:profiles!comments_user_id_fkey(${PROFILE_COLS})`).single());
      const u = await signUrls([row.author?.avatar_path]);
      return { ...row, author: row.author && { ...row.author, avatar_url: u(row.author.avatar_path) } };
    },
    async deleteComment(id) { check(await sb.from('comments').delete().eq('id', id)); },

    // --- Benachrichtigungen ---
    async listNotifications(limit = 50) {
      const rows = check(await sb.from('notifications')
        .select(`id, type, footprint_id, comment_id, read_at, created_at, actor_id,
          actor:profiles!notifications_actor_id_fkey(${PROFILE_COLS}),
          footprint:footprints!notifications_footprint_id_fkey(id, title, footprint_photos(path, sort)),
          comment:comments!notifications_comment_id_fkey(body)`)
        .order('created_at', { ascending: false }).limit(limit));
      const firstPath = r => (r.footprint?.footprint_photos || []).sort((a, b) => a.sort - b.sort)[0]?.path;
      const u = await signUrls(rows.flatMap(r => [r.actor?.avatar_path, firstPath(r)]));
      return rows.map(r => ({
        ...r,
        actor: r.actor && { ...r.actor, avatar_url: u(r.actor.avatar_path) },
        footprint: r.footprint && { id: r.footprint.id, title: r.footprint.title, photo_url: u(firstPath(r)) },
        comment_body: r.comment?.body || null,
      }));
    },
    async unreadCount() {
      const { count, error } = await sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null);
      if (error) throw new Error(error.message);
      return count || 0;
    },
    async markAllRead() {
      check(await sb.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', uid).is('read_at', null));
    },

    async exportAll() {
      return {
        trips: check(await sb.from('trips').select('*').eq('owner_id', uid)),
        footprints: check(await sb.from('footprints').select('*').eq('owner_id', uid)),
      };
    },
  };
}
