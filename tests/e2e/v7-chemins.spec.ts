import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addLink, addPersonRole } from "../../src/domains/crm/identities";
import { createPerson } from "../../src/domains/crm/people";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { openOnly } from "./fenetres";

/**
 * Communication V7, étape 09C (C11) : « Qui connaît qui » (choisir, chemins, trajet mis en avant, demande de
 * présentation au clic seulement, « Aucun chemin connu ») et l'arbre (déclarer un proche sans fiche, terminer une union,
 * naviguer, retirer). Données fictives.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: Record<string, string> = {};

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
  for (const given of ["Alba", "Boris", "Carla", "Diego"])
    ids[given] = (await createPerson(pool, { givenName: given, familyName: "Chemin e2e09", inICloud: false }, "owner")).id;
  await addPersonRole(pool, { personId: ids.Alba!, typeId: "ami-proche" }, "owner");
  await addLink(pool, { from: { personId: ids.Alba! }, to: { personId: ids.Boris! }, typeId: "ami", startedOn: "2019-04-01" }, "owner");
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM crm_mentions WHERE label = 'Mamie e2e09'`).catch(() => {});
  await pool?.query(`DELETE FROM items WHERE id = ANY($1)`, [Object.values(ids)]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/${name}.png`, fullPage: true });
};

test("Qui connaît qui : un chemin par une connaissance, une demande préparée au clic, puis aucun chemin", async () => {
  await page.goto("/contacts/reseau");
  await page.getByRole("navigation", { name: "Autour de la carte" }).getByRole("link", { name: "Qui connaît qui" }).click();
  await expect(page.getByRole("heading", { name: "Qui connaît qui", level: 1 })).toBeVisible();
  await page.getByLabel("Arrivée").fill("boris chemin");
  await page.getByRole("button", { name: "Choisir Boris Chemin e2e09" }).click();
  await page.getByRole("button", { name: "Chercher", exact: true }).click();
  const paths = page.getByRole("region", { name: /Toi → Boris Chemin e2e09/ });
  await expect(paths).toContainText("2 étapes · par des personnes qui se connaissent");
  await expect(paths).toContainText("depuis 2019-04-01");
  await expect(paths.getByRole("textbox")).toHaveCount(0);
  await paths.getByRole("button", { name: /Préparer une demande de présentation/ }).click();
  await expect(paths.getByLabel(/Demande à Alba Chemin e2e09/)).toHaveValue(/Bonjour Alba,[\s\S]*Boris Chemin e2e09/);
  await expect(paths.locator("[data-active]")).toHaveCount(1);
  await expectNoA11yViolations(page);
  await capture("v7-chemins");

  await page.goto(`/contacts/reseau/chemins?de=moi&vers=${ids.Diego}`);
  await expect(page.getByText("Aucun chemin connu.")).toBeVisible();
});

test("Arbre : un proche sans fiche, une union terminée, la navigation et un retrait", async () => {
  await page.goto(`/contacts/${ids.Carla}?fiche=relationnelle`);
  await page.getByRole("link", { name: "Arbre généalogique" }).click();
  await expect(page.getByText("Aucun lien de famille déclaré pour Carla Chemin e2e09.")).toBeVisible();
  await openOnly(page, "Ajouter un proche");
  const form = page.getByRole("form", { name: "Déclarer un lien" });
  await form.getByLabel("Qui ?").fill("Mamie e2e09");
  await form.getByLabel("Est, pour Carla Chemin e2e09").selectOption({ label: "Parent" });
  await form.getByRole("button", { name: "Déclarer le lien" }).click();
  const tree = page.getByRole("region", { name: "Arbre de Carla Chemin e2e09" });
  await expect(tree.getByRole("link", { name: /Mamie e2e09/ })).toContainText("sans fiche");

  await openOnly(page, "Ajouter un proche");
  await form.getByLabel("Qui ?").fill("diego chemin");
  await form.getByRole("button", { name: "Choisir Diego Chemin e2e09" }).click();
  await form.getByLabel("Est, pour Carla Chemin e2e09").selectOption({ label: "Partenaire" });
  await form.getByRole("button", { name: "Déclarer le lien" }).click();
  await expect(tree.getByRole("link", { name: /Diego/ })).toBeVisible();
  const union = page.getByRole("listitem").filter({ hasText: "union actuelle" });
  await union.getByRole("button", { name: /Terminer/ }).click();
  await union.getByLabel("Terminé le").fill("2024-02-01");
  await union.getByRole("button", { name: "Confirmer" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "union passée" })).toContainText("jusqu'au 2024-02-01");
  await expectNoA11yViolations(page);
  await capture("v7-arbre");

  await tree.getByRole("link", { name: /Mamie e2e09/ }).click();
  await expect(page.getByRole("heading", { name: "Arbre généalogique : Mamie e2e09" })).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: "est parent de Carla" });
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: /Retirer/ }).click();
  await expect(page.getByText("Aucun lien de famille déclaré pour Mamie e2e09.")).toBeVisible();
});

test("Sur téléphone, l'arbre défile dans son cadre sans élargir la page", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/contacts/arbre/${ids.Carla}`);
  await expect(page.getByRole("region", { name: "Arbre de Carla Chemin e2e09" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await capture("v7-arbre-mobile");
});
