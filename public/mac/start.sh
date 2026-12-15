#!/bin/bash
# Preis-Tracker – tägliche Prüfung auf dem Mac.
# macOS ruft dieses Skript alle 15 Minuten auf, solange der Mac wach ist.
# Es prüft höchstens einmal am Tag – und nur, wenn der Mac gerade benutzt wird.
# Ob heute schon geprüft wurde, entscheidet die App (so zählt jeder Tag nur einmal, auch nach Neustarts).
set -u
DIR="$HOME/Library/Application Support/PreisTracker"
CFG="$DIR/schluessel.json"
NODE="$DIR/node/bin/node"
AGENT="$DIR/agent.mjs"
LOG="$DIR/protokoll.txt"
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') $*" >> "$LOG"; }

# Protokoll klein halten
if [ -f "$LOG" ] && [ "$(wc -c < "$LOG")" -gt 2000000 ]; then tail -c 500000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"; fi

[ -f "$CFG" ] || { log "Kein Mac-Schlüssel gefunden – bitte die Einrichtung wiederholen."; exit 0; }
[ -x "$NODE" ] || { log "Node.js fehlt – bitte die Einrichtung wiederholen."; exit 0; }

# Nur wenn der Mac gerade benutzt wird: letzte Tastatur-/Maus-/Trackpad-Eingabe vor höchstens 15 Minuten.
idle=$(/usr/sbin/ioreg -c IOHIDSystem | /usr/bin/awk '/HIDIdleTime/ {print int($NF/1000000000); exit}')
if [ -n "$idle" ] && [ "$idle" -gt 900 ]; then exit 0; fi

# Nie zwei Prüfungen gleichzeitig
LOCK="$DIR/laeuft.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then rm -rf "$LOCK"; mkdir "$LOCK" 2>/dev/null || exit 0; else exit 0; fi
fi
trap 'rm -rf "$LOCK"' EXIT

APP_URL=$("$NODE" -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).app_url||""))' "$CFG" 2>/dev/null)
case "$APP_URL" in https://*) ;; *) log "Mac-Schlüssel ist beschädigt – bitte neu herunterladen und die Einrichtung wiederholen."; exit 0;; esac

# Prüfprogramm höchstens einmal am Tag aktualisieren
if [ ! -f "$AGENT" ] || [ -n "$(find "$AGENT" -mmin +1200 2>/dev/null)" ]; then
  if /usr/bin/curl -fsS --max-time 90 -o "$AGENT.neu" "$APP_URL/mac/agent.mjs" 2>>"$LOG" && head -c 200 "$AGENT.neu" | grep -q 'preis-tracker-mac-agent'; then
    mv "$AGENT.neu" "$AGENT"
  else
    # Ohne Netz: alte Version behalten, aber NICHT als aktuell markieren – beim nächsten Aufruf erneut versuchen
    rm -f "$AGENT.neu"
  fi
fi
[ -f "$AGENT" ] || { log "Prüfprogramm konnte nicht geladen werden (keine Internetverbindung?)."; exit 0; }

"$NODE" "$AGENT" --mac "$CFG" >> "$LOG" 2>&1
