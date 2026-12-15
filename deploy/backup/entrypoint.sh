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

# Lot 14 : dépôt restic chez Google Drive (ou tout service de rclone).
# rclone réécrit sa configuration quand il renouvelle le jeton d'accès : il
# travaille sur une copie dans /backups/rclone, créée depuis le secret au
# premier démarrage (le secret, lui, est en lecture seule).
if [[ "${RESTIC_REPOSITORY:-}" == rclone:* ]]; then
  if [ ! -s /run/secrets/rclone_config ]; then
    echo "RESTIC_REPOSITORY vise rclone, mais deploy/secrets/rclone_config est vide (docs/runbooks/sauvegarde-google-drive.md)" >&2
    exit 1
  fi
  install -d -m 700 /backups/rclone
  if [ ! -s /backups/rclone/rclone.conf ]; then
    install -m 600 /run/secrets/rclone_config /backups/rclone/rclone.conf
  fi
  export RCLONE_CONFIG=/backups/rclone/rclone.conf
fi

# cron ne transmet pas l'environnement du conteneur aux tâches : on l'écrit
# dans un fichier lu par lib.sh (droits 600, il ne contient que des chemins
# de secrets, jamais les secrets eux-mêmes).
install -m 600 /dev/null /etc/sylas-backup.env
export -p | grep -E '^declare -x (PG[A-Z_]*|RESTIC_[A-Z_]*|RCLONE_[A-Z_]*|STORAGEBOX_[A-Z_]*|BACKUP_[A-Z_]*|TZ)=' > /etc/sylas-backup.env || true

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
