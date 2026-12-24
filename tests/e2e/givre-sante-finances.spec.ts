import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Style Givre, lot 5 : Sport (la semaine en pastilles en tête de page, tuiles en verre), Santé et
 * Finances (tuiles et bandeaux en verre). Aucune donnée créée.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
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
});

test.afterAll(async () => {
  await page?.context().close();
});

const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("Sport : la semaine en pastilles ouvre la page, les tuiles sont en verre", async () => {
  await page.goto("/sport");
  const week = page.getByRole("region", { name: "Sport, cette semaine" });
  await expect(week.getByRole("rowheader", { name: "Salle" })).toBeVisible();
  await expect(week.getByRole("rowheader", { name: "Course" })).toBeVisible();
  await expect(week.getByRole("columnheader")).toHaveCount(7);
  await expect(week.locator("dt")).toHaveText(["Salle", "Course"]);
  // Avant l'aperçu, pas après.
  const weekBox = (await week.boundingBox())!;
  const overviewBox = (await page.locator("#apercu").boundingBox())!;
  expect(weekBox.y).toBeLessThan(overviewBox.y);
  const tile = page.locator(".sport-overview-tile").first();
  if ((await tile.count()) > 0)
    expect(await tile.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThanOrEqual(16);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-sport-1440.png`, fullPage: true });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/sport");
  expect(await overflow()).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});

for (const [name, path] of [
  ["Santé", "/sante"],
  ["Finances", "/finances"],
] as const) {
  test(`${name} : accessible et sans débordement, en clair comme sur téléphone`, async () => {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
    await expectNoA11yViolations(page);
    if (folder) await page.screenshot({ path: `${folder}/givre-${path.slice(1)}-1440.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(path);
    expect(await overflow()).toBeLessThanOrEqual(1);
    await expectNoA11yViolations(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
  });
}
