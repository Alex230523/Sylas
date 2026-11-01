#!/usr/bin/env bash
# ──────────────────────────────────────────────────────────────────────────
# Démarrage du conteneur « backup » : prépare l'environnement, puis lance la
# commande (par défaut cron au premier plan, sinon un script à la demande :
#   docker compose run --rm backup backup.sh manual
# ──────────────────────────────────────────────────────────────────────────
set -euo pipefail

# Fuseau horaire de cron (les horaires de la crontab sont en heure de Bruxelles).
if [ -n "${TZ:-}" ] && [ -f "/usr/share/zoneinfo/${TZ}" ]; then
  ln -snf "/usr/share/zoneinfo/${TZ}" /etc/localtime
  echo "${TZ}" > /etc/timezone
fi

# cron ne transmet pas l'environnement du conteneur aux tâches : on l'écrit
# dans un fichier lu par lib.sh (droits 600, il ne contient que des chemins
# de secrets, jamais les secrets eux-mêmes).
install -m 600 /dev/null /etc/sylas-backup.env
export -p | grep -E '^declare -x (PG[A-Z_]*|RESTIC_[A-Z_]*|STORAGEBOX_[A-Z_]*|BACKUP_[A-Z_]*|TZ)=' > /etc/sylas-backup.env || true

# Dépôt restic en SFTP (Hetzner Storage Box, port 23) : configuration SSH.
if [[ "${RESTIC_REPOSITORY:-}" == sftp:* ]]; then
  : "${STORAGEBOX_USER:?STORAGEBOX_USER manque dans deploy/.env}"
  : "${STORAGEBOX_HOST:?STORAGEBOX_HOST manque dans deploy/.env}"
  install -d -m 700 /root/.ssh /backups/ssh
  # Copie de la clé avec des droits stricts (ssh refuse une clé lisible par d'autres).
  install -m 600 /run/secrets/storagebox_ssh_key /root/.ssh/storagebox
  cat > /root/.ssh/config <<EOF
Host storagebox
  HostName ${STORAGEBOX_HOST}
  User ${STORAGEBOX_USER}
  Port 23
  IdentityFile /root/.ssh/storagebox
  IdentitiesOnly yes
  # Empreinte du serveur mémorisée au premier contact, vérifiée ensuite.
  StrictHostKeyChecking accept-new
  UserKnownHostsFile /backups/ssh/known_hosts
  ServerAliveInterval 60
EOF
  chmod 600 /root/.ssh/config
fi

exec "$@"
