import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createTask } from "../../src/domains/tasks/tasks";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Style Givre, lot 3A : la colonne de droite de la page Tâches (par casquette, en attente de,
 * tâches qui reviennent) et la grille de l'Agenda en carte de verre. Données fictives, retirées à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const today = localDate();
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
  await pool?.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-givre)' AND archived_at IS NULL`);
  await pool?.end();
  await page?.context().close();
});

test("Tâches : la liste à gauche, trois lectures à droite ; une seule colonne sur téléphone", async () => {
  await createTask(pool, { title: "Arroser les semis (e2e-givre)", dueOn: addDays(today, 2), recurrence: "FREQ=WEEKLY" }, "owner");
  await createTask(pool, { title: "Devis de la salle (e2e-givre)", status: "waiting", waitingFor: "Centre sportif (démo)" }, "owner");
  await page.goto("/taches");
  const side = page.getByRole("complementary", { name: "En un coup d'œil" });
  const contexts = side.getByRole("region", { name: "Par casquette" });
  await expect(contexts.getByRole("listitem").first()).toContainText(/\d+ tâches?/);
  const waiting = side.getByRole("region", { name: /^En attente de/ });
  const waitingRow = waiting.getByRole("listitem").filter({ hasText: "Devis de la salle (e2e-givre)" });
  await expect(waitingRow).toContainText("Centre sportif (démo)");
  const recurring = side.getByRole("region", { name: "Revient dans les 7 jours" });
  await expect(recurring.getByRole("listitem").filter({ hasText: "Arroser les semis (e2e-givre)" })).toContainText(/semaine/);
  // À droite de la liste, pas dessous.
  const list = (await page.getByRole("navigation", { name: "Vues des tâches" }).boundingBox())!;
  const sideBox = (await side.boundingBox())!;
  expect(sideBox.x).toBeGreaterThan(list.x + list.width);
  await waitingRow.getByRole("link").click();
  await expect(page).toHaveURL(/\/taches\/[0-9a-f-]{36}$/);
  await page.goto("/taches");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-taches-1440.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/taches");
  const phoneSide = (await side.boundingBox())!;
  const phoneList = (await page.getByRole("navigation", { name: "Vues des tâches" }).boundingBox())!;
  expect(phoneSide.y).toBeGreaterThan(phoneList.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-taches-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("Agenda : la grille est une carte arrondie, aujourd'hui porte son étiquette", async () => {
  await page.goto("/agenda");
  const week = page.locator(".week");
  await expect(week).toBeVisible();
  const style = await week.evaluate((el) => {
    const s = getComputedStyle(el);
    return { radius: parseFloat(s.borderTopLeftRadius), overflow: s.overflow };
  });
  expect(style.radius).toBeGreaterThanOrEqual(20);
  expect(style.overflow).toBe("hidden");
  const label = await page.locator(".week-day-name[data-today]").evaluate((el) => getComputedStyle(el, "::before").content);
  expect(label).toContain("Aujourd'hui");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-agenda-1440.png`, fullPage: true });
});
