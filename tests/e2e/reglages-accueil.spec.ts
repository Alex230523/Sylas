import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/** L'accueil des Réglages (01/01/2027) : sept groupes, une recherche sur place, chaque page toujours atteignable. */
test.describe.configure({ mode: "serial" });

let page: Page;
const folder = process.env.SYLAS_E2E_CAPTURES;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1280, height: 900 },
  });
  page = await context.newPage();
});

test.afterAll(async () => {
  await page?.context().close();
});

test("réglages : sept groupes, la recherche filtre, une ligne mène à sa page", async () => {
  await page.goto("/reglages");
  await expect(page.getByRole("heading", { name: "Réglages", level: 1 })).toBeVisible();
  const groups = ["Moi", "Comptes et services", "IA et agents", "Modules", "Raccourcis et appareils", "Partage", "Données et système"];
  for (const name of groups) await expect(page.getByRole("region", { name: new RegExp(`^${name}`) })).toBeVisible();
  // Un service jamais branché le dit sur sa ligne.
  await expect(page.getByRole("main").getByRole("link", { name: /^Photos et carte/ })).toContainText("Pas branché");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-accueil.png`, fullPage: true });

  const search = page.getByRole("searchbox", { name: "Chercher un réglage" });
  const main = page.getByRole("main");
  await search.fill("strava");
  await expect(main.getByRole("link", { name: /^Sport/ })).toBeVisible();
  await expect(main.getByText("1 réglage trouvé")).toBeVisible();
  await expect(main.getByRole("link", { name: /^Mails/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^Moi/ })).toHaveCount(0);
  await search.fill("securite");
  await expect(main.getByRole("link", { name: /^Sécurité/ })).toBeVisible();
  await search.fill("zzz introuvable");
  await expect(page.getByText("Aucun réglage ne correspond à « zzz introuvable ».")).toBeVisible();
  await search.fill("");
  await expect(page.getByRole("region", { name: /^Moi/ })).toBeVisible();

  await main.getByRole("link", { name: /^Raccourcis iOS/ }).click();
  await expect(page.getByRole("heading", { name: "Raccourcis iOS", level: 1 })).toBeVisible();

  // Le fil commun d'une page de réglage : retour, groupe, et l'écran qu'elle règle.
  const trail = page.getByRole("navigation", { name: "Fil des réglages" });
  await expect(trail.getByRole("link", { name: "Réglages" })).toBeVisible();
  await expect(trail).toContainText("Raccourcis et appareils");
  await page.goto("/reglages/mails");
  await expect(trail.getByRole("link", { name: "Ouvrir Mails" })).toHaveAttribute("href", "/mails");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-fil.png` });
  await trail.getByRole("link", { name: "Réglages" }).click();
  await expect(page.getByRole("heading", { name: "Réglages", level: 1 })).toBeVisible();
  await expect(trail).toHaveCount(0);

  // De retour : la page ouverte est proposée en tête, et les lignes sans connecteur disent aussi leur état.
  await page.goto("/reglages");
  const recent = page.getByRole("navigation", { name: "Ouverts récemment" });
  await expect(recent.getByRole("link", { name: "Raccourcis iOS" })).toBeVisible();
  await expect(main.getByRole("link", { name: /^Budget/ })).toContainText("ce mois");
  await expect(main.getByRole("link", { name: /^Modules/ })).toContainText("allumés");
  await expect(main.getByRole("link", { name: /^Liens de la wishlist/ })).toContainText(/lien/i);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/reglages-etats.png`, fullPage: true });
});
