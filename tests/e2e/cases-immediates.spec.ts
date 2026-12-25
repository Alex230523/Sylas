import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Audit de vitesse du 25/12/2026 : cocher une tâche ou une habitude se voit tout de suite, sans attendre
 * l'écriture puis la relecture de la page. Un refus du serveur remet la case comme elle était, avec le message.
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
  expect(writes).toBe(1);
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
