import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Style Givre, lot 4 : Mails et Messages (menu des vues posé sur le fond, liste et fil en cartes
 * arrondies) et Contacts (liste en carte de verre). Aucune donnée créée : ce sont des styles.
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

const style = (selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return { radius: parseFloat(s.borderTopLeftRadius), border: parseFloat(s.borderTopWidth), background: s.backgroundColor };
    });

for (const [name, path] of [
  ["Mails", "/mails"],
  ["Messages", "/messages"],
] as const) {
  test(`${name} : le menu des vues est sans cadre, la liste est une carte arrondie`, async () => {
    await page.goto(path);
    const nav = await style(".mail-nav");
    expect(nav.border).toBe(0);
    expect(nav.background).toBe("rgba(0, 0, 0, 0)");
    // Mails : la liste est sa propre carte. Messages : la liste et la conversation partagent une carte.
    const card =
      name === "Mails"
        ? page.locator(".mail-list-col")
        : page.getByRole("region", { name: "Conversations" }).locator('xpath=ancestor::div[contains(@class, "layout")][1]');
    expect(await card.first().evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius))).toBeGreaterThanOrEqual(20);
    await expectNoA11yViolations(page);
    if (folder) await page.screenshot({ path: `${folder}/givre-${name.toLowerCase()}-1440.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await expectNoA11yViolations(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
  });
}

test("Contacts : la liste est une carte arrondie", async () => {
  await page.goto("/contacts?affichage=liste");
  const wrap = page.locator(".table-wrap:has(> .person-table)");
  if ((await wrap.count()) > 0) expect((await style(".table-wrap:has(> .person-table)")).radius).toBeGreaterThanOrEqual(20);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/givre-contacts-1440.png`, fullPage: true });
});
