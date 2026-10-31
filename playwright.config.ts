import { defineConfig, devices } from "@playwright/test";
import { E2E_BASE_URL, E2E_PORT, E2E_SETUP_TOKEN } from "./tests/support/e2e-settings";

/**
 * Tests de bout en bout (Playwright), lancés par `npm run test:e2e`.
 *
 * Ce script (tests/support/e2e-run.ts) crée une base PostgreSQL jetable, la
 * passe dans SYLAS_E2E_DATABASE_URL, puis lance Playwright. Playwright
 * construit SYLAS dans .next-e2e et démarre son serveur autonome (le même que
 * sur le NAS) sur http://localhost:3100 avec des secrets de test (jamais ceux
 * de .env.local).
 *
 * « localhost » et non 127.0.0.1 : les passkeys exigent un nom de domaine, et
 * http://localhost est considéré comme sûr par les navigateurs.
 *
 * Chrome : Playwright utilise le Chromium qu'il a installé
 * (`npx playwright install chromium`). Sans téléchargement possible, indiquer
 * un Chrome existant : SYLAS_E2E_CHROME=/usr/bin/google-chrome.
 */
const PORT = E2E_PORT;
const BASE_URL = E2E_BASE_URL;

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  // Sur GitHub Actions, les échecs apparaissent aussi en annotations de la pull request.
  reporter: process.env.GITHUB_ACTIONS ? [["github"], ["list"]] : "list",
  use: {
    baseURL: BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    trace: "retain-on-failure",
    launchOptions: process.env.SYLAS_E2E_CHROME ? { executablePath: process.env.SYLAS_E2E_CHROME } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    // Même serveur autonome que l'image Docker (scripts/serve-standalone.mjs).
    // SYLAS_E2E_SKIP_BUILD=1 réutilise la dernière construction (relances rapides en local).
    command: process.env.SYLAS_E2E_SKIP_BUILD ? "npm start" : "npm run build && npm start",
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      PORT: String(PORT),
      HOSTNAME: "localhost",
      SYLAS_BUILD_DIR: ".next-e2e",
      SYLAS_URL: BASE_URL,
      DATABASE_URL: process.env.SYLAS_E2E_DATABASE_URL ?? "postgresql://sylas@127.0.0.1:1/base-e2e-absente",
      BETTER_AUTH_SECRET: "secret-e2e-uniquement-0123456789abcdefghij",
      SYLAS_ENCRYPTION_KEYS: "e2e:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=",
      SYLAS_SETUP_TOKEN: E2E_SETUP_TOKEN,
      // Pas de notifications push pendant les tests (variables vides = désactivées).
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
      VAPID_SUBJECT: "",
      LOG_LEVEL: "warn",
    },
  },
});
