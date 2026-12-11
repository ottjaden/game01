# Ski Abfahrt

Ein einfaches Abfahrts-Skispiel als Web-App (PWA): ein Fahrer, zwei Weltcup-Klassiker.

- **Lauberhorn, Wengen (SUI)**: 4'480 m, Start 2315 m, Ziel 1287 m. Mit Russisprung, Traverse, Hundschopf, Minschkante, Canadian Corner, Alpweg, Kernen-S, Wasserstation (Bahnunterführung), Langentrejen, Hanneggschuss, Seilersboden, Silberhornsprung, Österreicherloch, Ziel-S und Zielsprung
- **Streif, Kitzbühel (AUT)**: 3'312 m, Start 1665 m, Ziel 805 m, bis 85 % Gefälle. Mit Mausefalle, Karussell, Steilhang, Brückenschuss, Gschöss, Alte Schneise, Seidlalm, Lärchenschuss, Oberhausberg, Hausbergkante, Querfahrt, Zielschuss und Zielsprung

Länge und Höhendifferenz entsprechen den echten Strecken. Die Abschnitte sind in der echten Reihenfolge nachgebaut.

## Steuerung

| | PC | Handy |
|---|---|---|
| Lenken | ← / → (oder A / D) | Handy quer halten und wie ein Lenkrad neigen |
| Bremsen | ↓ oder S | Finger auf den Bildschirm |
| Pause / Neustart | P / R | Pause-Knopf |

Sprünge entstehen automatisch an den Geländekanten. Wer zu schnell in die Kurven fährt, landet im Netz.
Bestzeiten und Zwischenzeiten werden im Browser gespeichert.

## Starten

Es ist kein Build nötig. Den Ordner mit einem beliebigen Webserver ausliefern, zum Beispiel:

```bash
python3 -m http.server 8000
```

Dann `http://localhost:8000` öffnen. Die Neigungssteuerung braucht auf dem Handy HTTPS.

## App Store (später)

Die App ist als PWA aufgebaut (`manifest.webmanifest`, `sw.js`, Icons). Für den App Store kann man sie später zum Beispiel mit Capacitor in eine iOS-App verpacken.
