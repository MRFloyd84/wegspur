# Wegspur – Reisetagebuch für Familie & Freunde

Eine installierbare Web-App (PWA) im Stil von FindPenguins: Reisen anlegen, Footprints mit Fotos und Ort posten, GPS-Route aufzeichnen, alles auf der Karte sehen – geteilt in einem geschlossenen Kreis.

## Was drin ist (Version 1 – Kern)

| Bereich | Funktionen |
|---|---|
| **Start** | Tracker-Schalter, „Neue Reise“, eigene Reisen als Karten, Feed aller Footprints im Kreis, Likes, Kommentar-Zähler, Glocke mit Zähler |
| **Benachrichtigungen** | Likes, Kommentare, Antworten in einer Diskussion, neue Footprints aus dem Kreis; „Neu“/„Früher“, Zähler auch am Start-Tab und (wo unterstützt) am App-Icon |
| **Statistiken** | Weltkarte mit besuchten Ländern und Footprint-Punkten, Länder / % der Welt / Kontinente, km, „× um die Erde“, Reisetage, Fotos, Orte, Likes, Jahr für Jahr, Extrempunkte, Länderliste |
| **Kommentare** | Unter jedem Footprint; eigene löschen, unter eigenen Footprints auch fremde löschen |
| **Ich** | Profil mit Foto, Statistik (Reisen, Länder, Footprints, km), Länderliste, Reise-Raster |
| **Footprint (+)** | Mehrere Fotos (werden verkleinert), Ort & Zeit automatisch aus Foto-EXIF, sonst aktueller Standort, Ortssuche, Pin auf Karte verschiebbar, „Doch zuvor …“-Bildschirm ohne Reise |
| **Karte** | Alle Footprints als Foto-Pins mit Gruppierung, „In meiner Nähe“, Liste nach Entfernung, Karte/Satellit |
| **Entdecken** | Suche nach Personen/Reisen/Footprints, „Aktuell unterwegs“, Mitglieder, Länder im Kreis |
| **Reise** | Titelbild, Statistik, Karte mit GPS-Route, Zeitleiste, Sichtbarkeit Kreis/Privat, Bearbeiten/Löschen |
| **Sonstiges** | Login per E-Mail-Code (nur Eingeladene), JSON-Export, offline startbar, Demo-Modus |

## Sofort ausprobieren (Demo-Modus)

Ohne Supabase-Zugangsdaten läuft alles lokal im Browser (IndexedDB).

```bash
cd docs
python3 -m http.server 8000
```
Dann `http://localhost:8000` öffnen → Banner „Beispieldaten laden“.

> GPS und Kamera brauchen **HTTPS** (oder localhost). Für Tests auf dem Handy also direkt hosten (s. u.).

## Cloud einrichten (Supabase, kostenloser Plan reicht)

1. Auf <https://supabase.com> ein Projekt anlegen (Region: Frankfurt).
2. **SQL Editor** → Inhalt von `supabase/schema.sql` einfügen → *Run*.
   (Wer v1 schon eingerichtet hat: nur `supabase/002_kommentare_benachrichtigungen.sql` ausführen.)
3. **Authentication → Sign In / Providers → Email**: aktiv lassen, **„Allow new users to sign up“ ausschalten** (nur Eingeladene).
4. **Authentication → Emails → Templates → „Magic Link“**: den Code einbauen, z. B.
   `<p>Dein Wegspur-Code: <b>{{ .Token }}</b></p>`
   (Ein Code statt Link funktioniert auch in der installierten iPhone-App.)
5. **Authentication → Users → Invite user**: Familie und Freunde per E-Mail einladen.
6. **Project Settings → API**: `Project URL` und `anon public` Key in `docs/js/config.js` eintragen.

Der Anon-Key darf im Browser stehen – die Zeilen-Sicherheitsregeln (RLS) im Schema sorgen dafür, dass nur Mitglieder Daten sehen und jeder nur seine eigenen Sachen ändert.

## Hosten (GitHub Pages)

Reine statische Seite, kein Build nötig. Die App liegt im Ordner `docs/`.

Im Repo: **Settings → Pages → Source: „Deploy from a branch“ → Branch `main`, Ordner `/docs` → Save.**
Nach 1–2 Minuten läuft sie unter `https://mrfloyd84.github.io/wegspur/`. Auf dem Handy öffnen → „Zum Home-Bildschirm“.

## Claude-Webseite (Vorschau)

Die App ist zusätzlich als Claude-Webseite veröffentlicht. Dort läuft sie im Demo-Modus: Daten nur im jeweiligen Browser, keine Kartenkacheln (stattdessen Offline-Länderumrisse), kein GPS/Standort, keine Online-Ortssuche, kein Export. Für die echte Familien-Version: GitHub Pages + Supabase (oben).

## Ehrliche Grenzen

- **GPS im Hintergrund:** Web-Apps dürfen auf iPhone/Android kein GPS nutzen, wenn sie nicht im Vordergrund sind. Der Tracker zeichnet also nur auf, solange die App offen ist (Option „Bildschirm wachhalten“). Echtes Hintergrund-Tracking ginge nur mit einer nativen Hülle (z. B. Capacitor) – gute Kandidatin für eine spätere Phase.
- **Benachrichtigungen** erscheinen in der App (Abfrage jede Minute und beim Öffnen). Echte Push-Mitteilungen bei geschlossener App sind ein eigener Schritt (Web Push, auf dem iPhone ab iOS 16.4 nur als installierte App).
- **Ortsnamen** kommen von OpenStreetMap Nominatim (kostenlos, für kleine private Nutzung gedacht).
- **Kartenkacheln:** CARTO (dunkel) und Esri (Satellit), mit Quellenangabe.

## Geplante nächste Phasen

1. ~~Kommentare, Benachrichtigungen~~ ✔ · Push-Mitteilungen aufs Handy (Web Push), Follower innerhalb des Kreises
2. Reise-Statistiken ausbauen (Höhenprofil, Tage pro Land, Weltkarte „Meine Länder“)
3. Flyover-Video der Route (3D-Kamerafahrt, z. B. mit MapLibre GL)
4. Reisebuch als PDF
5. Optional: native Hülle mit Hintergrund-Tracking

## Aufbau

```
docs/
  index.html, manifest.webmanifest, sw.js
  css/app.css
  js/config.js          ← Supabase-Zugang hier eintragen
  js/app.js             Router + alle Ansichten
  js/geo.js             GPS-Tracker, EXIF, Fotoverkleinerung, Ortssuche
  js/store-supabase.js  Cloud-Datenschicht
  js/store-local.js     Demo-Datenschicht (gleiche Schnittstelle)
  js/demo-seed.js       Beispieldaten
  vendor/               Leaflet, exifr, supabase-js (lokal, kein CDN)
supabase/schema.sql     Tabellen, Sicherheitsregeln, Foto-Speicher
```
