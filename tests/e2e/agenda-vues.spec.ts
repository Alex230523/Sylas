import { expect, test, type Page } from "@playwright/test";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { localDate, zonedTimeToInstant } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Agenda : les trois vues (jour, 7 jours, mois) et le filtre par calendrier. Deux calendriers et cinq
 * rendez-vous fictifs, écrits en base et retirés à la fin : aucun serveur de calendrier en jeu.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const today = localDate();
const folder = process.env.SYLAS_E2E_CAPTURES;
const eventIds: string[] = [];
const CONNECTOR = "cal-e2e-vues";

async function addEvent(calendarId: string, title: string, time: string) {
  const item = await createItem(pool, { kind: "event", title }, "owner");
  eventIds.push(item.id);
  const start = zonedTimeToInstant(today, time);
  const end = new Date(start.getTime() + 45 * 60_000);
  await pool.query(
    `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, recurring)
     VALUES ($1, $2, $3, $4, '', $5, $6, false)`,
    [item.id, calendarId, `/e2e-vues/${item.id}.ics`, `e2e-vues-${item.id}`, start, end],
  );
  await pool.query("INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)", [
    item.id,
    start,
    end,
  ]);
}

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
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'icloud-caldav', 'Agenda fictif (e2e-vues)', false, '{}')
     ON CONFLICT DO NOTHING`,
    [CONNECTOR],
  );
  const calendar = async (name: string) =>
    (
      await pool.query<{ id: string }>(
        `INSERT INTO calendars (connector_id, remote_url, display_name, writable) VALUES ($1, $2, $3, false)
         ON CONFLICT (connector_id, remote_url) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
        [CONNECTOR, `https://cal.example.test/e2e-vues/${name}/`, `${name} (e2e-vues)`],
      )
    ).rows[0]!.id;
  const club = await calendar("Club");
  const maison = await calendar("Maison");
  await addEvent(club, "Entraînement fictif (e2e-vues)", "10:00");
  await addEvent(club, "Réunion fictive (e2e-vues)", "11:00");
  await addEvent(club, "Appel fictif (e2e-vues)", "12:00");
  await addEvent(club, "Visite fictive (e2e-vues)", "13:00");
  await addEvent(maison, "Plombier fictif (e2e-vues)", "15:00");
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM items WHERE id = ANY($1::uuid[])", [eventIds]).catch(() => {});
  await pool?.query("DELETE FROM calendars WHERE connector_id = $1", [CONNECTOR]).catch(() => {});
  await pool?.query("DELETE FROM connectors WHERE id = $1", [CONNECTOR]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const filters = () => page.getByRole("navigation", { name: "Calendriers affichés" });
const views = () => page.getByRole("navigation", { name: "Vue de l'agenda" });

test("7 jours : masquer un calendrier retire ses rendez-vous, « Tout afficher » les rend", async () => {
  await page.goto("/agenda");
  await expect(views().getByRole("link", { name: "7 jours" })).toHaveAttribute("aria-current", "true");
  const week = page.getByRole("region", { name: "Semaine" });
  await expect(week.getByRole("link", { name: /Entraînement fictif/ })).toBeVisible();
  await expect(week.getByRole("link", { name: /Plombier fictif/ })).toBeVisible();
  // La cible d'une pastille fait 44 px de haut.
  const chip = filters().getByRole("link", { name: /^Maison \(e2e-vues\)/ });
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await chip.click();
  await expect(page).toHaveURL(/sans=/);
  await expect(week.getByRole("link", { name: /Plombier fictif/ })).toHaveCount(0);
  await expect(week.getByRole("link", { name: /Entraînement fictif/ })).toBeVisible();
  await expect(filters().getByRole("link", { name: /^Maison \(e2e-vues\) \(masqué/ })).not.toHaveAttribute("aria-current", "true");
  // Le filtre suit quand on change de semaine.
  await expect(page.getByRole("navigation", { name: "Changer de semaine" }).getByRole("link", { name: /Suivante/ })).toHaveAttribute(
    "href",
    /sans=/,
  );
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/agenda-filtre-1440.png`, fullPage: true });
  await filters().getByRole("link", { name: "Tout afficher" }).click();
  await expect(page).not.toHaveURL(/sans=/);
  await expect(week.getByRole("link", { name: /Plombier fictif/ })).toBeVisible();
});

test("Jour : une seule colonne, le lendemain puis retour à aujourd'hui", async () => {
  await page.goto("/agenda");
  await views().getByRole("link", { name: "Jour", exact: true }).click();
  await expect(page).toHaveURL(/vue=jour/);
  const day = page.getByRole("region", { name: "Jour", exact: true });
  await expect(day.locator(".week-col")).toHaveCount(1);
  await expect(day.getByRole("link", { name: /Réunion fictive/ })).toBeVisible();
  // La colonne unique prend toute la largeur de la grille.
  const grid = (await day.boundingBox())!;
  const column = (await day.locator(".week-col").boundingBox())!;
  expect(column.width).toBeGreaterThan(grid.width * 0.8);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/agenda-jour-1440.png`, fullPage: true });
  const nav = page.getByRole("navigation", { name: "Changer de jour" });
  await nav.getByRole("link", { name: /Suivant/ }).click();
  await expect(page).toHaveURL(/jour=\d{4}-\d{2}-\d{2}/);
  await expect(day.getByRole("link", { name: /Réunion fictive/ })).toHaveCount(0);
  await nav.getByRole("link", { name: "Aujourd'hui" }).click();
  await expect(day.getByRole("link", { name: /Réunion fictive/ })).toBeVisible();
});

test("Mois : trois rendez-vous par case, le reste ouvre la vue Jour ; lisible sur téléphone", async () => {
  await page.goto("/agenda?vue=mois");
  const month = page.getByRole("region", { name: /^Mois de / });
  await expect(month.getByRole("listitem").filter({ has: page.locator(".month-day") })).not.toHaveCount(0);
  const cell = month.locator(".month-grid > li[data-today]");
  await expect(cell.locator(".month-event")).toHaveCount(3);
  // D'autres parcours posent aussi des rendez-vous aujourd'hui : on compare avant et après, sans chiffre fixe.
  const more = cell.locator(".month-more");
  const rest = async () => Number((await more.textContent())!.match(/\d+/)![0]);
  const before = await rest();
  expect(before).toBeGreaterThanOrEqual(2);
  await expect(cell.locator(".month-day")).toHaveAccessibleName(new RegExp(`, ${before + 3} rendez-vous$`));
  // Le filtre vaut aussi pour le mois.
  await filters()
    .getByRole("link", { name: /^Maison \(e2e-vues\)/ })
    .click();
  await expect(more).toContainText(`+ ${before - 1} autre`);
  await filters().getByRole("link", { name: "Tout afficher" }).click();
  await expect(more).toContainText(`+ ${before} autres`);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/agenda-mois-1440.png`, fullPage: true });

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/agenda?vue=mois");
  await expect(cell.locator(".month-count")).toHaveText(String(before + 3));
  await expect(cell.locator(".month-events")).toBeHidden();
  expect((await cell.locator(".month-day").boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/agenda-mois-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto("/agenda?vue=mois");
  await more.click();
  await expect(page).toHaveURL(/vue=jour/);
  await expect(page.getByRole("region", { name: "Jour", exact: true }).getByRole("link", { name: /Plombier fictif/ })).toBeVisible();
});
