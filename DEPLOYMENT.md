# Einrichtung Schritt für Schritt

Diese Anleitung ist für Einsteiger geschrieben. Sie brauchen **keine Programmierkenntnisse** und nichts auf Ihrem Mac zu installieren. Alles geschieht im Browser. Rechnen Sie mit etwa **30–45 Minuten**.

> **Wichtig:** Zugangsdaten (Tokens, Schlüssel, Passwörter) tragen Sie **nur** an den hier beschriebenen Stellen bei Cloudflare bzw. GitHub ein. Schicken Sie sie niemals per Chat oder E-Mail – auch nicht an Claude.

## Überblick

| Schritt | Wo | Ergebnis |
|---|---|---|
| 1 | Cloudflare | kostenloses Konto, Konto-ID, workers.dev-Adresse |
| 2 | Cloudflare | API-Token für das automatische Veröffentlichen |
| 3 | Tavily | kostenloser Suchschlüssel |
| 4 | GitHub | Token, mit dem die App die tägliche Recherche starten darf |
| 5 | GitHub | alle Werte als „Secrets“ hinterlegen |
| 6 | GitHub | Einrichtung starten → App ist online |
| 7 | Mac / iPhone / iPad | App installieren, Mitteilungen aktivieren |

Für keinen dieser Dienste wird eine Kreditkarte benötigt. Hinterlegen Sie auch keine – dann kann auch nichts berechnet werden (siehe `KOSTEN.md`).

---

## Schritt 1: Cloudflare-Konto

1. Öffnen Sie https://dash.cloudflare.com/sign-up und registrieren Sie sich mit E-Mail und Passwort. Bestätigen Sie die E-Mail.
2. Klicken Sie links im Menü auf **„Workers & Pages“** (ggf. unter „Compute“). Beim ersten Öffnen werden Sie gebeten, eine **Subdomain** zu wählen, z. B. `meinname`. Ihre App heißt später `https://preis-tracker.meinname.workers.dev`.
   *Falls kein Dialog erscheint, ist die Subdomain bereits angelegt – sie steht rechts unter „Subdomain“.*
3. **Konto-ID kopieren:** Auf der Startseite des Dashboards (oder in „Workers & Pages“ rechts) steht **„Account ID“** – eine 32-stellige Zeichenfolge. Kopieren Sie sie in eine Notiz; Sie brauchen sie in Schritt 5.

Es muss **kein** kostenpflichtiger Plan gewählt werden. Der „Free“-Plan genügt.

## Schritt 2: Cloudflare-API-Token

1. Rechts oben auf das Personensymbol → **„My Profile“** → **„API Tokens“** → **„Create Token“**.
2. Bei der Vorlage **„Edit Cloudflare Workers“** auf **„Use template“** klicken.
3. Unter **Permissions** auf **„+ Add more“** klicken und hinzufügen: **Account · D1 · Edit**.
4. **Account Resources:** „Include“ → Ihr Konto. **Zone Resources:** „All zones“ (wird nicht genutzt, die Vorlage verlangt es).
5. **„Continue to summary“** → **„Create Token“**. Der Token wird **nur einmal** angezeigt – kopieren Sie ihn in Ihre Notiz.

## Schritt 3: Tavily (Suche nach weiteren Händlern)

1. https://app.tavily.com öffnen, registrieren (E-Mail oder Google-Konto).
2. Im Dashboard steht Ihr **API Key** (beginnt mit `tvly-`). Kopieren.

Der kostenlose Tarif umfasst 1.000 Suchen pro Monat. Die App nutzt höchstens 90 % davon und hört dann für den Monat auf zu suchen (bekannte Händler werden weiter geprüft).

*Optional:* Ein zweiter Suchdienst (Exa, https://exa.ai) erweitert die Händlersuche. Der Schlüssel heißt dann `EXA_API_KEY`. Brave Search verlangt eine Kreditkarte und wird **nicht** ohne Ihre ausdrückliche Zustimmung eingerichtet.

## Schritt 4: GitHub-Token für den Prüfstart

Damit die App (bei Cloudflare) jeden Morgen und bei „Jetzt prüfen“ die Recherche bei GitHub starten kann, braucht sie einen eng begrenzten Zugang.

1. In GitHub rechts oben auf Ihr Bild → **Settings** → ganz unten links **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. **Token name:** `preis-tracker`. **Expiration:** 1 Jahr (Custom → maximal möglich). *Notieren Sie sich das Ablaufdatum – danach muss der Token erneuert werden (siehe `WARTUNG.md`).*
3. **Repository access:** „Only select repositories“ → **preis-tracker**.
4. **Permissions** → **Repository permissions** → **Actions: Read and write**. Sonst nichts.
5. **Generate token** → Token kopieren (beginnt mit `github_pat_`).

## Schritt 5: Secrets in GitHub hinterlegen

Öffnen Sie https://github.com/Hektor1307/preis-tracker/settings/secrets/actions und legen Sie über **„New repository secret“** nacheinander an (Name exakt so schreiben):

| Name | Wert |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Konto-ID aus Schritt 1 |
| `CLOUDFLARE_API_TOKEN` | Token aus Schritt 2 |
| `TAVILY_API_KEY` | Schlüssel aus Schritt 3 |
| `DISPATCH_TOKEN` | GitHub-Token aus Schritt 4 |
| `APP_PASSWORD` | ein **neues** Passwort für die App, mindestens 12 Zeichen (nicht wiederverwenden!) |
| `SERPAPI_API_KEY` | *optional:* Schlüssel von https://serpapi.com (kostenloses Konto, 250 Abfragen/Monat). Damit sucht die App bei Produkten ohne Preis zusätzlich über Google Shopping. |

Secrets sind danach für niemanden mehr lesbar – auch nicht für Sie. Das ist gewollt. Ändern können Sie sie jederzeit über „Update“.

Alle übrigen Geheimnisse (Sitzungsschlüssel, Push-Schlüssel, Engine-Schlüssel) erzeugt die Einrichtung **automatisch**.

## Schritt 6: Einrichtung starten

1. https://github.com/Hektor1307/preis-tracker/actions/workflows/einrichtung.yml öffnen.
2. Rechts **„Run workflow“** → **„Run workflow“**.
3. Nach 2–4 Minuten erscheint ein grüner Haken. In der Zusammenfassung des Laufs steht die **Adresse Ihrer App**.

Was dabei passiert: Tests laufen, die Datenbank wird angelegt, die App veröffentlicht und die Geheimnisse bei Cloudflare hinterlegt. Sie können den Schritt jederzeit wiederholen – Ihre Daten bleiben erhalten. Jede Änderung am Programmcode wird künftig automatisch so veröffentlicht.

**Rotes Kreuz?** Klicken Sie den Lauf an; die Fehlermeldung (auf Deutsch) nennt den fehlenden Schritt. Häufig: Secret falsch benannt, oder workers.dev-Subdomain noch nicht angelegt (Schritt 1.2).

## Schritt 7: App auf Ihren Geräten

**Mac (Safari, macOS 14 oder neuer):** Adresse öffnen → anmelden → Menü **Ablage → Zum Dock hinzufügen**. Die App öffnet sich dann wie ein eigenes Programm.
**Mac (Chrome):** Adresse öffnen → Installationssymbol rechts in der Adressleiste.

**iPhone / iPad (iOS/iPadOS 16.4 oder neuer):** Adresse in **Safari** öffnen → **Teilen**-Symbol → **„Zum Home-Bildschirm“** → App **vom Home-Bildschirm** aus öffnen und anmelden.

**Mitteilungen aktivieren (auf jedem Gerät einzeln):** In der App **Einstellungen → Mitteilungen → „Auf diesem Gerät aktivieren“** antippen und die Systemabfrage erlauben. Danach **„Testbenachrichtigung senden“** – sie sollte innerhalb weniger Sekunden erscheinen. Auf iPhone/iPad funktioniert das nur in der Home-Bildschirm-App, nicht im normalen Safari-Tab.

## Schritt 8: Erstes Produkt

1. **＋ Produkt hinzufügen** → offizielle Produkt-URL einfügen → **Link analysieren**.
2. Erkannte Daten prüfen, Größe/Farbe ergänzen, speichern.
3. Auf der Produktseite **„Jetzt prüfen“**. Nach einigen Minuten erscheinen die ersten Preise.

Ab jetzt prüft die App täglich um 08:00 Uhr deutscher Zeit (einstellbar unter Einstellungen → Allgemein). Ihr Mac muss dafür nicht eingeschaltet sein.

## Hinweis zur Sichtbarkeit des Repositorys

Das GitHub-Repository ist derzeit **öffentlich**: Der Programmcode ist für jeden lesbar. **Ihre Produkte, Preise und Zugangsdaten liegen nicht im Repository**, sondern in Ihrer Cloudflare-Datenbank bzw. in den Secrets. Wenn Sie das Repository lieber privat stellen möchten (Settings → General → Danger Zone → Change visibility), funktioniert alles weiter; GitHub stellt dann monatlich 2.000 kostenlose Minuten bereit, die App braucht davon geschätzt 10–15 % (siehe `KOSTEN.md`).
