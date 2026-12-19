#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
base="$HOME/Library/Application Support/SYLAS/Relève"
exe="$base/Relève"
label=be.sylas.messages.releve
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
build() {
  local work
  work="$(mktemp -d)"
  trap 'rm -rf "$work"' EXIT
  cp agent.swift "$work/main.swift"
  printf '\nfunc embeddedSource() -> String { "%s" }\n' "$(base64 < releve.py | tr -d '\n')" >> "$work/main.swift"
  swiftc -swift-version 5 -module-cache-path "$work/cache" "$work/main.swift" -o "$work/Relève"
  codesign --force --sign - --identifier "$label" "$work/Relève"
  codesign --verify "$work/Relève"
  "$work/Relève" test
  if [[ "$1" == test ]]; then
    echo "Compilation, signature et lancement de Python vérifiés."
  else
    mkdir -p "$base"
    mv "$work/Relève" "$exe"
  fi
  rm -rf "$work"
  trap - EXIT
}
loaded(){ launchctl print "$domain/$label" >/dev/null 2>&1; }
pause(){ if loaded; then launchctl bootout "$domain/$label"; fi; rm -f "$plist"; }
start(){
  [[ -x "$exe" ]] || { echo "Lance d’abord installer."; exit 1; }
  mkdir -p "$HOME/Library/LaunchAgents"
  /usr/bin/python3 -I - "$plist" "$label" "$exe" <<'PY'
import os, plistlib, sys, tempfile
path, label, exe=sys.argv[1:]
with tempfile.NamedTemporaryFile(dir=os.path.dirname(path), delete=False) as out:
    plistlib.dump(dict(Label=label,ProgramArguments=[exe,"passage"],RunAtLoad=True,StartInterval=120,ProcessType="Background",Umask=63),out)
os.replace(out.name,path)
PY
  plutil -lint "$plist"
  if ! loaded; then launchctl bootstrap "$domain" "$plist"; fi
  echo "Relève programmée toutes les deux minutes après ouverture de session. Garde Beeper ouvert."
}
case "${1:-etat}" in
  installer|reprendre)
    if launchctl print "$domain/local.sylas.releve" >/dev/null 2>&1; then
      echo "Agent Python déjà actif. Aucun second service démarré."
      exit 1
    fi ;;
esac
case "${1:-etat}" in
  test) build test ;;
  installer)
    host="$(sed -n 's/^SYLAS_DOMAIN=\([a-zA-Z0-9.-]*\)$/\1/p' ../../deploy/.env)"
    [[ "$host" =~ ^[a-zA-Z0-9.-]+$ ]] || { echo "Domaine SYLAS absent."; exit 1; }
    if [[ ! -x "$exe" ]]; then build installer; fi
    "$exe" configurer "$host"
    pause
    rm -f "$base/etat.json"
    start ;;
  pause) pause; echo "Relève suspendue." ;;
  reprendre) start ;;
  retirer)
    pause
    if [[ -x "$exe" ]]; then "$exe" effacer; fi
    rm -f "$base/etat.json" "$exe"
    echo "Service retiré et jetons locaux effacés." ;;
  etat)
    if loaded; then echo "Service chargé"; else echo "Service non chargé"; fi
    if [[ -f "$base/etat.json" ]]; then
      /usr/bin/python3 -I - "$base/etat.json" <<'PY'
import datetime, json, sys
with open(sys.argv[1]) as f: state=json.load(f)
def local(v):
    return datetime.datetime.fromisoformat(v.replace("Z","+00:00")).astimezone().strftime("%d/%m %H:%M")
if "checked" in state: print(local(state["checked"]),state.get("service",""))
for r in state["accounts"].values():
    print(local(r["checked"]),r["name"],r["status"],"· ajouts",r["added"])
PY
    else echo "Aucun bilan reçu. Vérifie Beeper et le déverrouillage du trousseau."; fi ;;
  *) echo "Commande attendue : installer, etat, pause, reprendre, retirer ou test."; exit 1 ;;
esac
