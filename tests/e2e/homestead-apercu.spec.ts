import { expect, test, type Page } from "@playwright/test";
import { createPart } from "../../src/domains/homestead/plan";
import { createLine } from "../../src/domains/homestead/plan-networks";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/** Homestead : l'aperçu du plan sur la vue d'ensemble. Deux parties et un tracé fictifs, retirés à la fin. */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const TAG = "(e2e-aperçu)";
const parts: string[] = [];
let line = "";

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
  if (line) await pool?.query("DELETE FROM homestead_lines WHERE id = $1", [line]).catch(() => {});
  await pool?.query("DELETE FROM homestead_levels WHERE part_id = ANY($1::uuid[])", [parts]).catch(() => {});
  await pool?.query("DELETE FROM homestead_parts WHERE id = ANY($1::uuid[])", [parts]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("aperçu du plan : le terrain vu du ciel, un lien par calque", async () => {
  parts.push(await createPart(pool, { kind: "building", name: `Maison ${TAG}`, x: 20, y: 15, plan: false }, "owner"));
  parts.push(await createPart(pool, { kind: "building", name: `Atelier ${TAG}`, x: 45, y: 20, w: 6, d: 5, plan: false }, "owner"));
  line = await createLine(
    pool,
    {
      kind: "potable",
      name: `Arrivée d'eau ${TAG}`,
      points: [
        [2, 2],
        [20, 18],
      ],
    },
    "owner",
  );

  await page.goto("/homestead");
  const panel = page.getByRole("region", { name: /^Plan 3D/ });
  const map = panel.getByRole("link", { name: /^Ouvrir le plan 3D\. Plan vu du ciel/ });
  await expect(map).toHaveAttribute("href", "/homestead/plan");
  await expect(map).toHaveAccessibleName(new RegExp(`Maison \\(e2e-aperçu\\)`));
  await expect(map).toHaveAccessibleName(/réseaux tracés : eau \(\d+\)/);
  // Une emprise par partie posée, et le tracé d'eau.
  expect(await map.locator(".plan-preview-part").count()).toBeGreaterThanOrEqual(2);
  expect(await map.locator(".plan-preview-line").count()).toBeGreaterThanOrEqual(1);
  const box = (await map.boundingBox())!;
  expect(box.height).toBeGreaterThan(120);
  const layers = panel.getByRole("navigation", { name: "Calques du plan" });
  await expect(layers.getByRole("link", { name: /^Eau/ })).toHaveAttribute("href", "/homestead/plan?vue=eau");
  await expect(layers.getByRole("link", { name: /^Électricité/ })).toHaveAttribute("href", "/homestead/plan?vue=electricite");
  await expect(layers.getByRole("link", { name: /^Chaleur/ })).toHaveAttribute("href", "/homestead/plan?vue=chaleur");
  await expectNoA11yViolations(page);
  if (folder) await panel.screenshot({ path: `${folder}/homestead-apercu.png` });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/homestead");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await layers.getByRole("link", { name: /^Eau/ }).click();
  await expect(page).toHaveURL(/\/homestead\/plan\?vue=eau$/);
});
