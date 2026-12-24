import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createManualWorkout, removeWorkout } from "../../src/domains/sport/workouts";
import { addDays, localDate, startOfWeek } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Page Sport : « Volume des 12 dernières semaines » (les chiffres dans les barres, demandé par Alex)
 * et « Records récents ». Les séances créées ici sont retirées à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const created: string[] = [];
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
  for (const id of created) await removeWorkout(pool, id, "owner").catch(() => undefined);
  await pool?.end();
  await page?.context().close();
});

test("le volume des douze semaines porte ses chiffres dans les barres, et les records récents suivent", async () => {
  // Deux courses la semaine dernière (12,5 km en tout), une cette semaine : la plus longue fait un record.
  const lastMonday = addDays(startOfWeek(today), -7);
  const run = (day: string, km: number, minutes: number) =>
    // 00:05 : jamais dans le futur, même un lundi matin.
    createManualWorkout(
      pool,
      { sport: "running", day, time: "00:05", durationMinutes: minutes, distanceKm: km, notes: "(e2e-volume)" },
      "owner",
    );
  created.push(await run(lastMonday, 5, 28), await run(addDays(lastMonday, 2), 7.5, 41), await run(startOfWeek(today), 3, 18));

  await page.goto("/sport");
  const volume = page.getByRole("region", { name: /^Volume des 12 dernières semaines/ });
  const chart = volume.getByRole("img");
  await expect(chart).toHaveAttribute("aria-label", /kilomètres de course et \d+ séances? de salle sur 12 semaines/);
  const weeks = volume.locator(".run-gym-week");
  await expect(weeks).toHaveCount(12);
  // Le chiffre est écrit dans la barre : avant-dernière semaine 12,5 km, semaine en cours 3 km.
  await expect(weeks.nth(10).locator('.run-gym-bar[data-serie="run"]')).toHaveText("12,5");
  await expect(weeks.nth(11).locator('.run-gym-bar[data-serie="run"]')).toHaveText("3");
  await expect(weeks.nth(11)).toHaveAttribute("data-current", "true");
  // Le chiffre tient dans sa barre (la plus haute).
  const bar = (await weeks.nth(10).locator('.run-gym-bar[data-serie="run"]').boundingBox())!;
  const label = (await weeks.nth(10).locator('.run-gym-bar[data-serie="run"] > span').boundingBox())!;
  expect(label.y).toBeGreaterThanOrEqual(bar.y);
  expect(label.y + label.height).toBeLessThanOrEqual(bar.y + bar.height + 0.5);
  // Les mêmes valeurs en tableau.
  await volume.getByText("Voir les valeurs").click();
  await expect(volume.getByRole("row", { name: /\(en cours\)/ })).toContainText("3 km");

  const records = page.getByRole("region", { name: /^Records récents/ });
  await expect(records.getByRole("listitem").first().getByRole("link")).toHaveAttribute("href", /\/sport\/seances\/[0-9a-f-]{36}$/);
  expect(await records.getByRole("listitem").count()).toBeLessThanOrEqual(3);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/sport-volume-1440.png`, fullPage: true });

  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/sport");
  await expectNoA11yViolations(page);
  await page.emulateMedia({ colorScheme: "light" });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/sport");
  await expect(weeks).toHaveCount(12);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/sport-volume-390.png`, fullPage: true });
});
