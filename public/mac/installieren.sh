#!/bin/bash
# Preis-Tracker – Einrichtung der täglichen Prüfung auf dem Mac.
# Aufruf im Terminal:   curl -fsSL https://<Ihre-App>/mac/installieren.sh | bash
# Entfernen:            curl -fsSL https://<Ihre-App>/mac/installieren.sh | bash -s -- --entfernen
#
# Was passiert:
#  1. Die Schlüsseldatei „preis-tracker-mac.json“ aus „Downloads“ wird sicher abgelegt.
#  2. Node.js (offizielle Version von nodejs.org, geprüft per Prüfsumme) wird in einen eigenen Ordner geladen.
#     Am restlichen System wird nichts verändert, kein Administrator-Passwort nötig.
#  3. macOS ruft die Prüfung ab jetzt alle 15 Minuten auf; sie läuft aber höchstens einmal pro Tag
#     und nur, wenn der Mac gerade benutzt wird.
set -euo pipefail
DIR="$HOME/Library/Application Support/PreisTracker"
PLIST="$HOME/Library/LaunchAgents/de.preis-tracker.mac.plist"
LABEL="de.preis-tracker.mac"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31mFehler: %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "Dieses Skript ist nur für macOS gedacht."

if [ "${1:-}" = "--entfernen" ]; then
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
  rm -f "$PLIST"
  rm -rf "$DIR"
  say "Die Prüfung auf dem Mac wurde entfernt."
  exit 0
fi

say "Preis-Tracker: Prüfung auf dem Mac einrichten"
mkdir -p "$DIR"
chmod 700 "$DIR"

# 1. Google Chrome vorhanden?
if [ ! -d "/Applications/Google Chrome.app" ] && [ ! -d "$HOME/Applications/Google Chrome.app" ]; then
  fail "Google Chrome wurde nicht gefunden. Bitte Chrome installieren (google.com/chrome) und dieses Skript erneut starten."
fi

# 2. Schlüsseldatei
KEY=$(ls -t "$HOME/Downloads"/preis-tracker-mac*.json 2>/dev/null | head -n 1 || true)
if [ -n "$KEY" ]; then
  mv -f "$KEY" "$DIR/schluessel.json"
  chmod 600 "$DIR/schluessel.json"
  rm -f "$HOME/Downloads"/preis-tracker-mac*.json 2>/dev/null || true
  echo "Mac-Schlüssel übernommen."
elif [ -f "$DIR/schluessel.json" ]; then
  echo "Vorhandener Mac-Schlüssel wird weiter verwendet."
else
  fail "Keine Schlüsseldatei gefunden. Bitte in der App unter „Einstellungen → Prüfung auf dem Mac“ auf „Mac-Schlüssel herunterladen“ klicken und dieses Skript danach erneut starten."
fi

# 3. Node.js (eigene Kopie, nur für den Preis-Tracker)
case "$(uname -m)" in arm64) ARCH=arm64;; x86_64) ARCH=x64;; *) fail "Unbekannter Prozessor: $(uname -m)";; esac
if ! "$DIR/node/bin/node" -e 'process.exit(+process.versions.node.split(".")[0] >= 22 ? 0 : 1)' 2>/dev/null; then
  echo "Lade Node.js (einmalig, ca. 50 MB) …"
  BASE="https://nodejs.org/dist/latest-v22.x"
  SUMS=$(curl -fsSL "$BASE/SHASUMS256.txt")
  FILE=$(echo "$SUMS" | awk -v a="darwin-$ARCH.tar.gz" '$2 ~ a"$" {print $2; exit}')
  SUM=$(echo "$SUMS" | awk -v f="$FILE" '$2 == f {print $1; exit}')
  [ -n "$FILE" ] && [ -n "$SUM" ] || fail "Node.js-Version konnte nicht ermittelt werden."
  TMP=$(mktemp -d)
  curl -fsSL -o "$TMP/node.tar.gz" "$BASE/$FILE"
  echo "$SUM  $TMP/node.tar.gz" | shasum -a 256 -c - >/dev/null || fail "Prüfsumme von Node.js stimmt nicht – Abbruch."
  rm -rf "$DIR/node"; mkdir -p "$DIR/node"
  tar -xzf "$TMP/node.tar.gz" -C "$DIR/node" --strip-components 1
  rm -rf "$TMP"
  echo "Node.js $("$DIR/node/bin/node" -v) eingerichtet."
fi

APP_URL=$("$DIR/node/bin/node" -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).app_url||""))' "$DIR/schluessel.json")
case "$APP_URL" in https://*) ;; *) fail "Die Schlüsseldatei ist beschädigt. Bitte neu herunterladen.";; esac

# 4. Prüfprogramm laden
curl -fsSL -o "$DIR/start.sh" "$APP_URL/mac/start.sh"
chmod 700 "$DIR/start.sh"
curl -fsSL -o "$DIR/agent.mjs" "$APP_URL/mac/agent.mjs"
head -c 200 "$DIR/agent.mjs" | grep -q 'preis-tracker-mac-agent' || fail "Prüfprogramm konnte nicht geladen werden."

# 5. Bei macOS anmelden: alle 15 Minuten aufrufen (nur solange der Mac wach ist) und direkt nach dem Anmelden
mkdir -p "$HOME/Library/LaunchAgents"
cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$DIR/start.sh</string></array>
  <key>StartInterval</key><integer>900</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$DIR/launchd.txt</string>
  <key>StandardErrorPath</key><string>$DIR/launchd.txt</string>
</dict>
</plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"

say "Fertig! Die Prüfung ist eingerichtet."
echo "• Einmal am Tag, sobald Sie den Mac benutzen, öffnet sich kurz ein minimiertes Chrome-Fenster (eigenes Profil) und lädt die Händlerseiten."
echo "• Wird der Mac an einem Tag nicht benutzt, gibt es an diesem Tag keine Prüfung."
echo "• Protokoll: $DIR/protokoll.txt"
echo "• Entfernen: curl -fsSL $APP_URL/mac/installieren.sh | bash -s -- --entfernen"
