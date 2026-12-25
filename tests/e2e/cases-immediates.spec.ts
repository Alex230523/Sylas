import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";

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
  await page.getByRole("textbox", { name: "À acheter" }).fill(label);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const row = page.getByRole("region", { name: "À acheter" }).locator("li", { hasText: label });
  await expect(row).toBeVisible();
  await page.waitForLoadState("networkidle");
  const remove = row.getByRole("button").last();
  const hold = await holdPageReads("/courses");
  const written = page.waitForResponse((response) => response.request().method() === "DELETE");
  await remove.click();
  await written;
  // L'écriture est finie, la page relue n'est pas encore là : le bouton ne redevient pas actif dans le vide.
  await expect.poll(() => hold.asked()).toBe(1);
  await expect(remove).toBeDisabled();
  hold.release();
  await expect(row).toHaveCount(0);
  await page.unrouteAll({ behavior: "wait" });
});
