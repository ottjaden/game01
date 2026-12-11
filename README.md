# Skiabfahrt 3D – Lauberhorn & Streif

Ein 3D-Abfahrtsspiel für den Browser, gebaut mit three.js. Es gibt einen Fahrer und zwei Abfahrten: die Lauberhorn in Wengen und die Streif in Kitzbühel.

## Steuerung
- **Handy:** Zum Lenken das Handy nach links oder rechts neigen. Zum Bremsen den Bildschirm gedrückt halten. Ohne Bewegungssensor lenkt man durch Tippen auf das linke oder rechte Drittel des Bildschirms.
- **PC:** Mit ← und → lenken, mit ↓ oder S bremsen. P pausiert, C wechselt die Kamera.

## Gelände und Strecken
- **Gelände:** Das Gelände stammt aus echten Höhendaten (AWS Terrain Tiles, Mapzen/SRTM).
  - In der Nähe der Strecke beträgt das Raster 10 m.
  - Im Hintergrund zeigt ein Panorama von etwa 36 km × 36 km die umliegenden Berge, etwa Eiger, Mönch und Jungfrau bzw. den Wilden Kaiser.
- **Streckenführung:** Die Linien wurden anhand des Höhenmodells und der bekannten Streckenabschnitte rekonstruiert, zum Beispiel Russisprung, Hundschopf, Canadian Corner, Kernen-S und Hanneggschuss in Wengen sowie Mausefalle, Steilhang, Seidlalm, Hausbergkante und Zielschuss in Kitzbühel.
  - Start- und Zielhöhe entsprechen den offiziellen Werten.
  - Die Linien sind nicht vermessen.
- **Daten neu erzeugen:** Die Daten in `data/` erzeugt `python3 tools/build_track.py wengen kitz`. Dafür werden numpy, scipy, Pillow und ein Internetzugang für die Höhenkacheln gebraucht.

## Starten
Ein statischer Webserver reicht, zum Beispiel `python3 -m http.server`. Danach `index.html` öffnen.

Parameter in der URL:
- `?track=kitz` wählt die Streif.
- `?q=low` stellt die Grafik niedriger ein.
- `?auto` lässt den Autopiloten fahren.

Die Seite ist eine PWA. Für den App Store kann sie später mit Capacitor verpackt werden.
