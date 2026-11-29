# Kosten

**Ziel: 0 € laufende Kosten.** Alle Dienste werden im kostenlosen Tarif und **ohne hinterlegte Kreditkarte** genutzt. Wird ein Kontingent erreicht, wird der Dienst **gesperrt oder pausiert – nicht berechnet**. Es gibt keine automatischen Upgrades.

| Dienst | Kostenloser Umfang | Bedarf der App (20 Produkte) | Was passiert am Limit |
|---|---|---|---|
| Cloudflare Workers (Free) | 100.000 Anfragen/Tag, 10 ms CPU je Anfrage | wenige Hundert Anfragen/Tag | Anfragen werden bis Mitternacht (UTC) abgelehnt |
| Cloudflare D1 (Free) | 5 GB Speicher, 5 Mio. Lesezeilen/Tag, 100.000 Schreibzeilen/Tag | einige MB nach Jahren, < 5.000 Schreibzeilen/Tag | Abfragen werden abgelehnt, nichts berechnet |
| GitHub Actions | öffentliches Repository: unbegrenzt; privat: 2.000 Min./Monat | ≈ 5–10 Min. pro Tag ≈ 150–300 Min./Monat | privat: Läufe pausieren bis Monatsende |
| Tavily | 1.000 Suchen/Monat | 1 Suche je Produkt und Tag ≈ 600/Monat; App stoppt bei 90 % | Suche pausiert; bekannte Händler werden weiter geprüft |
| Exa (optional) | kostenloses Startguthaben | wie Tavily | Suche pausiert |
| EZB-Wechselkurse | frei | 1 Abruf/Tag | – |
| Web Push (Apple/Google/Mozilla) | frei | – | – |

## Was ausdrücklich **nicht** genutzt wird

- **Brave Search API:** erfordert eine Kreditkarte. Der Adapter ist vorhanden, bleibt aber aus, solange `BRAVE_API_KEY` nicht gesetzt ist. Bitte nur nach bewusster Entscheidung einrichten.
- **eBay Browse API:** erfordert eine Freischaltung durch eBay (kostenlos, aber mit Antragsprozess). Adapter vorhanden, standardmäßig aus.
- **Claude / Anthropic-API:** Die App benötigt **keine** KI-Schnittstelle und kein geöffnetes Chatfenster.

## Selbst gesetzte Grenzen in der App

- Höchstens **20 aktive Produkte**.
- Suchkontingent: Standard **90 %** des kostenlosen Monatsumfangs (Einstellungen → Allgemein).
- Höchstens 6 neue Händlerseiten je Produkt und Tag, höchstens 4 parallele Abrufe, mindestens 1,1 Sekunden Abstand je Händler.
- Den aktuellen Verbrauch sehen Sie unter **Einstellungen → System & Protokoll**.

## Wenn Sie doch etwas buchen möchten

Nichts davon ist nötig. Sollten Sie später mehr Produkte oder mehr Suchen wünschen, wäre der nächste Schritt **Cloudflare Workers Paid (5 US-$/Monat)** oder ein größerer Suchtarif. Bitte entscheiden Sie das selbst; die App bucht nie etwas.
