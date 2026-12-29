import { expect, test, type Page } from "@playwright/test";
import { createPerson } from "../../src/domains/crm/people";
import { createTask } from "../../src/domains/tasks/tasks";
import { addDays } from "../../src/lib/time";
import { createPool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { pageReady } from "../support/page-ready";
import { expectNoA11yViolations } from "./a11y";

/**
 * Audit de vitesse du 25/12/2026 : cocher une tâche ou une habitude se voit tout de suite, sans attendre
 * l'écriture puis la relecture de la page. Un refus du serveur remet la case comme elle était, avec le message.
 * Le repère du menu suit le clic avant l'arrivée de la page, et un bouton reste « occupé » jusqu'à ce que son
 * résultat soit à l'écran.
 */
test.describe.configure({ mode: "serial" });

const TITLE = `Case immédiate ${Date.now()}`;
// Une échéance aujourd'hui : la tâche est dans la vue ouverte par défaut.
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date());
let page: Page;
const check = () => page.getByRole("button", { name: `Marquer « ${TITLE} » comme faite` });
const uncheck = () => page.getByRole("button", { name: `Remettre « ${TITLE} » à faire` });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
    // Ces tests retiennent des requêtes : une fois le service worker aux commandes, elles passent par lui et
    // échappent à l'interception (échecs au hasard, selon qu'il avait pris la main ou non).
    serviceWorkers: "block",
  });
  page = await context.newPage();
  const created = await page.request.post("/api/tasks", {
    headers: { Origin: E2E_BASE_URL },
    data: { title: TITLE, status: "todo", dueOn: TODAY },
  });
  expect(created.ok()).toBe(true);
});

test.afterAll(async () => {
  await page?.context().close();
});

test("la case d'une tâche est cochée avant même la réponse du serveur", async () => {
  await page.goto("/taches");
  await pageReady(page);
  await expect(check()).toBeVisible();
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let writes = 0;
  await page.route("**/api/tasks/*", async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    writes += 1;
    await held;
    await route.continue();
  });
  await check().click();
  // Le serveur n'a rien répondu : la case est déjà cochée.
  await expect(uncheck()).toHaveAttribute("aria-pressed", "true");
  // La case répond si vite que l'écriture peut ne pas être encore partie : on l'attend, toujours retenue.
  await expect.poll(() => writes).toBe(1);
  await expect(uncheck()).toHaveAttribute("aria-pressed", "true");
  const answered = page.waitForResponse((response) => response.request().method() === "PATCH");
  release();
  await answered;
  await page.unrouteAll({ behavior: "wait" });
  // Le serveur a bien enregistré : après un rechargement complet, la tâche n'est plus à faire.
  await expect(check()).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(check()).toHaveCount(0);
});

test("un refus du serveur remet la case comme elle était, avec le message", async () => {
  await page.request.post("/api/tasks", {
    headers: { Origin: E2E_BASE_URL },
    data: { title: `${TITLE} bis`, status: "todo", dueOn: TODAY },
  });
  await page.goto("/taches");
  await pageReady(page);
  const second = page.getByRole("button", { name: `Marquer « ${TITLE} bis » comme faite` });
  await expect(second).toBeVisible();
  await page.route("**/api/tasks/*", (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "CONFLICT" }) })
      : route.continue(),
  );
  await second.click();
  await expect(page.getByRole("alert").filter({ hasText: "impossible dans l'état actuel" })).toBeVisible();
  await expect(second).toHaveAttribute("aria-pressed", "false");
  await page.unrouteAll({ behavior: "wait" });
});

/** Retient les relectures de page (pas les préparations de liens) jusqu'à `release()`. */
async function holdPageReads(path: string) {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  await page.route(`**${path}*`, async (route) => {
    const headers = route.request().headers();
    const read =
      new URL(route.request().url()).pathname === path &&
      headers["rsc"] === "1" &&
      !headers["next-router-prefetch"] &&
      !headers["next-router-segment-prefetch"];
    if (!read) return route.continue();
    asked += 1;
    await held;
    await route.continue();
  });
  return { release: () => release(), asked: () => asked };
}

test("le repère du menu passe sur la page cliquée avant qu'elle n'arrive", async () => {
  await page.goto("/taches");
  await pageReady(page);
  await page.waitForLoadState("networkidle");
  const side = page.locator("aside.side");
  const agenda = side.getByRole("link", { name: "Agenda", exact: true }).first();
  await expect(agenda).not.toHaveAttribute("aria-current", "page");
  const hold = await holdPageReads("/agenda");
  await agenda.click();
  // Le serveur n'a rien répondu : l'ancienne page est encore là, le repère est déjà sur Agenda.
  await expect(agenda).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(`${E2E_BASE_URL}/taches`);
  expect(hold.asked()).toBe(1);
  hold.release();
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeVisible();
  await expect(agenda).toHaveAttribute("aria-current", "page");
  await page.unrouteAll({ behavior: "wait" });
});

test("un bouton reste occupé jusqu'à ce que son résultat soit à l'écran", async () => {
  const label = `${TITLE} article`;
  await page.goto("/courses");
  await pageReady(page);
  await page.getByRole("textbox", { name: "À acheter" }).fill(label);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const todo = page.getByRole("region", { name: "À acheter" });
  // L'article devient cochable quand le serveur l'a rendu.
  const box = todo.locator("li", { hasText: label }).getByRole("checkbox");
  await expect(box).toBeEnabled();
  await box.check();
  const clear = page.getByRole("button", { name: "Vider ce qui est coché" });
  await expect(clear).toBeEnabled();
  await page.waitForLoadState("networkidle");
  const hold = await holdPageReads("/courses");
  const written = page.waitForResponse((response) => response.url().endsWith("/api/shopping/clear"));
  await clear.click();
  await written;
  // L'écriture est finie, la page relue n'est pas encore là : le bouton ne redevient pas actif dans le vide.
  await expect.poll(() => hold.asked()).toBe(1);
  await expect(clear).toBeDisabled();
  hold.release();
  await expect(clear).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
});

/** Retient une écriture jusqu'à `release()` ; `refuse` répond 409 à la place du serveur. */
async function holdWrite(pattern: string, method: string, refuse = false) {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  await page.route(pattern, async (route) => {
    if (route.request().method() !== method) return route.continue();
    asked += 1;
    await held;
    if (refuse) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "CONFLICT" }) });
    await route.continue();
  });
  return { release: () => release(), asked: () => asked };
}

test("un article ajouté apparaît, et un article retiré disparaît, avant la réponse du serveur", async () => {
  const label = `${TITLE} pain`;
  await page.goto("/courses");
  await pageReady(page);
  const field = page.getByRole("textbox", { name: "À acheter" });
  const todo = page.getByRole("region", { name: "À acheter" });
  const row = todo.locator("li", { hasText: label });
  let hold = await holdWrite("**/api/shopping", "POST");
  await field.fill(label);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  // Rien n'est encore enregistré : l'article est déjà dans la liste, le champ est vide, la case attend.
  await expect(row).toBeVisible();
  await expect(field).toHaveValue("");
  await expect(row.getByRole("checkbox")).toBeDisabled();
  await expect.poll(() => hold.asked()).toBe(1);
  hold.release();
  await expect(row.getByRole("checkbox")).toBeEnabled();
  await expect(row).toHaveCount(1);
  await page.unrouteAll({ behavior: "wait" });
  await page.waitForLoadState("networkidle");

  hold = await holdWrite("**/api/shopping/*", "DELETE");
  await row.getByRole("button", { name: /Retirer/ }).click();
  await expect(row).toHaveCount(0);
  await expect.poll(() => hold.asked()).toBe(1);
  const deleted = page.waitForResponse((response) => response.request().method() === "DELETE");
  hold.release();
  await deleted;
  await page.unrouteAll({ behavior: "wait" });
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("un ajout refusé retire l'article, remet la saisie et dit pourquoi", async () => {
  const label = `${TITLE} refusé`;
  await page.goto("/courses");
  await pageReady(page);
  const field = page.getByRole("textbox", { name: "À acheter" });
  const hold = await holdWrite("**/api/shopping", "POST", true);
  await field.fill(label);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const row = page.locator("li", { hasText: label });
  await expect(row).toBeVisible();
  hold.release();
  await expect(page.getByRole("alert").filter({ hasText: "impossible dans l'état actuel" })).toBeVisible();
  await expect(row).toHaveCount(0);
  await expect(field).toHaveValue(label);
  await page.unrouteAll({ behavior: "wait" });
});

test("la saisie rapide d'une tâche se vide au clic, et revient si le serveur refuse", async () => {
  await page.goto("/taches");
  await pageReady(page);
  const quick = page.getByPlaceholder("Appeler le garage demain 9h #perso !haute");
  const text = `${TITLE} saisie rapide`;
  let hold = await holdWrite("**/api/tasks/quick", "POST");
  await quick.fill(text);
  await quick.press("Enter");
  await expect(quick).toHaveValue("");
  await expect.poll(() => hold.asked()).toBe(1);
  hold.release();
  await expect(page.getByRole("status").filter({ hasText: "Tâche ajoutée." })).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });

  hold = await holdWrite("**/api/tasks/quick", "POST", true);
  await quick.fill(`${text} bis`);
  await quick.press("Enter");
  await expect(quick).toHaveValue("");
  hold.release();
  await expect(quick).toHaveValue(`${text} bis`);
  await page.unrouteAll({ behavior: "wait" });
});

test("l'étoile d'un contact et celle d'un projet s'allument au clic ; un refus les remet", async () => {
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const person = await createPerson(pool, { givenName: "Zoé", familyName: `Immédiate ${Date.now()}`, inICloud: false }, "owner");
  await pool.end();

  // Contact : l'écriture est retenue, l'étoile est déjà allumée.
  await page.goto(`/contacts/${person.id}`);
  await pageReady(page);
  let hold = await holdWrite("**/api/contacts/favoris", "POST");
  await page.getByRole("button", { name: "☆ Ajouter aux favoris" }).click();
  await expect(page.getByRole("button", { name: "★ Favori" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => hold.asked()).toBe(1);
  let answered = page.waitForResponse((response) => response.url().endsWith("/api/contacts/favoris"));
  hold.release();
  await answered;
  await page.unrouteAll({ behavior: "wait" });
  await expect(page.getByRole("status").filter({ hasText: "Ajoutée aux favoris." })).toBeVisible();
  await expect(page.getByRole("button", { name: "★ Favori" })).toBeEnabled();
  // Refus : l'étoile s'éteint au clic, puis revient allumée avec le message.
  hold = await holdWrite("**/api/contacts/favoris", "POST", true);
  await page.getByRole("button", { name: "★ Favori" }).click();
  await expect(page.getByRole("button", { name: "☆ Ajouter aux favoris" })).toBeVisible();
  hold.release();
  await expect(page.getByRole("alert").filter({ hasText: "impossible dans l'état actuel" })).toBeVisible();
  await expect(page.getByRole("button", { name: "★ Favori" })).toHaveAttribute("aria-pressed", "true");
  await page.unrouteAll({ behavior: "wait" });

  // Projet (page entière) : même geste, quel que soit l'état de départ ; on le remet ensuite.
  await page.goto("/projets/volte");
  await pageReady(page);
  const star = page.locator(".pw-settings").getByRole("button").first();
  const before = await star.getAttribute("aria-pressed");
  hold = await holdWrite("**/api/projets/volte", "PATCH");
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
  await expect.poll(() => hold.asked()).toBe(1);
  answered = page.waitForResponse((response) => response.url().endsWith("/api/projets/volte"));
  hold.release();
  await answered;
  await page.unrouteAll({ behavior: "wait" });
  await expect(star).toBeEnabled();
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", before ?? "false");
  await expect(star).toBeEnabled();
});

test("valider ou refuser une proposition se voit au clic ; un refus du serveur la remet en attente", async () => {
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await pool.query(`DELETE FROM ai_proposals WHERE summary LIKE '%(immédiat)%'`);
  await pool.query(
    `INSERT INTO ai_proposals (kind, payload, summary, source)
     VALUES ('create_task', '{"title":"Tâche proposée (immédiat)"}', 'Créer la tâche « Tâche proposée (immédiat) »', 'assistant')`,
  );
  await page.goto("/assistant");
  await pageReady(page);
  const card = page.locator(".proposal", { hasText: "Tâche proposée (immédiat)" });
  await expect(card).toHaveAttribute("data-status", "proposed");

  // Le serveur refuse : « Refusée » s'affiche au clic, puis la proposition revient en attente avec le message.
  let hold = await holdWrite("**/api/assistant/proposals/*", "POST", true);
  await card.getByRole("button", { name: /^Refuser/ }).click();
  await expect(card).toHaveAttribute("data-status", "rejected");
  await expect(card.getByRole("button", { name: /^Valider/ })).toHaveCount(0);
  await expect.poll(() => hold.asked()).toBe(1);
  hold.release();
  await expect(card).toHaveAttribute("data-status", "proposed");
  await expect(card.getByRole("alert")).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });

  // Le serveur accepte : même geste, et la base suit.
  hold = await holdWrite("**/api/assistant/proposals/*", "POST");
  await card.getByRole("button", { name: /^Refuser/ }).click();
  await expect(card).toHaveAttribute("data-status", "rejected");
  await expect.poll(() => hold.asked()).toBe(1);
  expect((await pool.query(`SELECT status FROM ai_proposals WHERE summary LIKE '%(immédiat)%'`)).rows[0].status).toBe("proposed");
  hold.release();
  await page.unrouteAll({ behavior: "wait" });
  await expect
    .poll(async () => (await pool.query(`SELECT status FROM ai_proposals WHERE summary LIKE '%(immédiat)%'`)).rows[0].status)
    .toBe("rejected");
  await pool.end();
});

test("point de fin de journée : « Faite » coche, « Demain » reporte, au clic ; rien d'autre ne bouge", async () => {
  const pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  // La règle allumée, à minuit : le point est dû quelle que soit l'heure du test.
  await pool.query(
    `INSERT INTO automation_rules (id, builtin, name, enabled, schedule)
     VALUES ('point-de-fin-de-journee', true, 'Point de fin de journée', true, '{"kind":"daily","at":"00:00"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true, schedule = EXCLUDED.schedule`,
  );
  const stamp = Date.now();
  const made = await createTask(pool, { title: `Appel fictif ${stamp}`, plannedOn: TODAY }, "owner");
  const moved = await createTask(pool, { title: `Dossier fictif ${stamp}`, plannedOn: TODAY }, "owner");
  const status = async (id: string) =>
    (await pool.query(`SELECT status, planned_on::text AS planned FROM tasks WHERE item_id = $1`, [id])).rows[0] as {
      status: string;
      planned: string | null;
    };

  await page.goto("/");
  await pageReady(page);
  const review = page.getByRole("region", { name: /^Ta journée : \d+ tâches? prévues?/ });
  await expect(review).toBeVisible();
  await review.scrollIntoViewIfNeeded();
  await expectNoA11yViolations(page);

  const first = review.getByRole("listitem").filter({ hasText: `Appel fictif ${stamp}` });
  await first.getByRole("button", { name: /^Faite/ }).click();
  await expect(first.getByText("Faite", { exact: true })).toBeVisible();
  await expect.poll(async () => (await status(made.id)).status).toBe("done");

  const second = review.getByRole("listitem").filter({ hasText: `Dossier fictif ${stamp}` });
  await second.getByRole("button", { name: /^Demain/ }).click();
  await expect.poll(async () => (await status(moved.id)).planned).toBe(addDays(TODAY, 1));
  // Une fois la page relue, la tâche reportée n'est plus dans le point d'aujourd'hui.
  await expect(second).toHaveCount(0);
  // Règle coupée : plus de point.
  await pool.query(`UPDATE automation_rules SET enabled = false WHERE id = 'point-de-fin-de-journee'`);
  await page.reload();
  await expect(page.getByRole("region", { name: /^Ta journée :/ })).toHaveCount(0);
  await pool.query(`DELETE FROM automation_rules WHERE id = 'point-de-fin-de-journee'`);
  await pool.end();
});
