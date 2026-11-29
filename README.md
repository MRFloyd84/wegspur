# Wegspur – dein persönlicher Reisebegleiter

Ein Reisetagebuch im Stil von FindPenguins, das **offline** funktioniert: Reisen anlegen, Footprints mit Fotos und Ort festhalten, die Route per GPS aufzeichnen, alles auf der Karte und in Statistiken sehen. Es gibt keinen Server und kein Konto, alles bleibt auf deinem Gerät.
Mit Mitreisenden gleichst du über **eine Datei in einem geteilten iCloud-Drive-Ordner** ab, genauso wie bei Reiseatelier.

**App:** https://mrfloyd84.github.io/wegspur/ (nach Aktivierung von GitHub Pages, siehe unten)

## Funktionen

| Bereich | Was drin ist |
|---|---|
| **Start** | GPS-Tracker-Schalter, „Neue Reise“, Reisen als Karten, **Filterleiste nach Reiseart** (Städtereise, Roadtrip, Wandern, Camping … oder eigene), Tagebuch aller Footprints, Abgleich-Leiste |
| **Footprint (+)** | Mehrere Fotos (werden verkleinert), Ort und Zeit automatisch aus den Foto-Daten, sonst aktueller Standort, Ortssuche, Pin auf der Karte verschieben |
| **Karte** | Alle Footprints als Foto-Pins mit Gruppierung, „In meiner Nähe“, Liste nach Entfernung, Karte oder Satellit, ⭐ **Hotspots** (Sehenswürdigkeiten) mit Details |
| **Route & Rundgang** | Eigene Navigation zu Fuß, mit dem Rad oder Auto: Ziel aus Hotspot, Footprint oder per Lang-Tippen; Rundgang mit bis zu 15 Zielen und bester Reihenfolge; deutsche Ansagen; gespeicherte Routen auch offline ablaufen |
| **Offline-Karten** | Bereich per Rahmen frei wählen, Detailstufe (Übersicht/Straßen/Detail), Größe vorab, Download mit Fortschritt und Abbrechen, Sehenswürdigkeiten aus OpenStreetMap mitspeichern, Bereiche verwalten/löschen; auch direkt von einer Reise aus |
| **Statistik** | Weltkarte mit besuchten Ländern, Anteil an der Welt, Kontinente, km, „× um die Erde“, Reisetage, Jahr für Jahr, Extrempunkte, Länderliste |
| **Ich** | Profil, Kennzahlen, Länder, alle Reisen |
| **Reise** | Titelbild, Statistik, Karte mit GPS-Route, Zeitleiste |
| **Erinnerung teilen** | Je Reise: **Reisebuch als PDF** (A5: Titelseite, Routenkarte mit Stationen, eine Seite je Footprint), **Webseite** (eine HTML-Datei mit Fotos und Karte, öffnet offline in jedem Browser), **Flyover-Video** (Kamerafahrt entlang der Route mit Foto-Karten, Hoch- oder Querformat) |
| **Abgleich & Sicherung** | Abgleich-Datei speichern und laden, Sicherung als Datei, Wiederherstellen (z. B. auf ein neues Handy), automatische Sicherheitskopien vor jedem Abgleich |

### Offline
- Die App startet ohne Internet (Service Worker).
- **Karte:** [OpenFreeMap](https://openfreemap.org), eine Vektorkarte auf Basis von OpenStreetMap. Kostenlos, ohne API-Schlüssel und ohne Konto, dargestellt mit MapLibre GL in Leaflet. (CARTO verlangt seit Herbst 2026 einen API-Schlüssel und wird nicht mehr genutzt.)
- **Offline-Karten:** Karte → ⤓ (oder auf einer Reise „Karte dieser Reise offline speichern“). Mit dem Rahmen wählst du das Gebiet, dazu die Detailstufe (Zoom 12/13/14, darüber wird die Vektorkarte scharf hochskaliert). Die App zeigt vorher die Zahl der Kartenteile und die Größe. Nach den Regeln von OpenFreeMap sind es pro Download höchstens 3000 Kartenteile und 50 MB, mit höchstens 4 gleichzeitigen Anfragen. Größere Gebiete teilst du in mehrere Bereiche auf. Stil, Symbole und Schriften werden mitgespeichert. Heruntergeladene Bereiche werden nie automatisch gelöscht.
- **Hotspots:** Museen, Burgen und Schlösser, Aussichtspunkte, Denkmäler, Kirchen, Zoos, Gipfel, Wasserfälle, Strände, Naturschutzgebiete … aus OpenStreetMap (Overpass-API), bis zu 500 je Bereich, sortiert nach Bedeutung. Offline verfügbar sind Name, Art, Beschreibung, Adresse, Öffnungszeiten und Eintritt. Ein Tipp auf einen Hotspot öffnet „Hier einen Footprint posten“ mit fertig eingetragenem Ort. Stolpersteine werden nicht geladen; über die Filterleiste (Museen · Burgen & Geschichte · Kirchen & Türme · Natur & Aussicht · Freizeit · Kunst im Freien · Gedenkorte) blendest du Arten ein und aus. Kunst im Freien und Gedenkorte sind anfangs aus.
- Zusätzlich bleiben Kartenteile, die du angesehen hast, gespeichert (bis ca. 3000).
- Satellitenbilder (Esri) dürfen laut Nutzungsbedingungen nicht offline gespeichert werden, deshalb wird nur die Straßenkarte heruntergeladen.
- Das Land eines Footprints wird ohne Internet erkannt. Nur der Ortsname und die Ortssuche brauchen eine Verbindung.

## Route & Rundgang

- **Starten:** Karte → 🧭, im Hotspot „🧭 Route hierher“ oder „➕ Rundgang“, auf einem Footprint „🧭 Route hierher“, oder lange auf die Karte tippen.
- **Planen:** Start ist dein Standort. Weitere Ziele setzt du per Tipp auf die Karte oder über „⭐ Hotspot hinzufügen“. Bei mehreren Zielen berechnet die App die kürzeste Reihenfolge, auf Wunsch als Rundweg zurück zum Start.
- **Navigieren:** Große Anzeige der nächsten Abbiegung, Restweg und Ankunftszeit, Ansagen über die Sprachausgabe des Handys (🔊/🔇). Der Bildschirm bleibt an. Wer abweicht, bekommt mit Internet automatisch eine neue Route, ohne Internet einen Pfeil zurück zur Route.
- **Offline:** Berechnen braucht Internet (Valhalla-Server von FOSSGIS, OpenStreetMap-Daten, höchstens eine Anfrage pro Sekunde). Eine gespeicherte Route läuft mit einer Offline-Karte des Gebiets komplett ohne Netz.
- **Grenzen:** keine Verkehrsinfos und keine Spurempfehlung. Für lange Autofahrten bleibt eine klassische Navi-App besser.

## Abgleich mit Mitreisenden (iCloud Drive)

1. **Einmalig:** In der Dateien-App in iCloud Drive einen Ordner „Wegspur“ anlegen → lange drücken → Teilen → Person hinzufügen, Berechtigung „Kann Änderungen vornehmen“. Jede Person trägt unter *Abgleich & Sicherung* ihren Namen ein.
2. **Bevor man etwas einträgt:** „Laden“ tippen und `wegspur-abgleich.json` aus dem Ordner wählen.
3. **Danach:** „Speichern“ tippen → „In Dateien sichern“ → Ordner „Wegspur“ → „Ersetzen“.

Neue Einträge beider Seiten werden zusammengeführt, Löschungen werden mit übertragen. Wurde derselbe Eintrag auf beiden Geräten geändert, gewinnt die neuere Änderung. Vor jedem Laden legt die App eine Sicherheitskopie an (die letzten 3 bleiben erhalten). Wer allein reist, nutzt die Datei einfach als Sicherung.

## GPS-Tracker

- Zeichnet alle 75 m oder spätestens alle 5 Minuten einen Punkt auf. Werte, die ungenauer als 150 m sind, werden verworfen. Das funktioniert auch ohne Internet.
- Während der Aufzeichnung zeigt eine Anzeige die GPS-Genauigkeit, wann der letzte Punkt gespeichert wurde und eine Warnung, wenn kein Signal da ist.
- **Web-Apps bekommen kein GPS, solange der Bildschirm gesperrt ist oder eine andere App läuft.** Das gilt auf dem iPhone und auf Android. Deshalb hält Wegspur den Bildschirm wach (Option beim Start). Pausen werden erkannt und gemeldet, und die Lücke wird auf der Karte gestrichelt gezeichnet.
- iPhone: Einstellungen → Datenschutz & Sicherheit → Ortungsdienste → Safari-Websites → „Beim Verwenden der App“ und „Genauer Standort“.
- Android: Standort für Chrome erlauben, „Genaue Position“ an, Energiesparmodus aus.

## Erinnerungen (PDF, Webseite, Video)

Alles wird auf dem Gerät erzeugt. Das Kartenbild ist ein Standbild der OpenFreeMap-Vektorkarte, offline aus dem Speicher. Fehlt dort etwas, werden die eingebauten Länderumrisse gezeichnet.
- **Flyover-Video:** Es wird in Echtzeit aufgenommen (ca. 15–60 Sekunden), währenddessen den Bildschirm anlassen. Bevorzugt entsteht MP4 (H.264 mit AAC- oder Opus-Ton), ältere Browser liefern WebM.
- **Fotos im Video:** An jeder Station erscheint eine Foto-Karte. Bei mehreren Fotos blendet sie nacheinander bis zu 4 Fotos durch (bei über 14 Stationen bis zu 2). Bis zu 3 Stationen werden bildfüllend gezeigt: die erste und die letzte mit Foto sowie die mit den meisten Fotos. Footprints ohne Ort werden nach ihrer Uhrzeit zwischen die Stationen einsortiert.
- **Musik:** Jedes Video bekommt automatisch eines von 7 gemeinfreien Stücken (CC0), jedes Mal ein anderes. Du kannst ein Stück auch gezielt wählen, eine eigene Audiodatei nehmen oder „Keine Musik“ einstellen. Dazu gibt es Soundeffekte (Flug-Rauschen, Glöckchen an den Stationen), die sich abschalten lassen. Die Musik wird beim ersten Start im Hintergrund gespeichert und funktioniert dann auch offline. Quellen: [`docs/music/CREDITS.md`](docs/music/CREDITS.md).
- Gespeichert bzw. geteilt wird über das Teilen-Menü (WhatsApp, Mail, Dateien …), sonst als Download.

## Android

- Mit Chrome öffnen und über den Hinweis „Installieren“ (oder Menü ⋮ → „App installieren“) als App einrichten.
- Abgleich über einen **geteilten Google-Drive-Ordner** (iCloud Drive gibt es auf Android nicht): „Speichern“ legt die Datei in „Downloads“. Von dort in den Drive-Ordner hochladen und die alte Datei ersetzen. „Laden“ öffnet die Dateiauswahl, dort links „Drive“ wählen.
- Gemischt iPhone + Android: ebenfalls Google Drive. Auf dem iPhone die Google-Drive-App installieren, dann erscheint Drive in der Dateien-App.
- Android entfernt beim Auswählen von Fotos oft die Ortsdaten. Dann nimmt Wegspur den aktuellen Standort.

## Wichtig auf dem iPhone

Wegspur über **Safari → Teilen → „Zum Home-Bildschirm“** installieren. Nur dann behält iOS die Daten dauerhaft. Reine Safari-Tabs dürfen nach einigen Tagen ohne Nutzung gelöscht werden.

## Hosten (GitHub Pages)

Reine statische Seite, kein Build nötig. Die App liegt im Ordner `docs/`.
Im Repo: **Settings → Pages → Source: „Deploy from a branch“ → Branch `main`, Ordner `/docs` → Save.**

Zum lokalen Ausprobieren: `cd docs && python3 -m http.server 8000` → http://localhost:8000

## Ehrliche Grenzen

- **GPS im Hintergrund:** gibt es für Web-Apps nicht (siehe GPS-Tracker). Echtes Hintergrund-Tracking ginge nur mit einer nativen App.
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
