import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/**
 * Tests d'intégration : ils s'exécutent contre un vrai PostgreSQL 18
 * (DATABASE_URL, voir tests/README.md). Chaque fichier crée sa propre base
 * jetable, d'où l'exécution en série.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Les cartes projet (src/server/project-cards.ts) se vérifient contre une vraie base (voir tests/support/server-only.ts).
      "server-only": fileURLToPath(new URL("./tests/support/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/integration/**/*.integration.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
