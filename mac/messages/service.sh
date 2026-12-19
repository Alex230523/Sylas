#!/bin/bash
# Ancienne relève Swift (be.sylas.messages.releve), retirée du dépôt le 19/12/2026 : la relève
# officielle est l'agent Python (automatique/agent.py, service local.sylas.releve). Ce script ne
# sert plus qu'à vérifier qu'aucun service Swift ne tourne, et à le retirer s'il avait été installé.
# Il n'installe et ne démarre plus rien : jamais deux relèves en même temps.
set -euo pipefail
base="$HOME/Library/Application Support/SYLAS/Relève"
exe="$base/Relève"
label=be.sylas.messages.releve
domain="gui/$(id -u)"
plist="$HOME/Library/LaunchAgents/$label.plist"
loaded() { launchctl print "$domain/$label" >/dev/null 2>&1; }
case "${1:-etat}" in
  etat)
    if loaded; then echo "Relève Swift chargée : retire-la avec « bash mac/messages/service.sh retirer »."
    elif [[ -e "$exe" || -e "$plist" ]]; then echo "Relève Swift arrêtée mais encore présente : « retirer » efface ses fichiers et son jeton local."
    else echo "Aucune relève Swift sur ce Mac."; fi ;;
  retirer)
    if loaded; then launchctl bootout "$domain/$label"; fi
    rm -f "$plist"
    # Efface l'entrée du Trousseau propre au service Swift (jamais celle de l'agent Python).
    if [[ -x "$exe" ]]; then "$exe" effacer; fi
    rm -f "$base/etat.json" "$exe"
    echo "Relève Swift retirée. Révoque aussi son jeton Messages dans SYLAS s'il n'est plus utilisé." ;;
  *) echo "Commande attendue : etat ou retirer. La relève s'installe avec automatique/agent.py." >&2; exit 1 ;;
esac
