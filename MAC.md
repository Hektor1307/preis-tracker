# Prüfung auf dem Mac

Viele große Shops (z. B. adidas, MediaMarkt, Amazon, YSL) blockieren Abrufe aus Rechenzentren wie GitHub Actions.
In Chrome auf Ihrem Mac zeigen sie ihre Seiten aber ganz normal an. Deshalb kann die tägliche Prüfung auf Ihrem Mac laufen.

## So funktioniert es

- **Keine feste Uhrzeit.** macOS ruft alle 15 Minuten ein kleines Prüfprogramm auf, solange der Mac wach ist.
- **Einmal am Tag.** Die App merkt sich, ob heute schon geprüft wurde. Eine durchgelaufene Prüfung zählt – auch wenn kein Shop einen Preis zeigte.
  Nur bei technischen Fehlern wird es am selben Tag erneut versucht (höchstens 3-mal).
- **Nur wenn Sie den Mac benutzen.** Gestartet wird nur, wenn die letzte Eingabe (Tastatur, Maus, Trackpad) höchstens 15 Minuten her ist.
- **Kein Nachholen.** Wird der Mac an einem Tag nicht benutzt, gibt es an diesem Tag keine Prüfung.
- **Normales Chrome, eigenes Profil.** Chrome öffnet sich im Hintergrund mit einem eigenen Profil (getrennt von Ihrem normalen Chrome),
  das Fenster wird minimiert. Die Seiten werden ganz normal geladen, höchstens 2 gleichzeitig und höchstens 1 pro Sekunde und Shop.
  robots.txt wird weiterhin beachtet. Es gibt **keine Tarnung**: keine gefälschten Browser-Merkmale, kein Lösen von CAPTCHAs, keine Proxys.
  Zeigt ein Shop eine Sperrseite, erscheint das als „blockiert“.
- **Suche bleibt in der Cloud.** Die Suchschlüssel (Tavily/Exa) liegen nur in der App. Der Mac bittet die App, die Suche auszuführen.
- **„Jetzt prüfen“** in der App wird vom Mac abgeholt, sobald er das nächste Mal benutzt wird (höchstens 15 Minuten).
  Wird er 6 Stunden lang nicht benutzt, verfällt die Anforderung.
- Sobald sich der Mac zum ersten Mal meldet, stellt die App die tägliche Prüfung automatisch auf „Auf meinem Mac“ um.
  Zurückstellen: *Einstellungen → Tägliche Prüfung → In der Cloud*.

## Einrichtung (einmalig)

1. Auf dem Mac in der App: *Einstellungen → Prüfung auf dem Mac → Mac-Schlüssel herunterladen*.
   Die Datei `preis-tracker-mac.json` landet in „Downloads“. Sie ist ein Zugangsschlüssel – nicht weitergeben.
2. Programm „Terminal“ öffnen und die dort angezeigte Zeile einfügen:
   `curl -fsSL https://<Ihre-App>/mac/installieren.sh | bash`

Das Skript braucht kein Administrator-Passwort. Es legt alles in `~/Library/Application Support/PreisTracker` ab
(Schlüssel, eine eigene Node.js-Kopie von nodejs.org mit geprüfter Prüfsumme, Prüfprogramm, Chrome-Prüfprofil, Protokoll)
und meldet die Aufgabe `de.preis-tracker.mac` bei macOS an. macOS zeigt dazu eventuell den Hinweis „Hintergrundobjekt hinzugefügt“.

Das Prüfprogramm aktualisiert sich höchstens einmal täglich selbst aus der App.

## Protokoll, Fehlersuche, Entfernen

- Protokoll: `~/Library/Application Support/PreisTracker/protokoll.txt`
- Neuer Schlüssel (z. B. wenn die Datei in falsche Hände geraten ist): in der App neu herunterladen und das Einrichtungsskript erneut ausführen.
  Der alte Schlüssel ist sofort ungültig.
- Entfernen: `curl -fsSL https://<Ihre-App>/mac/installieren.sh | bash -s -- --entfernen`
