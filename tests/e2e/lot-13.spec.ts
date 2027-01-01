import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 13 (budget en euros, ADR 0044) : Réglages › Budget s'ouvre,
 * un coût fixe fictif s'ajoute et réduit ce que l'IA peut dépenser, se
 * suspend puis se supprime ; les plafonds et le prix d'un modèle se
 * modifient. Tout est remis comme avant à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const status = (text: string | RegExp) => page.getByRole("status").filter({ hasText: text });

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
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM budget_fixed_costs WHERE label LIKE '%(e2e)'`);
  await pool?.query(`UPDATE budget_settings SET monthly_cap_eur = 10, ai_cap_eur = 2.5, usd_eur_rate = 1, ai_vat_rate = 0.21`);
  await pool?.end();
  await page?.context().close();
});

test("réglages › budget : un coût fixe réduit la part de l'IA, puis s'en va", async () => {
  await page.goto("/reglages");
  await page.getByRole("link", { name: /^Budget/ }).click();
  await expect(page.getByRole("heading", { name: "Budget", level: 1 })).toBeVisible();
  await expect(page.getByText("Aucun coût fixe")).toBeVisible();

  await page.getByLabel("Nom", { exact: true }).fill("Serveur (e2e)");
  await page.getByLabel("Montant (€ par mois, TTC)").fill("8.75");
  await page.getByRole("button", { name: "Ajouter le coût" }).click();
  await expect(status("Coût ajouté.")).toBeVisible();
  const row = page.getByRole("row", { name: /Serveur \(e2e\)/ });
  await expect(row).toContainText("8,75");
  // 10 € − 8,75 € de coûts fixes : il reste 1,25 € pour l'IA, sous sa part de 2,50 €.
  await expect(page.locator("#mois")).toContainText("sur 1,25");
  await expectNoA11yViolations(page);

  await row.getByRole("button", { name: "Suspendre Serveur (e2e)" }).click();
  await expect(page.getByRole("row", { name: /Serveur \(e2e\) \(suspendu\)/ })).toBeVisible();
  await expect(page.locator("#mois")).toContainText("sur 2,50");

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Supprimer Serveur (e2e)" }).click();
  await expect(page.getByText("Aucun coût fixe")).toBeVisible();
  const left = await pool.query(`SELECT count(*)::int AS n FROM budget_fixed_costs WHERE label = 'Serveur (e2e)'`);
  expect(left.rows[0].n).toBe(0);
});

test("réglages › budget : plafonds et prix d'un modèle", async () => {
  await page.getByLabel("Part de l'IA (€ par mois)").fill("3");
  await page.getByLabel("Euros pour un dollar").fill("0.87");
  await page.getByRole("button", { name: "Enregistrer les plafonds" }).click();
  await expect(status("Plafonds enregistrés.")).toBeVisible();
  const saved = await pool.query(`SELECT ai_cap_eur::float AS cap, usd_eur_rate::float AS rate FROM budget_settings`);
  expect(saved.rows[0]).toEqual({ cap: 3, rate: 0.87 });

  // Les prix des modèles sont dans l'étage « Avancé », replié.
  await page.locator("details.settings-advanced > summary").click();
  await page.getByText("claude-haiku-5-5 ·").click();
  const form = page.getByRole("form", { name: "Prix de claude-haiku-5-5" });
  await form.getByLabel("Entrée ($ / M jetons)").fill("0.12");
  await form.getByRole("button", { name: "Enregistrer les prix de claude-haiku-5-5" }).click();
  await expect(status("Prix enregistrés.")).toBeVisible();
  const price = await pool.query(`SELECT input_usd::float AS input FROM ai_model_prices WHERE model = 'claude-haiku-5-5'`);
  expect(price.rows[0].input).toBe(0.12);
  await pool.query(`UPDATE ai_model_prices SET input_usd = 0.10 WHERE model = 'claude-haiku-5-5'`);
  await expectNoA11yViolations(page);
});
