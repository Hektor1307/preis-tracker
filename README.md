# Preis-Tracker

Private Web-App, die bis zu **20 Produkte** täglich automatisch überwacht, weltweit nach seriösen Angeboten mit Lieferung nach Deutschland sucht, den **echten Gesamtpreis** (inkl. Versand, Steuern, Einfuhrabgaben) speichert und Sie bei einem **neuen historischen Tiefstpreis** per Push-Mitteilung auf Mac, iPhone und iPad informiert.

- Läuft vollständig in der Cloud (Cloudflare + GitHub) – Ihr Mac muss nicht eingeschaltet sein.
- **0 € laufende Kosten** im Rahmen der kostenlosen Tarife, ohne Kreditkarte (`KOSTEN.md`).
- Keine erfundenen Preise: Gespeichert wird nur, was auf einer Händlerseite bestätigt wurde. Lücken bleiben Lücken.
- Komplett auf Deutsch, Euro, deutsche Zeit- und Zahlenformate.

## Erste Schritte

👉 **`DEPLOYMENT.md`** – Einrichtung Schritt für Schritt (ca. 30–45 Minuten, ohne Programmierkenntnisse).

## Funktionen

| Bereich | Inhalt |
|---|---|
| **Dashboard** | Kennzahlen, kompakte Heatmap, aktuelle Angebote, neue Tiefstpreise, Preisveränderungen, Systemstatus |
| **Produkte** | Hinzufügen per Link (Daten werden automatisch ausgelesen und von Ihnen geprüft), Bearbeiten, Pausieren, Archivieren, Löschen; Filter und Suche |
| **Produktseite** | interaktives Preisdiagramm (7 Tage bis alles), Historientabelle, letzte Prüfung mit allen geprüften Angeboten und Begründungen, unbestätigte Treffer zum Bestätigen |
| **Preis-Heatmap** | je Produkt eigene Farbskala über die gesamte Historie (dunkelgrün = Tiefstpreis … rot = Höchstpreis), drei Preisreihen, Symbole ▼▲ für Farbsehschwäche, Antippen für Tagesdetails |
| **Aktuelle Angebote** | Produkte unter dem offiziellen Preis oder auf Tiefstpreis |
| **Benachrichtigungen** | Mitteilungszentrale, Zustellstatus je Gerät |
| **Archiv** | archivierte Produkte mit vollständiger Historie |
| **Einstellungen** | Prüfzeit, Zeitzone, PLZ, erlaubte Warenzustände, Push je Gerät, Händler (erlauben/sperren/Einstufung/Versandregel), Export **XLSX/CSV/JSON**, Sicherung einspielen, Kontingente, Prüfläufe, Protokoll |

## Dokumentation

| Datei | Inhalt |
|---|---|
| `DEPLOYMENT.md` | Einrichtung und Installation auf Ihren Geräten |
| `MAC.md` | tägliche Prüfung auf Ihrem Mac in Chrome (einmal am Tag, sobald der Mac benutzt wird) |
| `ARCHITEKTUR.md` | Aufbau, gewählte Dienste und Begründung, Grenzen |
| `DATENQUELLEN.md` | woher Preise kommen, Abgleich, Händlerbewertung, Regeln beim Abruf |
| `KOSTEN.md` | kostenlose Kontingente und Schutz vor Kosten |
| `TESTBERICHT.md` | was getestet ist – echt, simuliert, noch ungetestet |
| `WARTUNG.md` | Pflege und Fehlerbehebung |
| `.env.example` | Liste aller Einstellungen (ohne echte Werte) |

## Technik in Kürze

Cloudflare Worker (Oberfläche, API, Datenbank D1, Zeitplan, Web Push) · GitHub Actions (tägliche Recherche in Node.js) · Preact + Vite · TypeScript · Vitest. Details in `ARCHITEKTUR.md`. Seit 12/2026 kann die tägliche Prüfung stattdessen auf Ihrem Mac in Chrome laufen (`MAC.md`).

## Hinweise

- Händlerbewertungen sind Einschätzungen anhand öffentlich prüfbarer Merkmale, **keine Garantie**.
- Die App respektiert robots.txt und umgeht keine Bot-Schutzmaßnahmen. Manche Shops lassen sich daher nicht automatisch prüfen.
- Dieses Repository enthält keine Zugangsdaten und keine persönlichen Daten. Testdaten sind künstlich (Marke „TESTMARKE“, Domains `*.example`).
