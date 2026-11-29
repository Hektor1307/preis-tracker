# Wartung und Fehlerbehebung

## Was regelmäßig zu tun ist

| Wann | Was | Dauer |
|---|---|---|
| monatlich | Einstellungen → System & Protokoll ansehen (Läufe grün? Suchkontingent?) | 2 Min. |
| monatlich | Einstellungen → Export → **Datensicherung (JSON)** herunterladen | 1 Min. |
| jährlich | **GitHub-Token erneuern** (läuft nach max. 1 Jahr ab), siehe unten | 5 Min. |

## Typische Meldungen

**„Die automatische Prüfung ist noch nicht vollständig eingerichtet (GitHub-Zugang fehlt)“**
`DISPATCH_TOKEN` fehlt oder die Einrichtung wurde danach nicht erneut ausgeführt. Secret prüfen und „Einrichtung und Deployment“ erneut starten.

**Prüfung bleibt auf „angefordert“ und wird nach 40 Minuten abgebrochen**
Der GitHub-Token ist abgelaufen oder hat nicht die Berechtigung „Actions: Read and write“. Token erneuern (unten).

**„An X Tag(en) gab es keine erfolgreiche automatische Prüfung“**
Für vergangene Tage können keine Preise nachträglich ermittelt werden – das ist Absicht, damit keine Werte erfunden werden. Ursache im Protokoll ansehen (meist Token oder Ausfall bei GitHub).

**„Suche unvollständig“ bei einem Produkt**
Ein Suchdienst war nicht erreichbar oder das Monatskontingent ist erreicht. Bekannte Händler wurden trotzdem geprüft. Am Monatsanfang löst sich das von selbst.

**„Händler blockiert automatische Abrufe“**
Der Shop verwendet einen Bot-Schutz oder verbietet das Abrufen in seiner robots.txt. Die App umgeht so etwas grundsätzlich nicht. Mögliche Abhilfe: einen anderen Händler als zusätzlichen Link beim Produkt eintragen.

**„Keine maschinenlesbaren Produktdaten“**
Die Seite enthält keine strukturierten Produktdaten. Den Preis kann die App dort nicht zuverlässig ablesen und speichert daher keinen.

**Keine Push-Mitteilungen**
Einstellungen → Mitteilungen: Ist das Gerät registriert? Testbenachrichtigung senden. Auf iPhone/iPad nur in der Home-Bildschirm-App. Mitteilungen in den Systemeinstellungen für „Preis-Tracker“ erlaubt? Fokus-Modus aktiv? Unter „Benachrichtigungen“ in der App steht bei jeder Mitteilung, an wie viele Geräte sie zugestellt wurde.

## GitHub-Token erneuern

1. GitHub → Settings → Developer settings → Fine-grained tokens → `preis-tracker` → **Regenerate token** (gleiche Rechte: nur dieses Repository, Actions: Read and write).
2. Repository → Settings → Secrets → `DISPATCH_TOKEN` → **Update** → neuen Token einfügen.
3. Actions → „Einrichtung und Deployment“ → **Run workflow**.

## Passwort ändern

Secret `APP_PASSWORD` aktualisieren und „Einrichtung und Deployment“ erneut ausführen. Dabei werden **alle Geräte abgemeldet**; melden Sie sich überall mit dem neuen Passwort an. Registrierte Push-Geräte bleiben erhalten. Ohne Passwortänderung bleibt eine Anmeldung 90 Tage gültig.

## Datensicherung einspielen

Einstellungen → Export → „Sicherung einspielen …“. **Achtung:** ersetzt alle vorhandenen Produkte und Preise. Registrierte Geräte bleiben erhalten.

## Wo finde ich Protokolle?

- In der App: Einstellungen → System & Protokoll (Ereignisprotokoll, letzte Läufe mit Link zum GitHub-Protokoll).
- GitHub: Reiter **Actions** → „Preisrecherche“.
- Cloudflare: Workers & Pages → preis-tracker → Logs.

## Für Entwickler

```bash
npm ci
npm test                 # Unit-Tests (Preislogik, Abgleich, Heatmap, Push-Verschlüsselung, Export)
npm run test:integration # startet den Worker lokal mit Testdatenbank + Browser-Oberflächentest
npm run engine -- --probe https://shop.example/produkt   # Seite testweise auslesen
```
Neue Suchquellen: Adapter in `src/engine/search/` nach dem Muster von `tavily.ts` anlegen und in `src/engine/main.ts` registrieren.
