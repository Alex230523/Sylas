import { expect, test, type Page } from "@playwright/test";
import { createLocalEvent } from "../../src/domains/calendar/events";
import { createTask } from "../../src/domains/tasks/tasks";
import { createPool, type Pool } from "../../src/lib/db";
import { localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 14B (page Aujourd'hui) : deux rendez-vous Tigerstorm qui se
 * chevauchent et une tâche Prêt à heure fixe. Le fil ouvre une fenêtre de
 * détail ; la semaine écrit le conflit ; le filtre par casquette ne garde que
 * Prêt ; la carte du projet Prêt a sa bulle rouge ; le mode concentration
 * coche la tâche. Tout est archivé à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let taskId = "";
const today = localDate();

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
  // Le calendrier de test n'a pas de contexte : la casquette se pose sur l'élément, comme depuis sa fiche.
  for (const [title, start] of [
    ["Match amical (e2e-14b)", "22:00"],
    ["Appel sponsor (e2e-14b)", "22:30"],
  ] as const) {
    const event = await createLocalEvent(pool, { title, startDate: today, startTime: start, endTime: "23:00" }, "owner");
    await pool.query(`UPDATE items SET context_id = 'tigerstorm' WHERE id = $1`, [event.id]);
  }
  taskId = (
    await createTask(
      pool,
      { title: "Relire la convention (e2e-14b)", contextId: "pret", dueOn: today, dueTime: "21:00", estimateMinutes: 25 },
      "owner",
    )
  ).id;
});

test.afterAll(async () => {
  await pool?.query(`UPDATE items SET archived_at = now() WHERE title LIKE '%(e2e-14b)' AND archived_at IS NULL`);
  await pool?.end();
  await page?.context().close();
});

test("le fil ouvre une fenêtre de détail, rendue au clavier", async () => {
  await page.goto("/?moment=journee");
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });
  const match = feed.getByRole("button", { name: /Match amical \(e2e-14b\)/ });
  await match.click();
  const dialog = page.getByRole("dialog", { name: "Match amical (e2e-14b)" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Tigerstorm")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Ouvrir le rendez-vous" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(match).toBeFocused();
});

test("la semaine écrit le conflit en toutes lettres", async () => {
  const week = page.getByRole("region", { name: /^La semaine/ });
  await expect(week.getByText("Conflit : Match amical (e2e-14b) / Appel sponsor (e2e-14b)")).toBeVisible();
});

test("le filtre par casquette ne garde que Prêt, et la carte Prêt a sa bulle rouge", async () => {
  const feed = page.getByRole("region", { name: /Le fil de la journée/ });
  const hats = page.getByRole("group", { name: "Casquette" });
  await hats.getByRole("button", { name: "Prêt" }).click();
  await expect(hats.getByRole("button", { name: "Prêt" })).toHaveAttribute("aria-pressed", "true");
  await expect(feed.getByRole("button", { name: /Match amical \(e2e-14b\)/ })).toBeHidden();
  await expect(feed.getByRole("button", { name: /Relire la convention \(e2e-14b\)/ })).toBeVisible();
  const projects = page.getByRole("region", { name: /^Projets/ });
  await expect(projects.getByRole("listitem").filter({ hasText: "Tigerstorm" })).toBeHidden();
  await expect(projects.getByRole("listitem").filter({ hasText: "Prêt" })).toContainText("pour aujourd'hui ou en retard");
  await hats.getByRole("button", { name: "Tout" }).click();
  await expect(feed.getByRole("button", { name: /Match amical \(e2e-14b\)/ })).toBeVisible();
});

test("le mode concentration coche la tâche", async () => {
  await page
    .getByRole("region", { name: /Le fil de la journée/ })
    .getByRole("button", { name: /Relire la convention \(e2e-14b\)/ })
    .click();
  await page.getByRole("dialog").getByRole("link", { name: "En concentration" }).click();
  await expect(page).toHaveURL(new RegExp(`/concentration\\?tache=${taskId}$`));
  await expect(page.getByRole("heading", { name: "Relire la convention (e2e-14b)", level: 1 })).toBeVisible();
  // 25 minutes prévues : le minuteur part de 25:00.
  await expect(page.getByText("25:00")).toBeVisible();
  await page.getByRole("button", { name: "Commencer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Terminé" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/`);
  await expect
    .poll(async () => (await pool.query<{ status: string }>(`SELECT status FROM tasks WHERE item_id = $1`, [taskId])).rows[0]?.status)
    .toBe("done");
});
