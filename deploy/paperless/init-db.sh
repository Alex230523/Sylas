#!/bin/sh
# ──────────────────────────────────────────────────────────────────────────
# Base de Paperless-ngx dans le PostgreSQL de SYLAS (profil « documents »).
# Lancé par le service paperless-db-init avant chaque démarrage de Paperless ;
# sans effet s'il a déjà tourné (rôle et base créés une fois, mot de passe
# remis à celui du secret paperless_db_password).
#
# Le rôle « paperless » ne possède que sa base : il ne peut PAS se connecter à
# celle de SYLAS (droit CONNECT retiré à tout le monde sauf son propriétaire).
# ──────────────────────────────────────────────────────────────────────────
set -eu
PGPASSWORD="$(tr -d '\r\n' < /run/secrets/database_password)"
export PGPASSWORD
paperless_password="$(tr -d '\r\n' < /run/secrets/paperless_db_password)"

psql -X -q -v ON_ERROR_STOP=1 -v pw="$paperless_password" <<'SQL'
SELECT 'CREATE ROLE paperless LOGIN' WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'paperless')\gexec
ALTER ROLE paperless WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD :'pw';
SELECT 'CREATE DATABASE paperless OWNER paperless ENCODING ''UTF8''' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'paperless')\gexec
REVOKE CONNECT ON DATABASE sylas FROM PUBLIC;
REVOKE CONNECT ON DATABASE paperless FROM PUBLIC;
GRANT CONNECT ON DATABASE paperless TO paperless;
SQL
echo "base « paperless » prête"
