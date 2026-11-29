// =====================================================================
//  WEGSPUR – Konfiguration
//  Trage hier die Daten deines Supabase-Projekts ein
//  (Dashboard → Project Settings → API).
//  Bleiben beide Felder leer (Standard), läuft Wegspur OFFLINE als
//  persönlicher Reisebegleiter: alles bleibt auf dem Gerät, Abgleich
//  mit Mitreisenden über eine Datei im geteilten iCloud-Drive-Ordner.
// =====================================================================
export const CONFIG = {
  SUPABASE_URL: '',        // z. B. 'https://abcdefgh.supabase.co'
  SUPABASE_ANON_KEY: '',   // der "anon public" Key

  APP_NAME: 'Wegspur',

  // Soziale Funktionen (Likes, Kommentare, Benachrichtigungen, Mitglieder).
  // Nur sinnvoll mit Supabase. In der Offline-Version ausgeblendet.
  SOCIAL: false,

  // GPS-Tracker: neuer Punkt erst ab dieser Distanz (Meter) ODER Zeit (Sekunden)
  TRACK_MIN_DISTANCE_M: 75,
  TRACK_MIN_INTERVAL_S: 300,

  // Fotos werden vor dem Upload verkleinert
  PHOTO_MAX_PX: 1600,
  PHOTO_QUALITY: 0.82,
};
