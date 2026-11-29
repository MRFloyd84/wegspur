// =====================================================================
//  WEGSPUR – Konfiguration
//  Trage hier die Daten deines Supabase-Projekts ein
//  (Dashboard → Project Settings → API).
//  Bleiben beide Felder leer, läuft die App im DEMO-MODUS:
//  alles wird nur lokal auf diesem Gerät gespeichert.
// =====================================================================
export const CONFIG = {
  SUPABASE_URL: '',        // z. B. 'https://abcdefgh.supabase.co'
  SUPABASE_ANON_KEY: '',   // der "anon public" Key

  APP_NAME: 'Wegspur',

  // GPS-Tracker: neuer Punkt erst ab dieser Distanz (Meter) ODER Zeit (Sekunden)
  TRACK_MIN_DISTANCE_M: 75,
  TRACK_MIN_INTERVAL_S: 300,

  // Fotos werden vor dem Upload verkleinert
  PHOTO_MAX_PX: 1600,
  PHOTO_QUALITY: 0.82,
};
