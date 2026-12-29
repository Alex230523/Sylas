import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Calisthénie (29/12/2026) : un onglet de Sport à part, ni course ni salle — les figures et leurs étapes, leur
 * avancement, le conseil de la semaine (règles locales) et la planification d'une séance de calisthénie.
 */
test.describe.configure({ mode: "serial" });

let page: Page;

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
  await page.context().close();
});

test("l'onglet Calisthénie existe dans Sport et s'ouvre sans figure", async () => {
  await page.goto("/sport");
  const tabs = page.getByRole("navigation", { name: "Sport" });
  await tabs.getByRole("link", { name: "Calisthénie" }).click();
  await expect(page).toHaveURL(/\/sport\/calisthenie$/);
  await expect(page.getByRole("heading", { level: 1, name: "Calisthénie" })).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
  await expect(page.getByText("Aucune figure suivie : ajoute celles que tu travailles, avec leurs étapes.")).toBeVisible();
  await expect(page.getByText("Aucun objectif de calisthénie en cours.")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("une figure ajoutée ici se suit étape par étape, et le conseil la met en avant", async () => {
  const figures = page.getByRole("region", { name: /Figures et étapes/ });
  // Le formulaire est déjà déplié tant qu'aucune figure n'existe : on ne l'ouvre que s'il est fermé.
  const add = figures.locator("details", { has: page.locator("summary", { hasText: "Ajouter une compétence" }) });
  if (!(await add.evaluate((d) => (d as HTMLDetailsElement).open))) await add.locator("summary").click();
  await figures.getByLabel("Compétence", { exact: true }).fill("Planche e2e");
  await figures.getByLabel("Étapes, de la plus facile à la plus dure (une par ligne)").fill("Lean\nTuck\nStraddle");
  await figures.getByRole("button", { name: "Ajouter la compétence" }).click();

  const progress = page.getByRole("region", { name: /Avancement/ });
  await expect(progress.getByRole("img", { name: "Planche e2e : 0 étapes sur 3" })).toBeVisible();
  await expect(progress.getByText("Prochaine étape : Lean")).toBeVisible();
  const advice = page.getByRole("region", { name: /Conseil de la semaine/ });
  await expect(advice.getByText("Accent sur Planche e2e : aucune étape franchie pour l'instant.")).toBeVisible();
  await expect(advice.getByText("Aucune séance de calisthénie enregistrée : commence par l'étape que tu maîtrises déjà.")).toBeVisible();

  await figures.getByRole("button", { name: "« Lean » maîtrisé (Planche e2e)" }).click();
  await expect(progress.getByRole("img", { name: "Planche e2e : 1 étapes sur 3" })).toBeVisible();
  await expect(progress.getByText("Prochaine étape : Tuck")).toBeVisible();
  await expect(advice.getByRole("list", { name: "Contenu proposé pour la séance" })).toContainText("Planche e2e");
  await expectNoA11yViolations(page);
});

test("« Planifier » ouvre le formulaire sur la section Calisthénie", async () => {
  await page
    .getByRole("region", { name: /Conseil de la semaine/ })
    .getByRole("link", { name: "Planifier" })
    .click();
  await expect(page).toHaveURL(/\/sport\/planifier\?section=calisthenie$/);
  await expect(page.getByRole("heading", { level: 1, name: "Planifier une séance" })).toBeVisible();
  await expect(page.getByText("Calisthénie libre")).toBeVisible();
});

test("la Salle ne mélange plus les figures de calisthénie", async () => {
  await page.goto("/sport/salle");
  await expect(page.getByRole("heading", { level: 1, name: "Salle" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Compétences/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: /Rotation/ })).toBeVisible();
});
