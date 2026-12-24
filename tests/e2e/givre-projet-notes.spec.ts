import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createNote } from "../../src/domains/notes/notes";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Style Givre, lots 3B et 3C : un projet ouvert en page entière (en-tête à sa couleur, une carte par
 * partie) et la page Notes (classement à droite, cartes en verre). Données fictives, retirées à la fin.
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
  await pool?.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-givre-notes)' AND archived_at IS NULL`);
  await pool?.end();
  await page?.context().close();
});

test("Projet ouvert : plus de grand cadre, l'en-tête et chaque partie sont des cartes", async () => {
  await page.goto("/projets/tigerstorm");
  await expect(page.getByRole("heading", { level: 1, name: "Tigerstorm" })).toBeVisible();
  // Le grand cadre a disparu : la page n'est plus un `.panel`.
  await expect(page.locator(".project-page")).toBeVisible();
  await expect(page.locator(".panel .project-window")).toHaveCount(0);
  const radius = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
  expect(await radius(".project-page .pw-head")).toBeGreaterThanOrEqual(20);
  // Depuis les onglets (24 décembre), chaque partie est dans un `.pw-tab` transparent à la mise en page.
  expect(await radius(".project-page .pw-content > .pw-tab > .pw-section")).toBeGreaterThanOrEqual(20);
  // Le titre a la taille d'un titre de page, comme partout.
  const size = await page.getByRole("heading", { level: 1 }).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(32);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-projet-1440.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/projets/tigerstorm");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-projet-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("Notes : le classement à droite sur ordinateur, au-dessus de la liste sur téléphone", async () => {
  await createNote(pool, { title: "Idées de tournoi (e2e-givre-notes)", category: "Idées (démo)" }, "owner");
  await page.goto("/notes");
  const side = page.getByRole("complementary", { name: "Classement" });
  const categories = side.getByRole("navigation", { name: "Catégories" });
  await expect(categories.getByRole("link", { name: /^Idées \(démo\)/ })).toBeVisible();
  const card = page.getByRole("listitem").filter({ hasText: "Idées de tournoi (e2e-givre-notes)" });
  const cardBox = (await card.boundingBox())!;
  const sideBox = (await side.boundingBox())!;
  expect(sideBox.x).toBeGreaterThan(cardBox.x + cardBox.width - 1);
  // Le filtre marche toujours, et dit où l'on est.
  await categories.getByRole("link", { name: /^Idées \(démo\)/ }).click();
  await expect(page).toHaveURL(/categorie=/);
  await expect(categories.getByRole("link", { name: /^Idées \(démo\)/ })).toHaveAttribute("aria-current", "page");
  await expect(card).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-notes-1440.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/notes");
  const phoneSide = (await side.boundingBox())!;
  const phoneCard = (await card.boundingBox())!;
  expect(phoneSide.y).toBeLessThan(phoneCard.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});
