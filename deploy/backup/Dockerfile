# ──────────────────────────────────────────────────────────────────────────
# Image du service « backup » : sauvegardes de SYLAS et tests de restauration.
#
# Basée sur la MÊME image que la base (PostgreSQL 18 + pgvector) : pg_dump et
# pg_restore ont la bonne version, et le test de restauration dispose des
# mêmes extensions que la production.
#
# Ajouts : restic (sauvegarde chiffrée, dédupliquée), client SSH (Storage Box
# en SFTP sur le port 23), rclone (lot 14 : Google Drive, que restic atteint
# par son dépôt « rclone: » ; restic chiffre AVANT l'envoi, Google ne voit que
# des blocs chiffrés), jq (lecture des sorties JSON de restic), cron
# (planification, voir crontab).
# ──────────────────────────────────────────────────────────────────────────
FROM pgvector/pgvector:1.0.0-pg18-trixie

RUN apt-get update \
 && apt-get install -y --no-install-recommends restic rclone openssh-client jq cron ca-certificates sqlite3 \
 && rm -rf /var/lib/apt/lists/*

COPY lib.sh entrypoint.sh backup.sh restore-test.sh restore.sh restore-paperless.sh restore-actual.sh restore-immich.sh restore-homeassistant.sh /usr/local/bin/
COPY crontab /etc/cron.d/sylas-backup
RUN chmod 0755 /usr/local/bin/*.sh && chmod 0644 /etc/cron.d/sylas-backup

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
# Par défaut : cron au premier plan (PID 1), qui lance les scripts aux heures prévues.
CMD ["cron", "-f"]
