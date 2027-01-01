import { expect, test, type Page } from "@playwright/test";
import { createLocalEvent } from "../../src/domains/calendar/events";
import { createTask } from "../../src/domains/tasks/tasks";
import { createPool, type Pool } from "../../src/lib/db";
import { addDays, localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Agenda : changer un bloc de nature (demande d'Alex du 30/12/2026). Un événement devient une tâche et
 * reste à sa place ; la tâche redevient un événement ; une tâche sans créneau demande un jour et une heure ;
 * une journée entière ne se transforme pas. Tout est fictif, créé dans le calendrier modifiable du parcours
 * `socle`, trois jours plus loin (hors d'Aujourd'hui), et retiré à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const day = addDays(localDate(), 3);
const created: string[] = [];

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
  // Les tâches nées des événements, puis tout ce que le parcours a créé.
  await pool
    ?.query(
      `DELETE FROM items WHERE id = ANY($1::uuid[])
          OR id IN (SELECT from_item_id FROM item_links WHERE to_item_id = ANY($1::uuid[]) AND relation = 'planned_in')`,
      [created],
    )
    .catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("un événement devient une tâche au même créneau, puis redevient un événement", async () => {
  const event = await createLocalEvent(
    pool,
    { title: "Appeler le plombier (e2e-nature)", startDate: day, startTime: "13:00", durationMinutes: 30 },
    "owner",
  );
  created.push(event.id);
  await page.goto(`/agenda/evenements/${event.id}`);
  await expect(page.getByRole("heading", { name: "Appeler le plombier (e2e-nature)", level: 1 })).toBeVisible();
  const panel = page.getByRole("region", { name: "Modifier" });
  await panel.getByRole("button", { name: "Transformer en tâche" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "C'est maintenant une tâche, au même créneau." })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Transformer en événement" })).toBeVisible();
  // L'événement n'a pas bougé, et une tâche planifiée ce jour-là est née de lui.
  const task = (
    await pool.query<{ id: string; planned_on: string; starts_at: Date }>(
      `SELECT t.item_id AS id, t.planned_on::text AS planned_on, e.starts_at
         FROM item_links l JOIN tasks t ON t.item_id = l.from_item_id JOIN calendar_events e ON e.item_id = l.to_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'planned_in'`,
      [event.id],
    )
  ).rows[0]!;
  expect(task.planned_on).toBe(day);
  expect(task.starts_at.toISOString()).toBe(event.start.toISOString());
  await expectNoA11yViolations(page);

  // Retour : le créneau redevient un événement ordinaire ; la tâche est archivée, jamais supprimée.
  await panel.getByRole("button", { name: "Transformer en événement" }).click();
  await expect(panel.getByRole("status").filter({ hasText: "C'est maintenant un événement, au même créneau." })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Transformer en tâche" })).toBeVisible();
  const archived = await pool.query<{ archived: boolean }>(`SELECT archived_at IS NOT NULL AS archived FROM items WHERE id = $1`, [
    task.id,
  ]);
  expect(archived.rows[0]).toEqual({ archived: true });
  created.push(task.id);
});

test("une journée entière ne se transforme pas, et la page dit pourquoi", async () => {
  const event = await createLocalEvent(pool, { title: "Congé (e2e-nature)", allDay: true, startDate: day, startTime: null }, "owner");
  created.push(event.id);
  await page.goto(`/agenda/evenements/${event.id}`);
  const panel = page.getByRole("region", { name: "Modifier" });
  await expect(panel.getByText(/Ne se transforme pas en tâche\. Une journée entière/)).toBeVisible();
  await expect(panel.getByRole("button", { name: "Transformer en tâche" })).toHaveCount(0);
});

test("une tâche sans créneau devient un événement après avoir donné le jour et l'heure", async () => {
  const task = await createTask(pool, { title: "Préparer le dossier (e2e-nature)", estimateMinutes: 45 }, "owner");
  created.push(task.id);
  await page.goto(`/taches/${task.id}`);
  await page.getByRole("button", { name: "Transformer en événement" }).click();
  const dialog = page.getByRole("dialog", { name: "Transformer en événement" });
  await dialog.getByLabel("Jour").fill(day);
  await dialog.getByLabel("Heure").fill("15:00");
  await expect(dialog.getByLabel("Durée (minutes)")).toHaveValue("45");
  await expectNoA11yViolations(page);
  await dialog.getByRole("button", { name: "Transformer en événement" }).click();
  // L'événement créé s'ouvre ; il garde le lien vers la tâche archivée.
  await expect(page).toHaveURL(/\/agenda\/evenements\//);
  await expect(page.getByRole("heading", { name: "Préparer le dossier (e2e-nature)", level: 1 })).toBeVisible();
  created.push(page.url().split("/").pop()!.split("?")[0]!);
});
