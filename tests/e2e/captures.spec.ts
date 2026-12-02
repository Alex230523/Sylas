import { execFileSync } from "node:child_process";
import { test } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Captures d'écran pour la recette et la documentation, sur les données de
 * démonstration (scripts/demo-seed.ts) : seulement avec
 * SYLAS_E2E_CAPTURES=<dossier>, après les parcours (projet dépendant).
 *
 *   SYLAS_E2E_CAPTURES=/tmp/captures npm run test:e2e
 */
const folder = process.env.SYLAS_E2E_CAPTURES;

test("captures d'écran des lots 1 et 2 (données de démonstration)", async ({ browser }) => {
  test.skip(!folder, "SYLAS_E2E_CAPTURES non défini");
  test.setTimeout(180_000);
  execFileSync(process.execPath, ["--import", "tsx", "scripts/demo-seed.ts"], {
    env: { ...process.env, DATABASE_URL: process.env.SYLAS_E2E_DATABASE_URL! },
    stdio: "ignore",
  });
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  const page = await context.newPage();
  const desktop = [
    ["01-cockpit", "/"],
    ["02-taches", "/taches"],
    ["03-taches-contextes", "/taches?vue=contextes"],
    ["04-agenda", "/agenda"],
    ["05-projets", "/taches/projets"],
    ["06-reglages-agenda", "/reglages/agenda"],
    ["07-reglages-taches", "/reglages/taches"],
    ["08-raccourcis", "/reglages/raccourcis"],
    ["20-mails", "/mails"],
    ["21-mails-commandes", "/mails?vue=commandes"],
    ["22-assistant", "/assistant"],
    ["23-textes", "/assistant/textes"],
    ["24-automatisations", "/automatisations"],
    ["25-hub", "/hub"],
    ["26-reglages-ia", "/reglages/ia"],
    ["27-reglages-mails", "/reglages/mails"],
    ["28-reglages-hub", "/reglages/hub"],
  ] as const;
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [name, path] of desktop) {
    await page.goto(path);
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [name, path] of [
    ["10-iphone-cockpit", "/"],
    ["11-iphone-agenda", "/agenda"],
    ["12-iphone-taches", "/taches"],
    ["30-iphone-mails", "/mails"],
    ["31-iphone-assistant", "/assistant"],
    ["32-iphone-hub", "/hub"],
  ] as const) {
    await page.goto(path);
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  }
  await context.close();
});
