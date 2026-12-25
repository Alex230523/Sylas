import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Audit de vitesse du 25/12/2026 : revenir sur une page qu'on vient de quitter ne redemande rien au
 * serveur (staleTimes, next.config.ts), sans jamais montrer une donnée périmée après une écriture.
 */
test.describe.configure({ mode: "serial" });

const TAG = `Réaction ${Date.now()}`;
let page: Page;
const menu = (name: string) => page.locator("aside.side").getByRole("link", { name, exact: true }).first();
/** Les demandes de contenu d'une page (pas les préparations faites à l'avance). */
const isPageFetch = (url: string, headers: Record<string, string>, path: string) =>
  new URL(url).pathname === path && headers["rsc"] === "1" && !headers["next-router-prefetch"] && !headers["next-router-segment-prefetch"];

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

test("revenir sur une page vue à l'instant ne redemande rien au serveur", async () => {
  await page.goto("/courses");
  await page.waitForLoadState("networkidle");
  await menu("Tâches").click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Tâches|Aujourd'hui|À faire/);
  await menu("Agenda").click();
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeVisible();
  let again = 0;
  page.on("request", (request) => {
    if (isPageFetch(request.url(), request.headers(), "/taches")) again += 1;
  });
  await menu("Tâches").click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/taches`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(400);
  expect(again).toBe(0);
});

test("après une écriture, une page déjà vue montre la donnée à jour", async () => {
  const add = async (label: string) => {
    await page.getByRole("textbox", { name: "À acheter" }).fill(label);
    await page.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(page.getByRole("region", { name: "À acheter" }).getByText(label, { exact: true }).first()).toBeVisible();
  };
  await page.goto("/courses");
  await add(`${TAG} un`);
  // Le mode magasin est vu une première fois (il est gardé trente secondes)…
  await page.getByRole("link", { name: "Mode magasin" }).click();
  await expect(page).toHaveURL(/magasin=1/);
  await expect(page.getByText(`${TAG} un`, { exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Quitter le mode magasin" }).click();
  await expect(page).toHaveURL(`${E2E_BASE_URL}/courses`);
  // … puis un article est ajouté sur la liste.
  await add(`${TAG} deux`);
  // Rouvert dans les trente secondes, le mode magasin le montre.
  await page.getByRole("link", { name: "Mode magasin" }).click();
  await expect(page).toHaveURL(/magasin=1/);
  await expect(page.getByText(`${TAG} deux`, { exact: true }).first()).toBeVisible();
});
