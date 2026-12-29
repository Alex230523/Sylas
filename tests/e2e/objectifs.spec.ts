import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createLifeGoal, removeLifeGoal } from "../../src/domains/halloffame/goals";
import { createBook, removeBook } from "../../src/domains/inventory/books";
import { createGoal, removeGoal } from "../../src/domains/sport/goals";
import { localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Objectifs (ADR 0074) : l'aperçu réunit un objectif de l'année et un objectif
 * de sport, la page Perso compte un livre noté « lu », et le Hall of Fame
 * reste entier derrière le dernier onglet. Titres fictifs, retirés à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const today = localDate();
const year = Number(today.slice(0, 4));
const created: { life?: string; sport?: string; book?: string; reading?: string } = {};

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
  created.life = await createLifeGoal(pool, { title: "Lire douze livres (e2e)", year, metric: "books", target: 12 }, "owner");
  created.sport = await createGoal(
    pool,
    {
      kind: "volume",
      title: "Courir 300 km (e2e)",
      sport: "running",
      metric: "distance",
      target: 300,
      startsOn: `${year}-01-01`,
      endsOn: `${year}-12-31`,
    },
    "owner",
  );
  created.book = (await createBook(pool, { title: "Roman fictif (e2e)", status: "read", finishedOn: today }, "owner")).id;
  created.reading = (await createBook(pool, { title: "Récit en cours (e2e)", status: "reading" }, "owner")).id;
});

test.afterAll(async () => {
  if (created.life) await removeLifeGoal(pool, created.life, "owner").catch(() => undefined);
  if (created.sport) await removeGoal(pool, created.sport, "owner").catch(() => undefined);
  if (created.book) await removeBook(pool, created.book, "owner").catch(() => undefined);
  if (created.reading) await removeBook(pool, created.reading, "owner").catch(() => undefined);
  await pool?.end();
  await page?.context().close();
});

test("aperçu : les objectifs de tous les modules, et quatre onglets dont le Hall of Fame en dernier", async () => {
  await page.goto("/objectifs");
  await expect(page.getByRole("heading", { level: 1, name: "Objectifs" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Objectifs" });
  await expect(tabs.getByRole("link")).toHaveText(["Aperçu", "Perso", "Sport", "Hall of Fame"]);
  await expect(tabs.getByRole("link", { name: "Aperçu" })).toHaveAttribute("aria-current", "page");

  const perso = page.locator("#perso");
  await expect(perso.getByRole("link", { name: "Lire douze livres (e2e)" })).toBeVisible();
  await expect(perso).toContainText(/1 sur 12 livres/);
  const sport = page.locator("#sport");
  await expect(sport.getByRole("link", { name: "Courir 300 km (e2e)" })).toHaveAttribute("href", `/sport/objectifs/${created.sport}`);
  await expect(page.locator("#resume")).toContainText("En cours");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/objectifs-apercu.png`, fullPage: true });
});

test("perso : le livre noté « lu » compte dans l'année, avec sa date", async () => {
  await page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Perso" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Objectifs perso" })).toBeVisible();
  const reading = page.locator("#lecture");
  await expect(reading).toContainText(/livres? lus? sur 12 visés/);
  await expect(reading.getByRole("link", { name: "Roman fictif (e2e)" })).toHaveAttribute("href", `/inventaire/livres/${created.book}`);
  await expect(page.locator("#annee").getByRole("link", { name: "Lire douze livres (e2e)" })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/objectifs-perso.png`, fullPage: true });
});

test("sport : en cours et passés ; puis le Hall of Fame garde ses pages", async () => {
  await page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Sport" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Objectifs de sport" })).toBeVisible();
  await expect(page.locator("#en-cours").getByRole("link", { name: "Courir 300 km (e2e)" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /Passés/ })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Hall of Fame" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Hall of Fame" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Hall of Fame" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const hall = page.getByRole("navigation", { name: "Hall of Fame" });
  await expect(hall.getByRole("link")).toHaveText(["Trophées", "Billets", "Objectifs de l'année", "Bucket list", "Frise", "Récap"]);
  await hall.getByRole("link", { name: "Bucket list" }).click();
  await expect(page).toHaveURL(/\/hall-of-fame\/bucket-list$/);
  await expect(hall.getByRole("link", { name: "Bucket list" })).toHaveAttribute("aria-current", "page");
  // L'onglet d'Objectifs reste sur « Hall of Fame » dans ses sous-pages.
  await expect(page.getByRole("navigation", { name: "Objectifs" }).getByRole("link", { name: "Hall of Fame" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectNoA11yViolations(page);
});

test("en cours de lecture : dans la Bibliothèque et dans Perso ; « Fini » compte le livre dans l'année", async () => {
  await page.goto("/inventaire/bibliotheque");
  const shelf = page.locator("#en-cours-de-lecture");
  await expect(shelf.getByRole("link", { name: "Récit en cours (e2e)" })).toHaveAttribute("href", `/inventaire/livres/${created.reading}`);
  await expect(shelf).toContainText("depuis le");
  await expectNoA11yViolations(page);

  await page.goto("/objectifs/perso");
  const current = page.locator("#en-cours-de-lecture");
  await expect(current.getByRole("link", { name: "Récit en cours (e2e)" })).toBeVisible();
  await expect(page.locator("#lecture").getByRole("link", { name: "Récit en cours (e2e)" })).toHaveCount(0);
  await current.getByRole("button", { name: /Fini.*Récit en cours \(e2e\)/ }).click();
  // Le livre quitte « en cours » et compte dans l'année, à la date du jour.
  await expect(page.locator("#lecture").getByRole("link", { name: "Récit en cours (e2e)" })).toBeVisible();
  await expect(current.getByRole("link", { name: "Récit en cours (e2e)" })).toHaveCount(0);
  await expect(page.locator("#annee")).toContainText(/2 sur 12 livres/);
  await expectNoA11yViolations(page);
});
