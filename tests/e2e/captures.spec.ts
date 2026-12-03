import { execFileSync } from "node:child_process";
import { test } from "@playwright/test";
import { createPool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Captures d'écran pour la recette et la documentation, sur les données de
 * démonstration (scripts/demo-seed.ts) : seulement avec
 * SYLAS_E2E_CAPTURES=<dossier>, après les parcours (projet dépendant).
 *
 *   SYLAS_E2E_CAPTURES=/tmp/captures npm run test:e2e
 */
const folder = process.env.SYLAS_E2E_CAPTURES;

test("captures d'écran des lots 1 à 5 (données de démonstration)", async ({ browser }) => {
  test.skip(!folder, "SYLAS_E2E_CAPTURES non défini");
  test.setTimeout(240_000);
  // La clé du serveur de test : la santé et le coffre de démonstration se lisent à l'écran.
  execFileSync(process.execPath, ["--import", "tsx", "scripts/demo-seed.ts"], {
    env: { ...process.env, DATABASE_URL: process.env.SYLAS_E2E_DATABASE_URL!, SYLAS_ENCRYPTION_KEYS: E2E_ENCRYPTION_KEYS },
    stdio: "ignore",
  });
  // Zones protégées (santé, coffre) : connexion « récente », comme après Face ID.
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await pool.end();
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
    ["40-contacts", "/contacts"],
    ["41-contacts-anniversaires", "/contacts?vue=anniversaires"],
    ["42-organisations", "/contacts/organisations"],
    ["43-sante", "/sante"],
    ["44-sante-prises", "/sante/prises"],
    ["45-courses", "/courses"],
    ["46-documents", "/documents"],
    ["47-reglages-contacts", "/reglages/contacts"],
    ["48-reglages-documents", "/reglages/documents"],
    ["60-finances", "/finances"],
    ["61-finances-transactions", "/finances/transactions"],
    ["62-finances-revue", "/finances/revue"],
    ["63-reglages-finances", "/reglages/finances"],
    ["80-sport", "/sport"],
    ["81-sport-seances", "/sport/seances"],
    ["82-sport-plan", "/sport/plan"],
    ["83-sport-progres", "/sport/progres"],
    ["84-sport-materiel", "/sport/materiel"],
    ["85-reglages-sport", "/reglages/sport"],
    ["86-sante-mesures", "/sante/mesures"],
    ["87-journal", "/journal"],
    ["88-journal-habitudes", "/journal/habitudes"],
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
    ["50-iphone-prises", "/sante/prises"],
    ["51-iphone-courses", "/courses"],
    ["52-iphone-contacts", "/contacts"],
    ["53-iphone-documents", "/documents"],
    ["70-iphone-finances", "/finances"],
    ["71-iphone-transactions", "/finances/transactions?vue=a-classer"],
    ["90-iphone-sport", "/sport"],
    ["91-iphone-journal", "/journal"],
  ] as const) {
    await page.goto(path);
    await page.screenshot({ path: `${folder}/${name}.png`, fullPage: true });
  }
  await context.close();
});
