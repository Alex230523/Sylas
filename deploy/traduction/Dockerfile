# ──────────────────────────────────────────────────────────────────────────
# Traducteur local des messages (V7, étape 17D, ADR 0067).
#
# Bergamot, le moteur de traduction de Firefox (Mozilla, licence MPL-2.0),
# compilé en WebAssembly : la même image sert au Mac (arm64) et au NAS
# (x86-64), sans rien compiler. Le paquet vient de npm, empreinte vérifiée par
# package-lock.json ; les modèles se téléchargent à part (telecharger.mjs).
# ──────────────────────────────────────────────────────────────────────────
# Même version que l'image de SYLAS (tests/unit/deploy-images.test.ts le vérifie).
ARG NODE_IMAGE=node:22.23.4-bookworm-slim
FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && npm cache clean --force
COPY modeles.mjs telecharger.mjs moteur.mjs serveur.mjs ./
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/sante').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "serveur.mjs"]
