# Datenquellen

Die App ermittelt Preise **ausschließlich von den Händlerseiten selbst**. Suchmaschinen dienen nur dazu, Händler zu *finden*; ein Preis aus einem Suchergebnis-Ausschnitt wird **nie** als Preis übernommen.

## 1. Offizielle Produktseite (immer)

Die von Ihnen hinterlegte URL wird täglich abgerufen. Ausgewertet werden, in dieser Reihenfolge:
1. **JSON-LD** (`schema.org/Product`, `ProductGroup`, `Offer`, Varianten, Versandangaben),
2. **Microdata** (`itemprop`),
3. **OpenGraph-/Produkt-Meta-Angaben** (nur ergänzend).

Erkannt werden Preis, Streichpreis, Währung, Verfügbarkeit (auch je Größe/Farbe), Zustand (Neu, B-Ware, Outlet …), GTIN/EAN, Herstellernummer, Versandkosten nach DE – soweit der Shop sie maschinenlesbar angibt. Mitglieds- und personalisierte Preise werden erkannt und **ausgeschlossen**.

## 2. Bekannte Händlerseiten (täglich erneut)

- Von Ihnen eingetragene zusätzliche Links (gelten als von Ihnen bestätigt).
- Früher gefundene passende Angebote. Seiten, die mehrfach nicht erreichbar sind oder nicht mehr passen, werden automatisch deaktiviert; Sie können sie auf der Produktseite wieder aktivieren.

## 3. Neue Händler (Suche)

| Quelle | Status | Hinweise |
|---|---|---|
| **Tavily Search API** | Standard (kostenlos, ohne Kreditkarte) | 1.000 Suchen/Monat |
| **Exa Search API** | optional | ergänzender Suchindex |
| **Brave Search API** | vorbereitet, **aus** | erfordert Kreditkarte → nur nach Ihrer Zustimmung |
| **eBay Browse API** | vorbereitet, **aus** | nur gewerbliche Verkäufer, Neuware; erfordert eBay-Freischaltung |

Die Suchanfragen werden aus Marke, Modell, GTIN/Herstellernummer und alternativen Namen gebildet und täglich rotiert, damit über die Zeit unterschiedliche Händler weltweit gefunden werden. Ausgeschlossen werden Kleinanzeigen-, Gebraucht- und Preisvergleichsportale. Je Produkt und Tag werden höchstens 6 neue Kandidaten tatsächlich besucht (einstellbar).

Welche Quellen bei einer Prüfung durchsucht wurden und mit welchem Ergebnis, sehen Sie auf der Produktseite unter „Durchsuchte Quellen“ und unter Einstellungen → System.

## 4. Hilfsdaten

| Quelle | Zweck |
|---|---|
| **EZB-Referenzkurse** (ecb.europa.eu) | Umrechnung von Fremdwährungen; Kurs, Datum und Quelle werden je Preis gespeichert |
| **RDAP** (rdap.org) | Alter einer Händler-Domain (ein Merkmal der Händlerbewertung) |
| Impressum, Kontakt-, Versand-, Rückgabeseiten des Händlers | Händlerbewertung, Sitzland, Lieferung nach DE |

## Regeln beim Abruf

- **robots.txt wird beachtet.** Verbietet ein Shop automatische Abrufe, wird die Seite nicht geladen (Status „durch robots.txt ausgeschlossen“).
- **Kein Umgehen von Schutzmaßnahmen:** Bei CAPTCHA, Bot-Schutz oder Anmeldepflicht wird abgebrochen (Status „blockiert“). Es werden keine Proxys, gefälschten Browser oder Anmeldedaten verwendet.
- Die App gibt sich offen als `PreisTrackerBot` zu erkennen, ruft je Händler höchstens etwa eine Seite pro Sekunde ab und insgesamt höchstens 4 gleichzeitig.
- Nur öffentliche Internetadressen (Schutz vor Zugriffen auf interne Netze), maximal 3 MB je Seite.
- Inhalte fremder Seiten werden ausschließlich als Daten ausgewertet. Texte auf Webseiten können die Regeln der App nicht verändern.

## Abgleich: Ist es wirklich dasselbe Produkt?

Jedes Angebot erhält eine Übereinstimmungsbewertung (0–100) mit nachvollziehbaren Gründen. „Sicher“ (≥ 70 Punkte) erfordert eine starke Kennung (GTIN/EAN, Herstellernummer oder Ihre Bestätigung) **und** die bestätigte Variante. Sofort ausgeschlossen werden abweichende Marke, GTIN, Herstellernummer, Farbe, Größe, Material, Passform, Modellgeneration oder Edition (Pro/Max/Mini …) sowie Begriffe wie Replica, Zubehör, kompatibel, gebraucht. Unsichere Treffer erscheinen als „unbestätigte Treffer“ und können von Ihnen mit „Ist exakt mein Produkt“ bestätigt werden.

## Gesamtpreis nach Deutschland

Gesamtpreis = Artikelpreis + Versand nach DE + nicht enthaltene Steuern + Einfuhrumsatzsteuer + Zoll + Pflichtgebühren. Für Händler außerhalb der EU gilt ein Angebot nur als vollständig, wenn der Händler verzollte Lieferung (DDP) zusagt; sonst „Einfuhrkosten unbekannt“ und **kein** Preisvergleich. Unbekannte Versandkosten → „unvollständig“, außer Sie hinterlegen beim Händler eine Versandregel.

## Händlerbewertung

Vier Stufen: vertrauenswürdig, wahrscheinlich vertrauenswürdig, nicht ausreichend prüfbar, verdächtig – jeweils mit schriftlichen Gründen (Impressum, Firmenangaben, Adresse, Kontakt, Versand- und Rückgabeseite, Domainalter, Zahlungsarten, auffällig niedriger Preis, Drittanbieter auf Marktplätzen, Fälschungshinweise). In Preisvergleich und Mitteilungen gehen nur die ersten beiden Stufen ein. Die Bewertung ist eine **Einschätzung anhand öffentlich prüfbarer Merkmale und keine Garantie**. Sie können jede Bewertung manuell überschreiben oder Händler erlauben/sperren.
