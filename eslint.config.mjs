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
    "src/actions/**/*.ts",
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

/**
 * La couche d'actions est la seule porte vers les données (ADR 0045, lot 15).
 * Pour chaque module passé aux actions, les fonctions qui écrivent ne
 * s'importent plus depuis l'interface ni la colle Next.js : une route appelle
 * `ownerAction` (ou `runAction`), qui valide, autorise et ouvre la
 * transaction. La liste s'allonge à chaque module migré.
 */
const writesGoThroughActions = {
  files: ["src/app/**/*.{ts,tsx}", "src/server/**/*.ts", "src/components/**/*.{ts,tsx}"],
  rules: {
    "no-restricted-imports": [
      "error",
      {
        paths: [
          {
            name: "@/domains/tasks/tasks",
            importNames: ["createTask", "createTaskLinkedTo", "updateTask", "setTaskStatus", "archiveTask"],
            message: "Écriture d'une tâche : passer par une action (ownerAction, ADR 0045).",
          },
          {
            name: "@/domains/tasks/capture",
            importNames: ["captureTask"],
            message: "Capture d'une tâche : action « tasks.capture » (ADR 0045).",
          },
          {
            name: "@/automations/plan-task",
            importNames: ["planTaskInCalendar"],
            message: "Placer une tâche dans l'agenda : action « tasks.plan » (ADR 0045).",
          },
          {
            name: "@/domains/sport/equipment",
            importNames: ["markMaintenanceDone"],
            message: "Entretien fait : action « sport.maintenance_done » (ADR 0045).",
          },
          {
            name: "@/domains/business/business",
            importNames: [
              "saveAllowanceCap",
              "createAllowance",
              "deleteAllowance",
              "createFunding",
              "updateFunding",
              "archiveFunding",
              "createPayout",
              "deletePayout",
            ],
            message: "Écriture d'une fenêtre de projet : passer par une action (ownerAction, ADR 0045).",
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
  writesGoThroughActions,
  {
    rules: {
      // Les variables préfixées par _ sont volontairement inutilisées.
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  // public/carte : le worker de MapLibre, copié depuis node_modules avant chaque build (scripts/copy-map-worker.mjs).
  globalIgnores([".next*/**", ".local/**", "playwright-report/**", "test-results/**", "next-env.d.ts", "public/sw.js", "public/carte/**"]),
]);
