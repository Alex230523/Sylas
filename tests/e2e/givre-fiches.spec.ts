import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createTask } from "../../src/domains/tasks/tasks";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Style Givre, lot 6 : le titre d'une fiche a la même écriture partout, et les trophées du Hall of
 * Fame sont des tuiles arrondies. Données fictives, retirées à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;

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
  await pool?.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-givre-fiches)' AND archived_at IS NULL`);
  await pool?.end();
  await page?.context().close();
});

test("Fiche d'une tâche : le titre a l'écriture d'un titre de page, un cran plus petit, sans déborder", async () => {
  const title = "Préparer le dossier de subsides de la saison prochaine avec tous les justificatifs (e2e-givre-fiches)";
  const task = await createTask(pool, { title }, "owner");
  await page.goto(`/taches/${task.id}`);
  const heading = page.getByRole("heading", { level: 1, name: title });
  await expect(heading).toBeVisible();
  const style = await heading.evaluate((el) => {
    const s = getComputedStyle(el);
    return { size: parseFloat(s.fontSize), weight: s.fontWeight };
  });
  expect(style.size).toBe(30);
  expect(style.weight).toBe("700");
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/taches/${task.id}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("Hall of Fame : accessible, et un trophée est une tuile arrondie", async () => {
  await page.goto("/hall-of-fame");
  await expect(page.getByRole("heading", { level: 1, name: "Hall of Fame" })).toBeVisible();
  const trophy = page.locator(".trophies li").first();
  if ((await trophy.count()) > 0)
    expect(await trophy.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThanOrEqual(16);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-hall-1440.png`, fullPage: true });
});
