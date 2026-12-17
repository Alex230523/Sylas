import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 18 (IA multifournisseur, ADR 0048) dans Réglages › IA :
 * Alex branche Ollama (ici une adresse où rien ne répond : la page s'ouvre
 * quand même, et « Tester Ollama » dit qu'il est injoignable), règle les
 * données qu'il peut recevoir, puis choisit un autre modèle Claude pour un
 * usage et revient au modèle par défaut. Les gestes demandent une connexion
 * récente : le test la « reconfirme » en rajeunissant la session en base.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
});

test.afterAll(async () => {
  // Rien ne doit rester branché pour les parcours suivants.
  await pool?.query(`UPDATE ai_providers SET enabled = false, base_url = NULL WHERE id = 'ollama'`);
  await pool?.query(`DELETE FROM ai_routes`);
  await pool?.end();
  await page?.context().close();
});

async function reconfirm() {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
}

test("Réglages › IA : Ollama branché, données permises, modèle d'un usage", async () => {
  await reconfirm();
  await page.goto("/reglages/ia");
  await expect(page.getByRole("heading", { name: "IA", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  const ollama = page.getByRole("form", { name: "Réglages de Ollama (local)" });
  await ollama.getByRole("checkbox", { name: "Activé" }).check();
  await ollama.getByLabel("Adresse d'Ollama").fill("http://127.0.0.1:9");
  await ollama.getByRole("checkbox", { name: "Finances" }).uncheck();
  await ollama.getByRole("button", { name: "Enregistrer Ollama (local)" }).click();
  await expect(ollama.getByText("Fournisseur enregistré.")).toBeVisible();
  const saved = await pool.query(`SELECT enabled, categories, base_url FROM ai_providers WHERE id = 'ollama'`);
  expect(saved.rows[0]).toEqual({ enabled: true, categories: ["personnelle", "publique", "tiers"], base_url: "http://127.0.0.1:9" });

  // Rien n'écoute à cette adresse : la page s'ouvre quand même, et le test le dit.
  await page.reload();
  await ollama.getByRole("button", { name: "Tester Ollama" }).click();
  await expect(ollama.getByRole("alert")).toContainText("injoignable");

  const model = page.getByRole("combobox", { name: "Modèle pour Genre des livres" });
  await model.selectOption("anthropic:claude-sonnet-5-5");
  await expect(page.getByRole("status").filter({ hasText: "Modèle enregistré." })).toBeVisible();
  await expect
    .poll(async () => (await pool.query(`SELECT provider, model FROM ai_routes WHERE purpose = 'genres'`)).rows[0])
    .toEqual({ provider: "anthropic", model: "claude-sonnet-5-5" });
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Secours pour Genre des livres" })).toBeEnabled();
  await expectNoA11yViolations(page);

  await page.getByRole("combobox", { name: "Modèle pour Genre des livres" }).selectOption("");
  await expect.poll(async () => (await pool.query(`SELECT 1 FROM ai_routes WHERE purpose = 'genres'`)).rowCount).toBe(0);
});
