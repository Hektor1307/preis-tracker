# Testbericht

Stand: 29.11.2026. Dieser Bericht unterscheidet streng zwischen **echt getestet**, **mit künstlichen Daten simuliert** und **noch nicht getestet**. Nichts hier ist geschönt.

## Zusammenfassung

| Bereich | Ergebnis |
|---|---|
| Unit-Tests (Preislogik, Abgleich, Händlerbewertung, Gesamtpreis, Heatmap, Push-Verschlüsselung, Export) | **65 / 65 bestanden** – künstliche Daten |
| Integrationstest des Servers (lokaler Cloudflare-Worker mit echter D1-Datenbank-Engine) | **42 / 42 bestanden** – künstliche Daten |
| Oberflächentest im echten Browser (Chromium, Desktop und iPhone-Größe) | **28 / 28 bestanden** |
| Auslesen echter Shopseiten aus GitHub Actions | **2 von 9 Produktseiten vollständig lesbar** – siehe unten |
| Betrieb in der echten Cloud (Cloudflare + täglicher Lauf + Push auf Ihrem iPhone) | **noch nicht getestet** – wartet auf Ihre Einrichtung (`DEPLOYMENT.md`) |

Wiederholen: `npm test` und `npm run test:integration`.

## 1. Echt getestet

### Echte Shopseiten (Workflow „Machbarkeitstest Produktseiten“, GitHub-Server, 29.11.2026)

| Seite | Ergebnis |
|---|---|
| IKEA – BILLY Regal | ✅ Name, Preis 49,99 €, Währung aus JSON-LD |
| Sonos – Era 100 | ✅ Name, beide Farbvarianten mit **GTIN** und Preis 229,00 € |
| Apple Store – AirPods Pro 2 | ⚠️ Seite geladen, aber keine maschinenlesbaren Produktdaten → kein Preis |
| Patagonia – Better Sweater | ⚠️ Zwischenseite („Routing to checkout“) statt Produktdaten → kein Preis |
| adidas – Samba OG | ❌ Zugriff verweigert (HTTP 403, Bot-Schutz) |
| MediaMarkt – AirPods Pro 2 | ❌ Zugriff verweigert (HTTP 403) |
| Amazon.de | ❌ HTTP 503 (Bot-Abwehr) |
| Uniqlo, Galaxus | ❌ keine Antwort innerhalb von 20 Sekunden |
| Zalando (Levi's 501) | ❌ 404 – die Test-URL war veraltet, kein Aussagewert |
| Mytheresa, Otto (Übersichtsseiten) | erwartungsgemäß keine Produktdaten (keine Produktseiten) |

**Bewertung – wichtig:** Viele große Shops sperren automatische Abrufe aus Rechenzentren (GitHub-Server). Die App **umgeht solche Sperren bewusst nicht** (Vorgabe: kein Umgehen von Zugangsbeschränkungen). Für betroffene Produkte bedeutet das:
- Die **offizielle Seite** kann ggf. nicht geprüft werden; die App zeigt dann „blockiert“ statt eines erfundenen Preises.
- Preise kommen dann nur von Händlern, die Abrufe zulassen (viele kleinere und spezialisierte Shops, Markenshops mit Shopify/Shopware/WooCommerce liefern in der Regel saubere Produktdaten).
- Die tatsächliche Abdeckung hängt stark von Ihren konkreten Produkten ab. Empfehlung: nach dem Hinzufügen der ersten Produkte prüfen, welche Quellen funktionieren, und bei Bedarf zusätzliche Händlerlinks eintragen.

### Sicherheit (im Integrationstest gegen den echten Worker-Code)
Zugriff ohne Anmeldung → 401 · falsches Passwort → 401 · Engine mit falschem Schlüssel → 401 · Schreibzugriffe ohne Schutz-Header oder von fremdem Ursprung → 403 · interne Adressen (SSRF) als Produkt-URL → abgelehnt · Sitzungs-Cookie HttpOnly/Secure/SameSite · Passwortänderung meldet alle Sitzungen ab (Code-Prüfung).

## 2. Mit künstlichen Daten simuliert (Abschnitt 23 der Anforderungen)

Alle Testprodukte heißen „TESTMARKE …“ und verwenden `*.example`-Adressen. Kein Testpreis gelangt in Ihre echte Historie.

| Pflichttest | Ergebnis |
|---|---|
| Erster Preis ist nur Ausgangswert, keine Mitteilung | ✅ |
| Günstigerer Händler → neuer Tiefstpreis → genau 1 Mitteilung „Neuer Tiefstpreis: …“ mit Link zur Produktseite | ✅ |
| 1 Cent günstiger → neuer Tiefstpreis | ✅ |
| Gleicher Preis erneut → keine doppelte Mitteilung | ✅ |
| Manuelle Prüfung am selben Tag mit höherem Preis überschreibt niedrigeren Tagespreis nicht | ✅ |
| Verdächtiger Händler, Gebrauchtware, ausverkauft, unsicherer Treffer, Preis 0 → nicht gespeichert, keine Mitteilung | ✅ |
| Tag ohne Ergebnis bleibt Lücke (kein 0-Wert, keine Fortschreibung) | ✅ |
| Mitteilungen pro Produkt abschaltbar | ✅ |
| Archivierte Produkte werden nicht geprüft | ✅ |
| Keine zwei gleichzeitigen Prüfläufe | ✅ |
| Variantenwechsel startet neue Historie | ✅ |
| Datensicherung exportiert alle Tagespreise; CSV/XLSX mit korrekten Farben und Links | ✅ |
| Heatmap-Farbskala je Produkt, Neutralfarbe bei identischen Preisen, Interpolation | ✅ (Unit-Tests) |
| Abgleich: falsche Größe/Farbe/Generation, Zubehör, Replica → ausgeschlossen | ✅ (Unit-Tests mit Testseiten) |
| Fremdwährung mit EZB-Kurs exakt in Cent umgerechnet; Nicht-EU ohne Verzollung → „Einfuhrkosten unbekannt“ | ✅ (Unit-Tests) |
| Push-Verschlüsselung (RFC 8291) und VAPID-Signatur | ✅ gegen unabhängige Referenzbibliothek geprüft |
| Zeitplan-Auslöser, Sommer-/Winterzeit-Berechnung | ✅ (Unit-Tests; Auslöser lokal) |

## Nachtrag 30.11.2026: erster echter Prüflauf

- Der erste echte Prüflauf über die veröffentlichte App lief technisch vollständig durch: Start aus der App, GitHub Actions, Tavily-Suche und Rückmeldung an die App.
- Ergebnis für den YSL-Gürtel: Die offizielle Seite blockiert den Abruf. Es gab 6 Suchtreffer, aber 0 bestätigte Preise. Ein Teil der Treffer waren keine Shops (z. B. tracxn.com, tavily.com).
- Danach geändert: Ein Lauf gilt nur noch als „Abgeschlossen“, wenn mindestens ein Shop mit echtem, bestätigtem Preis gefunden wurde. Sonst zeigt die App „Kein Preis gefunden“, und der Tag zählt nicht als erfolgreich geprüft. Außerdem werden Firmendatenbanken, Suchdienste und ähnliche Nicht-Shops aussortiert.

- Zweiter Nachtrag (30.11.2026, 17:26 Uhr): Bei 12 echten Produkten wurde zunächst kein einziger Preis erkannt. Ursachen und Korrekturen:
  - Shopify-Shops (ICRUSH, New Era) verteilen ein Produkt auf mehrere JSON-LD-Blöcke mit gleicher @id und Verweisen. Diese werden jetzt zusammengeführt, und die verlinkte Variante (?variant=) wird gewählt.
  - Zalando gibt die Farbe nur an der Produktgruppe an. Fehlt sie an der Variante, gilt jetzt die Angabe des Produkts.
  - Fehlen nur die Versandkosten, zählt der Artikelpreis als echter Preis und wird überall mit „zzgl. Versand“ (Heatmap: +V) gekennzeichnet.
  - Ergebnis des nächsten echten Laufs: 3 von 12 Produkten mit echtem Preis (ICRUSH 15,90 €, Samba OG 119,95 €, New-Era-Cap 43,00 €). 2 Produkte sind in der gewählten Größe ausverkauft, eins ist in der Größe nicht erhältlich.
  - Weiterhin ohne Preis: 5 CAINTÈ-Produkte. Der Shop liefert in seinen Produktdaten nur Dollarpreise, auch bei deutscher Shop-Adresse. Der YSL-Gürtel bleibt ebenfalls ohne Preis, weil ysl.com den Abruf blockiert.

## 3. Noch nicht getestet

Diese Punkte können erst nach Ihrer Einrichtung geprüft werden. Ich melde sie erst als erledigt, wenn sie tatsächlich gelaufen sind.

- Veröffentlichung über den Workflow „Einrichtung und Deployment“ bei Ihrem Cloudflare-Konto.
- Tägliche automatische Prüfung um 08:00 Uhr (Start durch Cloudflare, Ausführung bei GitHub) und die Reserve über den GitHub-Zeitplan.
- Echte Push-Zustellung auf Mac, iPhone und iPad (Apple-Push-Dienst).
- Händlersuche mit Tavily (benötigt Ihren Schlüssel).
- „Link analysieren“ beim Hinzufügen läuft bei Cloudflare; bei sehr großen Seiten könnte die CPU-Grenze des kostenlosen Tarifs (10 ms) greifen. Dann zeigt die App einen Fehler, und Sie können die Daten manuell eintragen – die tägliche Prüfung läuft davon unabhängig bei GitHub.
- Installation als App über „Zum Home-Bildschirm“ / „Zum Dock hinzufügen“ auf echten Apple-Geräten.
