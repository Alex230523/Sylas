import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Pages d'erreur (audit du 27/12/2026, B1) : une page qui échoue côté serveur montre l'écran d'erreur de SYLAS,
 * en français, avec le menu, un bouton « Réessayer » et la référence du journal — plus l'écran par défaut de Next.js.
 *
 * La panne est provoquée en renommant, le temps d'un chargement, une table que seule la page Réglages › Mails lit
 * (l'historique des ménages de vieux mails) ; elle est remise dans tous les cas.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const TABLE = "mail_old_cleanups";
const AWAY = "mail_old_cleanups_e2e_panne";

/** Remet la table à sa place, qu'elle ait été renommée ou non. */
async function restore() {
  await pool.query(`ALTER TABLE IF EXISTS ${AWAY} RENAME TO ${TABLE}`);
}

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await restore();
});

test.afterAll(async () => {
  await restore();
  await pool.end();
  await page.context().close();
});

test("une page qui échoue montre l'écran d'erreur de SYLAS, puis repart avec « Réessayer »", async () => {
  await page.goto("/reglages/mails");
  await expect(page.getByRole("heading", { level: 1, name: "Mails" })).toBeVisible();

  try {
    await pool.query(`ALTER TABLE ${TABLE} RENAME TO ${AWAY}`);
    await page.goto("/reglages/mails");

    const screen = page.locator(".error-screen");
    await expect(screen.getByRole("heading", { level: 1, name: "Cette page n'a pas pu s'afficher" })).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);
    // Jamais le détail technique : ni le nom de la table, ni le texte de PostgreSQL.
    await expect(screen).not.toContainText(TABLE);
    await expect(screen).not.toContainText("relation");
    await expect(screen).toContainText("Référence de l'erreur dans le journal du serveur");
    // Le menu reste : on peut aller ailleurs sans recharger.
    await expect(page.getByRole("navigation").first()).toBeVisible();
    await expect(screen.getByRole("link", { name: "Retour à Aujourd'hui" })).toHaveAttribute("href", "/");
    await expectNoA11yViolations(page);
  } finally {
    await restore();
  }

  await page.getByRole("button", { name: "Réessayer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Mails" })).toBeVisible();
  await expect(page.locator(".error-screen")).toHaveCount(0);
});

test("une adresse inconnue reste une page « introuvable », pas une erreur", async () => {
  await page.goto("/cette-page-n-existe-pas");
  await expect(page.getByRole("heading", { level: 1, name: "404" })).toBeVisible();
  await expect(page.locator(".error-screen")).toHaveCount(0);
});
