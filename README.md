# Wegspur – dein persönlicher Reisebegleiter

Ein Reisetagebuch im Stil von FindPenguins, das **offline** funktioniert: Reisen anlegen, Footprints mit Fotos und Ort festhalten, die Route per GPS aufzeichnen, alles auf der Karte und in Statistiken sehen. Es gibt keinen Server und kein Konto, alles bleibt auf deinem Gerät.
Mit Mitreisenden gleichst du über **eine Datei in einem geteilten iCloud-Drive-Ordner** ab, genauso wie bei Reiseatelier.

**App:** https://mrfloyd84.github.io/wegspur/ (nach Aktivierung von GitHub Pages, siehe unten)

## Funktionen

| Bereich | Was drin ist |
|---|---|
| **Start** | GPS-Tracker-Schalter, „Neue Reise“, Reisen als Karten, Tagebuch aller Footprints, Abgleich-Leiste |
| **Footprint (+)** | Mehrere Fotos (werden verkleinert), Ort und Zeit automatisch aus den Foto-Daten, sonst aktueller Standort, Ortssuche, Pin auf der Karte verschieben |
| **Karte** | Alle Footprints als Foto-Pins mit Gruppierung, „In meiner Nähe“, Liste nach Entfernung, Karte oder Satellit |
| **Statistik** | Weltkarte mit besuchten Ländern, Anteil an der Welt, Kontinente, km, „× um die Erde“, Reisetage, Jahr für Jahr, Extrempunkte, Länderliste |
| **Ich** | Profil, Kennzahlen, Länder, alle Reisen |
| **Reise** | Titelbild, Statistik, Karte mit GPS-Route, Zeitleiste |
| **Abgleich & Sicherung** | Abgleich-Datei speichern und laden, Sicherung als Datei, Wiederherstellen (z. B. auf ein neues Handy), automatische Sicherheitskopien vor jedem Abgleich |

### Offline
- Die App startet ohne Internet (Service Worker).
- Kartenausschnitte, die du einmal angesehen hast, werden gespeichert (bis ca. 4000 Kacheln). Ohne Kacheln zeigt die Karte Ländergrenzen.
- Das Land eines Footprints wird ohne Internet erkannt. Nur der Ortsname und die Ortssuche brauchen eine Verbindung.

## Abgleich mit Mitreisenden (iCloud Drive)

1. **Einmalig:** In der Dateien-App in iCloud Drive einen Ordner „Wegspur“ anlegen → lange drücken → Teilen → Person hinzufügen, Berechtigung „Kann Änderungen vornehmen“. Jede Person trägt unter *Abgleich & Sicherung* ihren Namen ein.
2. **Bevor man etwas einträgt:** „Laden“ tippen und `wegspur-abgleich.json` aus dem Ordner wählen.
3. **Danach:** „Speichern“ tippen → „In Dateien sichern“ → Ordner „Wegspur“ → „Ersetzen“.

Neue Einträge beider Seiten werden zusammengeführt, Löschungen werden mit übertragen. Wurde derselbe Eintrag auf beiden Geräten geändert, gewinnt die neuere Änderung. Vor jedem Laden legt die App eine Sicherheitskopie an (die letzten 3 bleiben erhalten). Wer allein reist, nutzt die Datei einfach als Sicherung.

## Wichtig auf dem iPhone

Wegspur über **Safari → Teilen → „Zum Home-Bildschirm“** installieren. Nur dann behält iOS die Daten dauerhaft. Reine Safari-Tabs dürfen nach einigen Tagen ohne Nutzung gelöscht werden.

## Hosten (GitHub Pages)

Reine statische Seite, kein Build nötig. Die App liegt im Ordner `docs/`.
Im Repo: **Settings → Pages → Source: „Deploy from a branch“ → Branch `main`, Ordner `/docs` → Save.**

Zum lokalen Ausprobieren: `cd docs && python3 -m http.server 8000` → http://localhost:8000

## Ehrliche Grenzen

- **GPS im Hintergrund:** Web-Apps bekommen kein GPS, solange sie im Hintergrund sind. Der Tracker zeichnet nur auf, während die App offen ist (Option „Bildschirm wachhalten“).
- **Abgleich ist nicht live:** Änderungen sieht die andere Person erst, wenn du speicherst und sie lädt.
- **Größe der Abgleich-Datei:** Fotos werden auf 1600 px verkleinert, das sind etwa 250–400 KB pro Foto. 200 Fotos ergeben eine Datei von rund 70 MB.

## Optionale Cloud-Version (ausgeblendet)

Im Code steckt weiterhin eine Variante mit Supabase: Login für Familie und Freunde, gemeinsamer Feed, Likes, Kommentare, Benachrichtigungen. Sie ist ausgeblendet. Zum Aktivieren in `docs/js/config.js` die Supabase-Daten eintragen und `SOCIAL: true` setzen, das Datenbank-Schema liegt in `supabase/`.

## Aufbau

```
docs/
  index.html, manifest.webmanifest, sw.js
  css/app.css
  js/config.js          Einstellungen (SOCIAL, Supabase optional)
  js/app.js             Router + alle Ansichten, Abgleich-Oberfläche
  js/store-local.js     Offline-Datenschicht + Abgleich/Sicherung
  js/store-supabase.js  optionale Cloud-Datenschicht
  js/geo.js             GPS-Tracker, Foto-Daten, Ortssuche, Offline-Ländererkennung
  js/world-data.js      Weltkarte (Natural Earth) + Länderliste
  js/demo-seed.js       Beispieldaten
  vendor/               Leaflet, exifr, d3-geo, topojson, supabase-js (lokal, kein CDN)
supabase/               Schema für die optionale Cloud-Version
```
