import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Après une mise à jour de SYLAS, une page déjà ouverte demande des morceaux de code qui n'existent plus.
 * Avant : une fenêtre rouge « recharge la page » à chaque déploiement. Maintenant : la page se recharge
 * seule, vers le lien cliqué ; pendant une saisie, un avis calme et rien n'est perdu.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
const stale = (p: Page) =>
  p.evaluate(() =>
    window.dispatchEvent(
      new PromiseRejectionEvent("unhandledrejection", {
        reason: Object.assign(new Error("Failed to load chunk /_next/static/chunks/ancien.js"), { name: "ChunkLoadError" }),
        promise: Promise.resolve(),
      }),
    ),
  );

/**
 * Le filet n'écoute qu'une fois la page prise en main par React : une erreur envoyée juste après le chargement,
 * avant ce moment, tombait dans le vide (échec vu une fois sur la suite complète, machine chargée).
 */
const ready = (p: Page) =>
  p.waitForFunction(() => {
    const side = document.querySelector("aside.side");
    return !!side && Object.keys(side).some((key) => key.startsWith("__reactFiber"));
  });

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
    // Le test coupe des fichiers de code : servis par le service worker, ils échapperaient à l'interception.
    serviceWorkers: "block",
  });
  page = await context.newPage();
});

test.afterAll(async () => {
  await page?.context().close();
});

test("un lien cliqué sur du code périmé mène quand même à sa page, sans fenêtre d'erreur", async () => {
  await page.goto("/taches");
  await page.waitForLoadState("networkidle");
  // Les morceaux de code de la page suivante ont disparu (nouvelle version déployée) : le premier échoue.
  let missing = true;
  let failed = 0;
  await page.context().route(/\/_next\/static\/chunks\//, (route) => {
    if (!missing) return route.continue();
    failed += 1;
    missing = false;
    return route.abort();
  });
  await page.getByRole("link", { name: "Agenda", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Agenda", level: 1 })).toBeVisible({ timeout: 15_000 });
  await expect(page).toHaveURL(`${E2E_BASE_URL}/agenda`);
  await expect(page.locator(".error-toast")).toHaveCount(0);
  await page.context().unroute(/\/_next\/static\/chunks\//);
  // Le test n'a de sens que si un morceau a vraiment manqué.
  expect(failed).toBe(1);
});

test("sans lien cliqué, la page se recharge seule, une fois ; ensuite un avis, pas une alerte", async () => {
  await page.goto("/courses");
  await ready(page);
  await page.evaluate(() => window.sessionStorage.clear());
  const reloaded = page.waitForEvent("load");
  await stale(page);
  await reloaded;
  await ready(page);
  await expect(page.getByRole("heading", { name: "Liste de courses", level: 1 })).toBeVisible();
  // Tout de suite après : pas de boucle de rechargements. Un avis calme, avec le bouton.
  await stale(page);
  const notice = page.locator(".error-toast");
  await expect(notice).toContainText("SYLAS a été mis à jour");
  await expect(notice).toHaveAttribute("role", "status");
  await expect(notice).toHaveAttribute("data-kind", "info");
  await notice.getByRole("button", { name: "Fermer" }).click();
  await expect(notice).toHaveCount(0);
});

test("pendant une saisie, rien n'est rechargé : la saisie reste", async () => {
  await page.goto("/courses");
  await ready(page);
  await page.evaluate(() => window.sessionStorage.clear());
  const field = page.getByRole("textbox", { name: "À acheter" });
  await field.fill("Pain (saisie en cours)");
  await stale(page);
  const notice = page.locator(".error-toast");
  await expect(notice).toContainText("Termine ce que tu écris");
  await expect(field).toHaveValue("Pain (saisie en cours)");
  await notice.getByRole("button", { name: "Fermer" }).click();
});

test("un avis du navigateur sans conséquence n'ouvre rien ; une coupure de réseau n'est pas rouge", async () => {
  await page.goto("/courses");
  await ready(page);
  await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent("error", { message: "ResizeObserver loop completed with undelivered notifications." }));
    window.dispatchEvent(new ErrorEvent("error", { message: "Script error." }));
  });
  await page.waitForTimeout(300);
  await expect(page.locator(".error-toast")).toHaveCount(0);
  await page.evaluate(() =>
    window.dispatchEvent(
      new PromiseRejectionEvent("unhandledrejection", { reason: new TypeError("Failed to fetch"), promise: Promise.resolve() }),
    ),
  );
  const notice = page.locator(".error-toast");
  await expect(notice).toContainText("La connexion à SYLAS a coupé un instant");
  await expect(notice).toHaveAttribute("data-kind", "warning");
  await notice.getByRole("button", { name: "Fermer" }).click();
  // Une vraie erreur reste une alerte, avec son détail.
  await page.evaluate(() =>
    window.dispatchEvent(
      new PromiseRejectionEvent("unhandledrejection", { reason: new Error("panne fictive"), promise: Promise.resolve() }),
    ),
  );
  await expect(notice).toContainText("Quelque chose n'a pas marché (panne fictive)");
  await expect(notice).toHaveAttribute("role", "alert");
});
