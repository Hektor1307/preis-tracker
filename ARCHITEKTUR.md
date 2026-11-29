# ARCHITEKTUR – Preis-Tracker mit Preis-Heatmap

Stand der Prüfung: 29.11.2026. Alle Tarifangaben wurden an diesem Tag in den offiziellen Dokumentationen nachgelesen (Quellen am Ende). Tarife ändern sich – bitte `KOSTEN.md` alle paar Monate gegenprüfen.

---

## 1. Ergebnis der Machbarkeitsanalyse in Kürze

| Frage | Ergebnis |
|---|---|
| Läuft die tägliche Prüfung ohne eingeschalteten Mac? | **Ja.** Zeitsteuerung über Cloudflare (Cron Trigger), Recherche läuft auf GitHub-Servern (GitHub Actions). |
| Ein Datenbestand für Mac, iPhone, iPad? | **Ja.** Cloudflare D1 (SQLite-Datenbank in der Cloud), Zugriff per Browser/PWA. |
| PWA und Push auf Mac und iPhone? | **Ja**, mit Einschränkung: Auf iPhone/iPad funktioniert Push nur, wenn die App über „Zum Home-Bildschirm“ installiert wurde (ab iOS/iPadOS 16.4). Auf dem Mac ab Safari 16.1 (macOS Ventura). |
| 0 € laufende Kosten? | **Ja**, mit allen gewählten Diensten im kostenlosen Tarif, ohne hinterlegte Kreditkarte. Bei Überschreitung werden Dienste **gesperrt, nicht berechnet**. |
| Vollständige, kostenlose weltweite Internetsuche? | **Nein – nicht realisierbar.** Siehe Abschnitt 4. Umgesetzt wird die bestmögliche kostenlose Variante: mehrere unabhängige Websuch-Indizes mit Monatskontingent, plus erneute Prüfung bereits bekannter Händler und Ihrer eigenen Händlerlinks. |
| Werden Preise erfunden oder geschätzt? | **Nein.** Ein Preis wird nur gespeichert, wenn er direkt auf der Händlerseite aus maschinenlesbaren Produktdaten gelesen und alle Pflichtkosten bekannt sind. |

---

## 2. Gewählte Architektur

```
                ┌─────────────────────────────────────────────┐
  iPhone / iPad │  Browser / installierte PWA (Safari)         │
  Mac           │  - Dashboard, Heatmap, Detailseiten          │
                │  - Service Worker: Offline-Hülle + Push      │
                └───────────────┬─────────────────────────────┘
                                │ HTTPS (Login-Cookie)
                ┌───────────────▼─────────────────────────────┐
                │  Cloudflare Worker  (kostenloser Tarif)      │
                │  - liefert die Web-App aus                   │
                │  - REST-API (nur mit Login)                  │
                │  - Datenbank D1 (Preishistorie)              │
                │  - Web Push (VAPID) an Apple/Mozilla/Google  │
                │  - Cron: stündlich prüfen, ob 08:00 Berlin   │
                │    erreicht ist → startet Recherche          │
                │  - Erkennt ausgefallene Läufe, holt nach     │
                └───────▲───────────────────────┬─────────────┘
       Ergebnisse (mit  │                       │ „Recherche starten“
       geheimem Token)  │                       │ (GitHub-API)
                ┌───────┴───────────────────────▼─────────────┐
                │  GitHub Actions  (kostenloser Tarif)         │
                │  „Recherche-Engine“ (Node.js)                │
                │  1. offizielle Produktseite prüfen           │
                │  2. bekannte Händlerlinks erneut prüfen      │
                │  3. neue Angebote suchen (Such-APIs)         │
                │  4. jede Fundstelle direkt verifizieren      │
                │  5. Händler bewerten, Gesamtpreis berechnen  │
                └───────┬─────────────────────────────────────┘
                        │ HTTPS (respektiert robots.txt)
          ┌─────────────▼───────────┬──────────────┬──────────────┐
          │ Händler-/Herstellerseiten│ Tavily-Suche │ Exa-Suche    │ EZB-Wechselkurse, RDAP (Domainalter)
          └─────────────────────────┴──────────────┴──────────────┘
```

### Warum diese Kombination?

1. **Cloudflare Worker + D1** für App, API, Datenbank und Push:
   - Kein Einschlafen inaktiver Projekte (anders als Supabase, das kostenlose Projekte nach Inaktivität pausiert).
   - Kostenloser Tarif: 100.000 Anfragen/Tag, D1 mit 5 GB Speicher, 5 Mio. gelesenen und 100.000 geschriebenen Zeilen pro Tag. Beim Überschreiten schlagen Abfragen bis Mitternacht (UTC) fehl – es entstehen **keine Kosten** (Durchsetzung seit 01.09.2026).
   - Cron Trigger von Cloudflare sind pünktlich und zuverlässig (anders als die Zeitpläne von GitHub Actions, die laut GitHub verzögert oder bei hoher Last sogar verworfen werden können).
2. **GitHub Actions** für die eigentliche Recherche:
   - Der kostenlose Cloudflare-Tarif erlaubt nur **10 ms Rechenzeit pro Aufruf**. Das reicht nicht, um zuverlässig große Händlerseiten (oft 0,5–2 MB HTML) zu analysieren. GitHub Actions hat diese Grenze nicht (bis 6 Stunden pro Lauf).
   - Privates Repository: 12 US-$ Rechenguthaben pro Monat inklusive (≈ 2.000 Linux-Minuten). Ohne hinterlegte Zahlungsmethode wird bei Erschöpfung **blockiert, nicht berechnet**.
   - Die Engine wird nicht über den (unzuverlässigen) GitHub-Zeitplan gestartet, sondern vom Cloudflare-Cron per API. Zusätzlich gibt es einen GitHub-Zeitplan als Reserve; doppelte Läufe werden von der Datenbank-Sperre verhindert.
3. **Vite + Preact** (Frontend): sehr klein, schnell auf dem iPhone, wird beim Deployment automatisch gebaut. Diagramme und Heatmap sind ohne zusätzliche Bibliotheken als SVG/HTML umgesetzt (weniger Abhängigkeiten = weniger Wartung). Excel-Export mit ExcelJS (wird nur beim Export geladen).

### Verworfene Alternativen

| Option | Grund |
|---|---|
| Alles in Cloudflare Workers (auch die Recherche) | 10 ms CPU-Grenze im kostenlosen Tarif. Möglich mit Workers Paid (5 US-$/Monat) – als Ausweichoption dokumentiert. |
| Supabase | Pausiert kostenlose Projekte bei Inaktivität; Edge Functions ebenfalls zeitbegrenzt. |
| Vercel Hobby | Cron nur einmal täglich, kurze Funktionslaufzeiten, kommerzielle Nutzung eingeschränkt; Datenbank nur über Drittanbieter. Keine Vorteile gegenüber Cloudflare. |
| Nur GitHub-Zeitplan | Laut GitHub-Dokumentation Verzögerungen möglich und Jobs können bei hoher Last verworfen werden; in öffentlichen Repos Abschaltung nach 60 Tagen ohne Aktivität. |

---

## 3. Verwendete Technologien

| Bereich | Technologie |
|---|---|
| Sprache | TypeScript (überall gleich: Worker, Engine, Frontend, Tests) |
| Hosting/API | Cloudflare Workers (Static Assets + API) |
| Datenbank | Cloudflare D1 (SQLite), Migrationen in `migrations/` |
| Recherche | Node.js 22 in GitHub Actions (`src/engine/`) |
| Frontend | Preact, Vite, eigene SVG-Diagramme, CSS mit hellem/dunklem Modus |
| Push | Web Push Standard (RFC 8030/8291/8292, VAPID), selbst implementiert mit Web Crypto |
| Tests | Vitest |
| Deployment | GitHub Actions + Wrangler (Cloudflare-CLI) |

---

## 4. Tatsächlich verfügbare Suchmöglichkeiten (ehrliche Einordnung)

### Was es **nicht** (mehr) kostenlos gibt

- **Google Custom Search JSON API**: für Neukunden geschlossen, wird am **01.01.2027 eingestellt**.
- **Bing Search API**: 2025 eingestellt.
- **Google Shopping, idealo, Geizhals**: keine öffentliche, kostenlose Schnittstelle; automatisiertes Auslesen der Seiten ist laut Nutzungsbedingungen nicht erlaubt → wird **nicht** gemacht.
- **eBay Browse API**: technisch ideal (5.000 Aufrufe/Tag, Filter für Zustand und Lieferland), aber der Produktivzugang ist laut eBay nur für Partner nach Antrag und Vertragsprüfung freigegeben, ohne Zusage. → Als optionaler Adapter vorbereitet, standardmäßig aus.
- **Amazon Product Advertising API**: nur für Partnerprogramm-Mitglieder mit Verkäufen.
- **Brave Search API**: 5 US-$ Guthaben/Monat (~1.000 Suchen), aber **Kreditkarte erforderlich**. → Adapter vorhanden, wird nur nach Ihrer ausdrücklichen Zustimmung genutzt.

### Was kostenlos und ohne Kreditkarte nutzbar ist

| Quelle | Kontingent (Stand 11/2026) | Einsatz |
|---|---|---|
| **Tavily Search API** | 1.000 Credits/Monat, 1 Credit pro einfacher Suche, keine Kreditkarte | 1 Suche pro Produkt und Tag ≈ 600/Monat |
| **Exa Search API** | ca. 10 US-$ Guthaben/Monat ohne Kreditkarte (laut Vergleichsübersicht; vor Einrichtung auf exa.ai prüfen) | 1 Suche pro Produkt und Tag, ergänzender Index |
| **Direkte Händlerseiten** | unbegrenzt, aber höflich (robots.txt, max. 1 Abruf/Sekunde pro Händler) | Verifikation jedes Angebots |
| **Ihre eigenen Händlerlinks** | – | täglich geprüft |
| **Bereits gefundene Händlerlinks** | – | täglich erneut geprüft |
| **EZB-Referenzkurse** | kostenlos, offiziell | Währungsumrechnung |
| **RDAP** (Domain-Registrierungsdaten) | kostenlos | Domainalter für Seriositätsprüfung |

**Konsequenz:** Die App durchsucht **zwei kommerzielle Websuch-Indizes** und **alle bisher bekannten Händlerseiten** – das ist keine vollständige Internetsuche. Die Benutzeroberfläche zeigt bei jeder Prüfung genau an, welche Quellen durchsucht wurden und welche nicht erreichbar waren. Suchergebnisse werden niemals als Preisnachweis verwendet: Jede Fundstelle wird direkt auf der Händlerseite geprüft.

### Bekannte Einschränkungen beim direkten Abruf

- Viele große Shops und Luxusmarken (z. B. mit Akamai/Cloudflare-Bot-Schutz) blockieren automatisierte Abrufe aus Rechenzentren. Die Engine **umgeht keine Sperren und keine CAPTCHAs** – solche Seiten werden als „Automatisierte Abfrage blockiert“ angezeigt. Für die offizielle Seite können Sie dann Produktdaten beim Hinzufügen manuell eintragen.
- Preise werden aus strukturierten Produktdaten (schema.org JSON-LD, Microdata, Open-Graph-Produkt-Tags) gelesen. Seiten, die Preise nur per JavaScript nachladen, liefern ggf. keinen Preis → Status „Preis nicht eindeutig bestimmbar“. (Kein Headless-Browser, um die Laufzeit und Sperrrisiken klein zu halten; als spätere Erweiterung möglich.)
- Versandkosten nach Deutschland stehen nur bei einem Teil der Shops maschinenlesbar auf der Seite (`shippingDetails`). Für andere Händler können Sie in den Einstellungen eine Versandregel hinterlegen (z. B. „4,95 €, frei ab 50 €“). Ohne bekannte Versandkosten gilt ein Angebot als **unvollständig berechnet** und zählt nicht als Bestpreis.
- **Einfuhrabgaben** (Nicht-EU-Händler): Seit 01.07.2026 gilt in der EU für Sendungen bis 150 € eine pauschale Zollgebühr von 3 € pro Warenposition (befristet bis 01.07.2028), darüber normale Zollsätze je Warenart, zusätzlich 19 % Einfuhrumsatzsteuer, ggf. Bearbeitungsgebühren der Paketdienste. Weil Zollsatz und Gebühren vom Einzelfall abhängen, gelten Nicht-EU-Angebote nur dann als vollständig berechnet, wenn der Händler nachweislich verzollt liefert (DDP) – das können Sie pro Händler bestätigen. Ansonsten: „Einfuhrkosten unbekannt“.
- **Gutscheincodes** werden nicht automatisch angewendet (es gibt keine verlässliche, kostenlose Quelle für nachweislich gültige Codes). Mitglieds- und Neukundenpreise werden erkannt, soweit gekennzeichnet, und nicht in den regulären Vergleich übernommen.

---

## 5. Produktidentifikation und Händlerbewertung (Kurzfassung)

**Übereinstimmung** (0–100 Punkte, nachvollziehbar aufgelistet):
- GTIN/EAN identisch: +50; unterschiedlich → Ausschluss.
- Herstellerartikelnummer/SKU identisch: +30; unterschiedlich → Ausschluss.
- Marke muss übereinstimmen (sonst Ausschluss).
- Titelähnlichkeit: bis +20; abweichende Generations-/Modellnummern → Ausschluss.
- Farbe/Größe: abweichend → Ausschluss; unbekannt → höchstens „unsicher“.
- Schlüsselwörter für Zubehör, Replikate, „inspired by“, gebraucht usw. → Ausschluss.
- **Sicher** nur bei ≥ 80 Punkten **und** einer übereinstimmenden Kennung (GTIN oder Artikelnummer) **und** bestätigter gewünschter Variante. Alles andere erscheint höchstens als „unbestätigter Treffer“.

**Händler-Seriosität** (0–100 Punkte): Impressum mit Handelsregister/USt-IdNr., Kontaktwege, Versand- und Widerrufsseiten, Domainalter (RDAP), Zahlungsarten, auffällige Preisabweichung (> 45 % unter offiziellem Preis), kuratierte Liste großer bekannter Händler, Marktplatz-Verkäufer. Stufen: Vertrauenswürdig (≥ 70), wahrscheinlich vertrauenswürdig (50–69), nicht ausreichend überprüfbar (30–49), verdächtig (< 30 oder Warnsignal). Nur die ersten beiden Stufen fließen in den Preisvergleich ein. Manuelle Korrektur, Sperr- und Freigabeliste sind möglich. Die Bewertung ist **keine Garantie**. Unabhängige Händlerbewertungsportale (Trustpilot, Trusted Shops) bieten keine kostenlose API – das wird ehrlich als „nicht automatisch geprüft“ angezeigt.

Details: `DATENQUELLEN.md`.

---

## 6. Ressourcenverbrauch: 20 Produkte, 1 Prüfung pro Tag, 30 Tage

| Ressource | Annahme pro Tag | 30 Tage | Kostenloses Limit | Auslastung |
|---|---|---|---|---|
| Tavily-Suchen | 20 | 600 | 1.000/Monat | 60 % |
| Exa-Suchen | 20 | 600 | ≈ 10 US-$ Guthaben (≈ 1.400+ Suchen) | ≈ 40 % |
| Abrufe von Händlerseiten | ≈ 20 × (1 offiziell + ≤ 5 bekannte + ≤ 6 neue) + ≈ 50 Händlerprüfungen ≈ 290 | ≈ 8.700 | kein Kontingent (Höflichkeitsgrenzen) | – |
| GitHub-Actions-Minuten | ≈ 5–8 min | ≈ 150–240 min | ≈ 2.000 min (privat) | ≈ 10 % |
| Worker-Anfragen | ≈ 24 Cron + ≈ 30 Engine + ≈ 500 App-Nutzung | ≈ 17.000 | 100.000 **pro Tag** | < 1 % |
| D1 geschriebene Zeilen | ≈ 600 (inkl. Indizes) | ≈ 18.000 | 100.000 **pro Tag** | < 1 % |
| D1 gelesene Zeilen | ≈ 50.000 (mehrfaches Öffnen der Heatmap) | – | 5 Mio. **pro Tag** | 1 % |
| D1 Speicher | Tagespreise ≈ 60 KB/Tag, Prüfdetails 30 Tage aufbewahrt | ≈ 25 MB/Jahr | 5 GB | < 1 % |
| Cron Trigger | 1 (stündlich) | – | 5 pro Konto | 20 % |
| Web Push | 0–20 Nachrichten | – | kostenlos (Apple/Google/Mozilla) | – |

Ergebnis: **0 € laufende Kosten**, mit deutlichem Puffer. Die App zeigt den Verbrauch der Such-APIs in den Einstellungen an und stoppt Suchanfragen automatisch, bevor ein Monatskontingent ausgeschöpft ist (Standard: 90 %).

---

## 7. Benötigte externe Benutzerkonten

| Konto | Zweck | Tarif | Kreditkarte |
|---|---|---|---|
| GitHub | Code, Recherche-Läufe, automatisches Deployment | Free | nein |
| Cloudflare | Web-App, Datenbank, Zeitsteuerung, Push | Workers Free | nein |
| Tavily | Websuche | Researcher (kostenlos) | nein |
| Exa (optional) | zweiter Suchindex | kostenloses Guthaben | nein (bei Anmeldung prüfen) |
| Brave Search (optional) | dritter Suchindex | 5 US-$ Guthaben | **ja → nur mit Ihrer Zustimmung** |

Schritt-für-Schritt-Anleitung: `DEPLOYMENT.md`.

---

## 8. Wartungsaufwand

- **Normalbetrieb: keiner.** Die App prüft täglich selbstständig, holt ausgefallene Läufe nach und zeigt Probleme im Systemstatus an.
- **Gelegentlich (monatlich, 2 Minuten):** Systemstatus und API-Verbrauch in den Einstellungen ansehen; JSON-Sicherung herunterladen.
- **Bei Problemen:** `WARTUNG.md` beschreibt typische Fehler (z. B. abgelaufenes GitHub-Token, Händler blockiert, API-Kontingent erschöpft).
- **Updates:** Abhängigkeiten werden nicht automatisch aktualisiert (Stabilität vor Aktualität). Sicherheitsupdates können per Knopfdruck neu deployt werden.

---

## 9. Ausfall eines Dienstes – Alternativen

| Ausfall | Auswirkung | Ausweichlösung |
|---|---|---|
| Tavily oder Exa | weniger neue Händler; bekannte Händler werden weiter geprüft | anderen Suchadapter aktivieren (Brave, Firecrawl, SearXNG-Instanz) – Adapterarchitektur in `src/engine/search/` |
| GitHub Actions | keine Recherche | Engine läuft unverändert auf jedem Rechner mit Node.js (`npm run engine`) oder mit Workers Paid direkt bei Cloudflare |
| Cloudflare | App nicht erreichbar | JSON-Sicherung enthält alle Daten; Import in neue Installation (anderes Konto oder anderer Anbieter mit SQLite) |
| Einzelner Händler blockiert | dessen Angebote fehlen | wird transparent angezeigt; Händler kann pausiert werden |

---

## 10. Praxistest (Machbarkeitstest mit echten Produktseiten)

Aus der Entwicklungsumgebung ist der Internetzugang auf Paketquellen beschränkt; ein direkter Abruf von Shops war dort nicht möglich. Der Praxistest mit echten Produktseiten aus Mode, Designer-Accessoires und Elektronik wird deshalb mit dem mitgelieferten Werkzeug `npm run engine -- --probe <URL>` **auf den GitHub-Servern** durchgeführt – also genau dort, wo später auch die tägliche Prüfung läuft. Das ist aussagekräftiger als ein Test vom eigenen Rechner, weil Händler Rechenzentrums-Zugriffe oft anders behandeln. Die Ergebnisse werden in `TESTBERICHT.md` eingetragen, sobald das Repository eingerichtet ist (Workflow „Machbarkeitstest“).

---

## Quellen (abgerufen am 29.11.2026)

- Cloudflare Workers Limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Workers Preise (inkl. D1, Queues): https://developers.cloudflare.com/workers/platform/pricing/
- D1 Durchsetzung der Free-Limits (01.09.2026): https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/
- GitHub Actions Abrechnung: https://docs.github.com/en/billing/concepts/product-billing/github-actions
- GitHub Actions Zeitpläne: https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- Google Custom Search JSON API: https://developers.google.com/custom-search/v1/overview
- Tavily Credits: https://docs.tavily.com/documentation/api-credits
- Übersicht kostenloser Such-APIs (Drittanbieter, Stand 22.11.2026): https://parallel.ai/articles/best-free-web-search-api
- Brave Search API (Drittanbieter-Zusammenfassung): https://websearchapi.space/blog/brave-search-api-pricing
- eBay Buy API Voraussetzungen: https://developer.ebay.com/api-docs/buy/buy-requirements.html
- eBay API-Limits: https://developer.ebay.com/develop/api/buy/api_call_limits
- EU 3-€-Zollgebühr: https://taxation-customs.ec.europa.eu/news/guidance-and-legal-text-temporary-flat-fee-low-value-imports-which-will-apply-until-1-july-2028-2026-06-08_en
- PwC zur Abschaffung der 150-€-Freigrenze: https://blogs.pwc.de/en/german-tax-and-legal-news/article/255464/
- WebKit Web Push iOS: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- WebKit Declarative Web Push: https://webkit.org/blog/16535/meet-declarative-web-push/
