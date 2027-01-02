import { expect, test, type Page } from "@playwright/test";
import { createPerson } from "../../src/domains/crm/people";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Profil d'une organisation par type (demande d'Alex du 2 janvier 2027) : créer un club adverse, remplir ses
 * champs, lui donner un coach, puis changer de type sans rien perdre. Club et personne fictifs.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let samId = "";
const CLUB = "Les Étoiles E2E-types";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/organisations-types-${name}.png`, fullPage: true });
};
const dialog = (name: string) => page.getByRole("dialog", { name });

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
  samId = (await createPerson(pool, { givenName: "Sam", familyName: "Coach-E2E-types", inICloud: false }, "owner")).id;
});

test.afterAll(async () => {
  // Les autres parcours comptent les contacts et les organisations : on ne leur laisse rien.
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = $1 OR (kind = 'organization' AND title = $2)`, [samId, CLUB]);
  await pool?.end();
  await page?.context().close();
});

test("créer un club adverse : la page propose son profil", async () => {
  await page.goto("/contacts/organisations");
  await page.getByRole("button", { name: "Créer une organisation" }).click();
  const create = dialog("Créer une organisation");
  await create.getByLabel("Nouvelle organisation").fill(CLUB);
  await create.getByLabel("Type (facultatif)").selectOption({ label: "Club adverse" });
  await create.getByRole("button", { name: "Créer" }).click();
  await expect(page.getByRole("heading", { level: 1, name: CLUB })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Profil · Club adverse" })).toBeVisible();
  await expect(page.locator("#profil")).toContainText("Aucun champ rempli");
  await expect(page.locator("#profil")).toContainText("Les personnes du club");
});

test("remplir les champs du club : division, salle, prochain match", async () => {
  await page.getByRole("button", { name: "Modifier le profil" }).click();
  const form = dialog("Profil de l'organisation");
  await form.getByLabel("Division").fill("Division 1");
  await form.getByLabel("Salle").fill("Hall Exemple, Namur");
  await form.getByLabel("Matchs : prochain").fill("Samedi 16 janvier, 14 h, à domicile");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  const profile = page.locator("#profil");
  await expect(profile.getByText("Hall Exemple, Namur")).toBeVisible();
  await expect(profile.getByText("Samedi 16 janvier, 14 h, à domicile")).toBeVisible();
  // Un champ laissé vide ne s'affiche pas.
  await expect(profile.getByText("Couleurs")).toHaveCount(0);
  await capture("1-club");
  await expectNoA11yViolations(page);
});

test("donner un coach au club, puis le retirer", async () => {
  await page.getByRole("button", { name: "Ajouter une personne" }).click();
  const form = dialog("Les personnes du club");
  await form.getByRole("textbox", { name: "Personne" }).fill("Coach-E2E");
  await form.getByRole("button", { name: /Choisir Sam Coach-E2E-types/ }).click();
  await form.getByRole("combobox", { name: "Rôle" }).fill("Coach");
  await capture("2-personne");
  await form.getByRole("button", { name: "Ajouter" }).click();
  const profile = page.locator("#profil");
  await expect(profile.getByRole("link", { name: "Sam Coach-E2E-types" })).toBeVisible();
  await expect(profile).toContainText("Coach ·");
  // La fiche de Sam montre le club dans son parcours, sans qu'on ait touché à sa fiche.
  const stored = await pool.query(`SELECT role FROM crm_affiliations WHERE person_item_id = $1 AND status = 'current'`, [samId]);
  expect(stored.rows).toEqual([{ role: "Coach" }]);
  await profile.getByRole("button", { name: /Retirer le rôle de Sam/ }).click();
  await expect(profile.getByRole("link", { name: "Sam Coach-E2E-types" })).toHaveCount(0);
  await expect(profile).toContainText("Personne pour l'instant.");
});

test("changer de type ne perd rien : sponsor, puis retour au club", async () => {
  await page.getByRole("button", { name: "Modifier le profil" }).click();
  let form = dialog("Profil de l'organisation");
  await form.getByLabel("Type d'organisation").selectOption({ label: "Sponsor" });
  await expect(form.getByLabel("Division")).toHaveCount(0);
  await form.getByLabel("Période").fill("Saison fictive");
  await capture("3-sponsor");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("heading", { name: "Profil · Sponsor" })).toBeVisible();
  await expect(page.locator("#profil")).not.toContainText("Division 1");
  await page.getByRole("button", { name: "Modifier le profil" }).click();
  form = dialog("Profil de l'organisation");
  await form.getByLabel("Type d'organisation").selectOption({ label: "Club adverse" });
  await expect(form.getByLabel("Division")).toHaveValue("Division 1");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("#profil").getByText("Division 1")).toBeVisible();
});

test("la liste des organisations montre le type", async () => {
  await page.goto("/contacts/organisations?vue=toutes");
  await expect(page.getByRole("listitem").filter({ hasText: CLUB })).toContainText("Club adverse");
  await capture("4-liste");
});
