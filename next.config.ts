import type { NextConfig } from "next";

/**
 * Configuration Next.js de SYLAS.
 *
 * - `output: "standalone"` produit un serveur Node autonome (.next/standalone)
 *   que le Dockerfile copie dans l'image `web` du NAS, sans node_modules complet.
 * - Les en-têtes de sécurité s'appliquent à toutes les réponses. La politique de
 *   contenu (CSP), elle, est posée par src/proxy.ts car elle change à chaque
 *   requête (nonce). HSTS est posé par Caddy, seul point d'entrée HTTPS.
 */
const config: NextConfig = {
  output: "standalone",
  // API d'Actual Budget (lot 4) : moteur SQLite natif, réservé au worker ; jamais empaquetée pour le web.
  serverExternalPackages: ["@actual-app/api"],
  // L'extension Claude Desktop (lot 17) est servie à partir du dossier mcp/ : à embarquer dans le serveur autonome.
  // Réglages › Système (plan unique 05) compare les migrations du code servi à celles de la base : les noms suffisent,
  // mais le dossier doit voyager avec le serveur autonome.
  outputFileTracingIncludes: {
    "/api/agents/extension": ["./mcp/manifest.json", "./mcp/server/index.js"],
    "/reglages/systeme": ["./db/migrations/*.sql"],
  },
  // Revenir sur une page vue il y a moins de trente secondes ne redemande rien au serveur. Une écriture
  // (router.refresh) vide ce cache : voir tests/e2e/retour-rapide.spec.ts.
  experimental: { staleTimes: { dynamic: 30 } },
  poweredByHeader: false,
  reactStrictMode: true,
  distDir: process.env.SYLAS_BUILD_DIR ?? ".next",
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          {
            key: "Permissions-Policy",
            // Micro : SYLAS seulement (dictée à l'assistant, lot 2) ; caméra : SYLAS seulement (scan des
            // codes-barres des livres, lot 8, image lue dans le navigateur et jamais envoyée) ; rien pour un contenu intégré.
            value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()",
          },
        ],
      },
      {
        // Corps HTML d'un mail : affiché dans une iframe de SYLAS (sandbox, sans script).
        // Cette règle, placée après, remplace le DENY ci-dessus pour cette route seulement.
        source: "/api/mails/:id/html",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
      {
        // Le service worker doit toujours être relu : une ancienne version en cache
        // garderait d'anciennes règles de notifications.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
        ],
      },
    ];
  },
};

export default config;
