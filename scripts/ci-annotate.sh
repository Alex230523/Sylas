#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# CI uniquement (repris de Powerchair Manager) : lance une commande et, si
# elle échoue, recopie la fin de sa sortie en annotations de la pull request
# (le journal complet du job n'est pas toujours lisible depuis l'endroit où
# l'on écrit le code).
#   Usage : scripts/ci-annotate.sh "<nom de l'étape>" <commande…>
# ──────────────────────────────────────────────────────────────────────────
set -o pipefail
name="$1"; shift
log="$(mktemp)"
"$@" 2>&1 | tee "$log"
status=${PIPESTATUS[0]}
if [ "$status" -ne 0 ]; then
  # D'abord les lignes qui ressemblent à des erreurs (8 au plus), une annotation
  # chacune, puis la fin de la sortie en une seule annotation.
  grep -nE "error|Error|FAIL|✘|×|failed|Expected|Received|Cannot|Type '" "$log" | grep -v "node_modules/" | head -8 | while IFS= read -r line; do
    printf '::error title=%s::%s\n' "$name" "${line//$'\r'/}"
  done
  tail -n 80 "$log" | tr -d '\r' | sed 's/%/%25/g' | awk 'BEGIN{ORS="%0A"} {print}' | { read -r body; printf '::error title=%s (last lines)::%s\n' "$name" "$body"; }
fi
rm -f "$log"
exit "$status"
