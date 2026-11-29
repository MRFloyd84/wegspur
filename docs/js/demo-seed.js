// =====================================================================
//  Beispieldaten für den Demo-Modus (gezeichnete Platzhalterbilder)
// =====================================================================
function paint(label, seed) {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 900;
  const g = c.getContext('2d');
  const h = (seed * 47) % 360;
  const sky = g.createLinearGradient(0, 0, 0, 600);
  sky.addColorStop(0, `hsl(${h + 190} 60% 55%)`); sky.addColorStop(1, `hsl(${h + 30} 70% 80%)`);
  g.fillStyle = sky; g.fillRect(0, 0, 1200, 900);
  g.fillStyle = `hsl(${h + 40} 90% 70%)`; g.beginPath(); g.arc(250 + seed * 90 % 700, 230, 70, 0, 7); g.fill();
  const hill = (y, col, amp, f) => {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, 900);
    for (let x = 0; x <= 1200; x += 20) g.lineTo(x, y + Math.sin(x / f + seed) * amp);
    g.lineTo(1200, 900); g.fill();
  };
  hill(560, `hsl(${h + 120} 30% 40%)`, 50, 160);
  hill(650, `hsl(${h + 110} 35% 30%)`, 35, 110);
  hill(760, `hsl(${h + 100} 40% 20%)`, 25, 80);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, 800, 1200, 100);
  g.fillStyle = '#fff'; g.font = 'bold 56px system-ui, sans-serif'; g.fillText(label, 40, 868);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
}

const TRIPS = [
  {
    title: 'Wochenende am Niederrhein', category: 'rad', description: 'Mit dem Rad von Rees über Kalkar nach Xanten.',
    start: -12, end: -10,
    fps: [
      { t: 'Start an der Rheinpromenade', b: 'Kaffee am Wasser, dann geht’s los.', lat: 51.7591, lng: 6.3976, p: 'Rees', d: -12, h: 9 },
      { t: 'Marktplatz Kalkar', b: 'Mittagspause zwischen Backsteinhäusern.', lat: 51.7389, lng: 6.2925, p: 'Kalkar', d: -12, h: 13 },
      { t: 'Römer in Xanten', b: 'Archäologischer Park – riesig! Morgen nochmal hin.', lat: 51.6656, lng: 6.4440, p: 'Xanten', d: -11, h: 11 },
      { t: 'Rückfahrt über die Brücke', b: '', lat: 51.8333, lng: 6.2500, p: 'Emmerich am Rhein', d: -10, h: 16 },
    ],
  },
  {
    title: 'Sommer in Schweden', category: 'camping', description: 'Mit dem Wohnmobil durch Südschweden.',
    start: -120, end: -106,
    fps: [
      { t: 'Ankunft in Malmö', b: 'Über die Öresundbrücke – spektakulär.', lat: 55.6050, lng: 13.0038, p: 'Malmö', cc: 'SE', d: -120, h: 18 },
      { t: 'Stellplatz am See', b: 'Ruhe pur, nur die Mücken nerven.', lat: 56.6634, lng: 16.3568, p: 'Kalmar', cc: 'SE', d: -116, h: 20 },
      { t: 'Gamla Stan', b: 'Zimtschnecken-Test Nr. 7.', lat: 59.3251, lng: 18.0711, p: 'Stockholm', cc: 'SE', d: -110, h: 15 },
    ],
  },
];

const dayIso = (d, h = 12) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x.toISOString(); };

const MEMBERS = [
  { id: 'demo-gisela', display_name: 'Oma Gisela', bio: 'Reist am liebsten mit dem Finger auf der Karte.', avatar_url: null, created_at: '2026-01-10T10:00:00Z' },
  { id: 'demo-jonas', display_name: 'Jonas', bio: 'Radfahrer, Kaffeetrinker.', avatar_url: null, created_at: '2026-03-02T10:00:00Z' },
  { id: 'demo-lena', display_name: 'Lena', bio: '', avatar_url: null, created_at: '2026-05-21T10:00:00Z' },
];

export async function seedDemo(store, { social = false } = {}) {
  let seed = 1;
  const saved = [];
  for (const tr of TRIPS) {
    const trip = await store.saveTrip({ title: tr.title, category: tr.category, description: tr.description, start_date: dayIso(tr.start).slice(0, 10), end_date: dayIso(tr.end).slice(0, 10), visibility: 'kreis' });
    const track = [];
    let prev = null;
    for (const f of tr.fps) {
      const photos = [await paint(f.p, seed++)];
      if (seed % 2) photos.push(await paint(f.p + ' II', seed++));
      saved.push(await store.saveFootprint({
        trip_id: trip.id, title: f.t, body: f.b, lat: f.lat, lng: f.lng, place_name: f.p,
        country_code: f.cc || 'DE', taken_at: dayIso(f.d, f.h),
      }, { newPhotos: photos }));
      if (prev) {
        // Fahrt dauert höchstens 2 Std. (Punkte alle paar Minuten, wie beim echten Tracker)
        const tA = Date.parse(dayIso(prev.d, prev.h)), tB = Date.parse(dayIso(f.d, f.h));
        const tStart = Math.max(tA, tB - 2 * 3600000);
        for (let i = 0; i <= 40; i++) {
          const k = i / 40;
          track.push({
            lat: prev.lat + (f.lat - prev.lat) * k + Math.sin(k * 9) * 0.004,
            lng: prev.lng + (f.lng - prev.lng) * k + Math.cos(k * 7) * 0.004,
            accuracy: 10, recorded_at: new Date(tStart + k * (tB - tStart)).toISOString(),
          });
        }
      }
      prev = f;
    }
    if (tr === TRIPS[0]) await store.addTrackPoints(trip.id, track);
  }

  if (!store._seedSocial || !social) return;
  const ago = h => new Date(Date.now() - h * 3600000).toISOString();
  const [rees, kalkar, xanten] = saved;
  const c1 = { id: 'demo-c1', footprint_id: xanten.id, user_id: 'demo-gisela', body: 'Da war ich 1975 mit Opa! Grüß mir das Amphitheater 😊', created_at: ago(30) };
  const c2 = { id: 'demo-c2', footprint_id: xanten.id, user_id: 'demo-jonas', body: 'Nächstes Mal komm ich mit dem Rad mit.', created_at: ago(5) };
  const c3 = { id: 'demo-c3', footprint_id: kalkar.id, user_id: 'demo-lena', body: 'Wie war das Eis am Markt?', created_at: ago(2) };
  await store._seedSocial({
    members: MEMBERS,
    comments: [c1, c2, c3],
    likes: { [xanten.id]: 3, [rees.id]: 2, [kalkar.id]: 1 },
    notifications: [
      { user_id: 'local-user', actor_id: 'demo-lena', type: 'comment', footprint_id: kalkar.id, comment_id: 'demo-c3', created_at: ago(2) },
      { user_id: 'local-user', actor_id: 'demo-jonas', type: 'comment', footprint_id: xanten.id, comment_id: 'demo-c2', created_at: ago(5) },
      { user_id: 'local-user', actor_id: 'demo-gisela', type: 'like', footprint_id: rees.id, created_at: ago(9) },
      { user_id: 'local-user', actor_id: 'demo-gisela', type: 'comment', footprint_id: xanten.id, comment_id: 'demo-c1', created_at: ago(30), read_at: ago(20) },
      { user_id: 'local-user', actor_id: 'demo-jonas', type: 'like', footprint_id: xanten.id, created_at: ago(50), read_at: ago(20) },
    ],
  });
}
