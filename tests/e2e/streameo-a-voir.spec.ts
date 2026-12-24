import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/** Streameo : la liste « À voir » — ajouter avec un soir prévu, cocher « vu », retirer. Titres fictifs, retirés à la fin. */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const TAG = "(e2e-a-voir)";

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
  await pool?.query("DELETE FROM media_watchlist WHERE title LIKE $1", [`%${TAG}`]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("à voir : une envie avec son soir prévu, cochée « vu », puis retirée", async () => {
  await page.goto("/streameo");
  const panel = page.getByRole("region", { name: /^À voir/ });
  await panel.getByText("Ajouter à la liste").click();
  await panel.getByLabel("Titre à voir").fill(`Un film pour Noël ${TAG}`);
  await panel.getByLabel("Soir prévu (facultatif)").fill(addDays(localDate(), 3));
  await panel.getByLabel("Un mot (facultatif)").fill("avec la famille");
  await panel.getByRole("button", { name: "Ajouter", exact: true }).click();
  const row = panel.getByRole("listitem").filter({ hasText: `Un film pour Noël ${TAG}` });
  await expect(row).toContainText("Film");
  await expect(row).toContainText(/prévu \S+ \d+ \S+/);
  await expect(row).toContainText("avec la famille");
  // Une série sans date : elle passe après ce qui est prévu.
  await panel.getByLabel("Titre à voir").fill(`Les Voisins, saison 2 ${TAG}`);
  await panel.getByLabel("Genre").selectOption({ label: "Série" });
  await panel.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(panel.getByRole("listitem").filter({ hasText: TAG })).toHaveText([/Un film pour Noël/, /Les Voisins, saison 2/]);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/streameo-a-voir-1440.png`, fullPage: true });

  await panel.getByRole("checkbox", { name: `Vu : Un film pour Noël ${TAG}` }).check();
  await expect(panel.getByText("Vus (7 derniers jours)")).toBeVisible();
  await expect(panel.getByRole("checkbox", { name: `Vu : Un film pour Noël ${TAG}` })).toBeChecked();
  await panel.getByRole("button", { name: `Retirer Les Voisins, saison 2 ${TAG}` }).click();
  await expect(panel.getByRole("listitem").filter({ hasText: "Les Voisins, saison 2" })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/streameo");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});
