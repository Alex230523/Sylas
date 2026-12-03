import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

/**
 * Le cœur de SYLAS (socle, modules métier, connecteurs, automatisations, IA,
 * scripts et worker) reste en TypeScript pur, indépendant de Next.js et de
 * React (ADR 0002). Cette règle le rend vérifiable : une importation interdite
 * casse le lint au lieu de passer inaperçue en revue de code.
 */
const frameworkFreeCore = {
  files: [
    "src/lib/**/*.ts",
    "src/domains/**/*.ts",
    "src/connectors/**/*.ts",
    "src/automations/**/*.ts",
    "src/ai/**/*.ts",
    "scripts/**/*.ts",
  ],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        patterns: [
          {
            group: ["next", "next/*", "server-only", "client-only"],
            message: "Le cœur reste indépendant de Next.js (ADR 0002) : la colle Next.js vit dans src/server ou src/app.",
          },
          {
            group: ["react", "react/*", "react-dom", "react-dom/*"],
            message: "Le cœur ne dépend pas de React (ADR 0002).",
          },
          {
            group: ["@/app/*", "@/components/*", "@/server/*"],
            message: "Le cœur ne dépend pas de l'interface ni de la colle Next.js.",
          },
        ],
      },
    ],
  },
};

export default defineConfig([
  ...next,
  ...ts,
  frameworkFreeCore,
  {
    rules: {
      // Les variables préfixées par _ sont volontairement inutilisées.
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  // public/carte : le worker de MapLibre, copié depuis node_modules avant chaque build (scripts/copy-map-worker.mjs).
  globalIgnores([".next*/**", ".local/**", "playwright-report/**", "test-results/**", "next-env.d.ts", "public/sw.js", "public/carte/**"]),
]);
