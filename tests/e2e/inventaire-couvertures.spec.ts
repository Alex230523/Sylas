import { expect, test, type Page } from "@playwright/test";
import { checkCover, createBook, setBookCover } from "../../src/domains/inventory/books";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FAKE_COVER } from "../support/fake-openlibrary";
import { expectNoA11yViolations } from "./a11y";

/** Inventaire : les couvertures des livres sur la vue d'ensemble. Deux livres fictifs, retirés à la fin. */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const TAG = "(e2e-couvertures)";
const ids: string[] = [];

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
  const plain = await createBook(pool, { title: `Traité de menuiserie ${TAG}`, authors: ["A. Fictif"], status: "to_read" }, "owner");
  const reading = await createBook(pool, { title: `Manuel du potager ${TAG}`, authors: ["B. Fictive"], status: "reading" }, "owner");
  ids.push(plain.id, reading.id);
  await setBookCover(pool, reading.id, checkCover(FAKE_COVER), "owner");
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM items WHERE id = ANY($1::uuid[])", [ids]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("vue d'ensemble : la lecture en cours d'abord avec sa couverture, une initiale quand il n'y en a pas", async () => {
  await page.goto("/inventaire");
  const library = page.getByRole("region", { name: /^Bibliothèque/ });
  const mine = library.getByRole("listitem").filter({ hasText: TAG });
  await expect(mine).toHaveCount(2);
  // En cours de lecture avant le dernier ajout.
  await expect(mine.first()).toContainText("Manuel du potager");
  await expect(mine.first()).toContainText("en cours");
  const cover = mine.first().locator("img");
  await expect(cover).toBeVisible();
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  // Sans couverture : l'initiale du titre, et le titre reste le nom du lien.
  await expect(mine.last().locator(".cover-placeholder")).toHaveText("T");
  await expect(mine.last().getByRole("link")).toHaveAccessibleName(`Traité de menuiserie ${TAG}`);
  await expect(library.getByRole("link", { name: "Voir en 3D" })).toHaveAttribute("href", "/inventaire/bibliotheque");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/inventaire-couvertures-1440.png`, fullPage: true });

  await mine.first().getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/inventaire/livres/${ids[1]}$`));

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/inventaire");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});
