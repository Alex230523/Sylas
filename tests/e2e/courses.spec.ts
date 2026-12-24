import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addShoppingItem, setShoppingDone } from "../../src/domains/health/shopping";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Liste de courses : rayons, mode magasin et « souvent achetés ». Articles fictifs, retirés à la fin
 * (la liste et la mémoire des achats).
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const TAG = "(e2e-courses)";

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
  for (const label of ["Bananes", "Tomates", "Pain", "Café"]) await addShoppingItem(pool, { label: `${label} ${TAG}` }, "owner");
  // Deux achats passés du même article : il devient « souvent acheté ».
  for (let i = 0; i < 2; i++) {
    const milk = await addShoppingItem(pool, { label: `Lait ${TAG}` }, "owner");
    await setShoppingDone(pool, milk.id, true, "owner");
  }
  await pool.query("DELETE FROM shopping_list_items WHERE label = $1", [`Lait ${TAG}`]);
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM shopping_list_items WHERE label LIKE $1", [`%${TAG}`]).catch(() => {});
  await pool?.query("DELETE FROM shopping_history WHERE label LIKE $1", [`%${TAG}`]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const aisle = (name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });

test("les articles sont rangés par rayon ; le rayon se choisit à l'ajout", async () => {
  await page.goto("/courses");
  await expect(aisle("Fruits et légumes").getByRole("checkbox")).toHaveCount(2);
  await expect(aisle("Boulangerie").getByRole("checkbox", { name: `Pain ${TAG}` })).toBeVisible();
  await expect(aisle("Épicerie").getByRole("checkbox", { name: `Café ${TAG}` })).toBeVisible();
  // Les rayons suivent l'ordre du magasin.
  const fruits = (await aisle("Fruits et légumes").boundingBox())!;
  const grocery = (await aisle("Épicerie").boundingBox())!;
  expect(fruits.y).toBeLessThan(grocery.y);
  // Un nom que SYLAS ne connaît pas, rangé à la main.
  await page.getByRole("textbox", { name: "À acheter" }).fill(`Truc ${TAG}`);
  await page.getByLabel("Rayon").selectOption({ label: "Maison" });
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(aisle("Maison").getByRole("checkbox", { name: `Truc ${TAG}` })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-rayons-1440.png`, fullPage: true });
});

test("souvent achetés : un clic remet l'article sur la liste, et il n'est plus proposé", async () => {
  await page.goto("/courses");
  const often = page.getByRole("region", { name: "Souvent achetés" });
  const button = often.getByRole("button", { name: `Ajouter Lait ${TAG}` });
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(aisle("Frais").getByRole("checkbox", { name: `Lait ${TAG}` })).toBeVisible();
  await expect(page.getByRole("button", { name: `Ajouter Lait ${TAG}` })).toHaveCount(0);
});

test("mode magasin : la liste en grand, on coche d'un doigt, le compte avance", async () => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/courses");
  await page.getByRole("link", { name: "Mode magasin" }).click();
  await expect(page).toHaveURL(/magasin=1/);
  // Ni formulaire ni bouton « Retirer » : seulement la liste.
  await expect(page.getByRole("textbox", { name: "À acheter" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Retirer/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Souvent achetés" })).toHaveCount(0);
  const bread = page.getByRole("checkbox", { name: `Pain ${TAG}` });
  const row = page.locator(".shop-row").filter({ hasText: `Pain ${TAG}` });
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(56);
  const progress = page.getByRole("status").filter({ hasText: "dans le panier" });
  const before = Number((await progress.textContent())!.match(/^(\d+) sur/)![1]);
  await bread.check();
  await expect(page.getByRole("region", { name: "Dans le panier" }).getByRole("checkbox", { name: `Pain ${TAG}` })).toBeChecked();
  await expect(progress).toContainText(`${before + 1} sur`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-magasin-390.png`, fullPage: true });
  await page.getByRole("link", { name: "Quitter le mode magasin" }).click();
  await expect(page.getByRole("textbox", { name: "À acheter" })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
});
