import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Tests unitaires : rapides, sans base de données ni réseau. */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Permet d'importer src/server/http.ts hors de Next.js (voir tests/support/server-only.ts).
      "server-only": fileURLToPath(new URL("./tests/support/server-only.ts", import.meta.url)),
    },
  },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
