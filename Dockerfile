# syntax=docker/dockerfile:1
# ──────────────────────────────────────────────────────────────────────────
# Images Docker de SYLAS (construites sur le NAS par deploy/compose.yaml).
#
#   web    : l'application Next.js (serveur autonome, `output: "standalone"`)
#   worker : tâches de fond, migrations et scripts d'exploitation (TypeScript
#            exécuté par tsx, sans étape de compilation)
#
#   docker build --target web    -t sylas-web .
#   docker build --target worker -t sylas-worker .
#
# Les deux images tournent sous l'utilisateur non privilégié « node » (uid 1000).
# Aucun secret n'entre dans une image : ils arrivent au démarrage, en fichiers
# montés dans /run/secrets (voir deploy/compose.yaml).
# ──────────────────────────────────────────────────────────────────────────
# Version épinglée (mise à jour par Dependabot, voir docs/runbooks/mises-a-jour.md).
ARG NODE_IMAGE=node:22.23.4-bookworm-slim

FROM ${NODE_IMAGE} AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

# Les dépendances s'installent sans leurs scripts (`--ignore-scripts`) :
# better-sqlite3 (bibliothèque d'Actual Budget, lot 4) apporte ses binaires
# précompilés, mais `npm ci` ne lit que le verrou, qui ne dit pas que ce
# paquet n'a rien à compiler, et lancerait node-gyp (pas de Python ici). Le
# seul script utile, celui d'esbuild (tsx), est relancé à part.
# 1. Toutes les dépendances, pour construire.
FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund && npm rebuild esbuild

# 2. Construction de Next.js (.next/standalone + .next/static).
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# 3. Dépendances de production seulement, pour le worker.
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm rebuild esbuild && npm cache clean --force

# ── Image web ─────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS web
ARG SYLAS_VERSION=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    SYLAS_VERSION=${SYLAS_VERSION}
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
# /api/health répond sans authentification et sans donnée (voir src/app/api/health/route.ts).
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]

# ── Image worker (aussi utilisée par le service « migrate ») ──────────────
FROM ${NODE_IMAGE} AS worker
ARG SYLAS_VERSION=dev
ENV NODE_ENV=production \
    SYLAS_VERSION=${SYLAS_VERSION}
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json package-lock.json tsconfig.json ./
COPY --chown=node:node db ./db
COPY --chown=node:node scripts ./scripts
# Le worker n'exécute que le cœur sans Next.js (src/lib, src/connectors… ADR 0002) ;
# src est copié en entier pour ne pas oublier un dossier ajouté par un lot futur.
COPY --chown=node:node src ./src
# Contrat SYLAS du méga hub (lot 2), importé par le cœur (tests/unit/deploy-images.test.ts le vérifie).
COPY --chown=node:node packages ./packages
USER node
CMD ["node", "--import", "tsx", "scripts/worker.ts"]
