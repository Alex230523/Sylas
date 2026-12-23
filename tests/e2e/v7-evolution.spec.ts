import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { recordEncounter } from "../../src/domains/crm/encounters";
import { addLink, addPersonRole } from "../../src/domains/crm/identities";
import { createPerson } from "../../src/domains/crm/people";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 09D (C11) : compétences (noter, confirmer, chercher par une variante) et Évolution
 * (date, lecture, clavier, couche sans date, retour au réseau actuel tel qu'il était). Données fictives.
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
  for (const given of ["Elsa", "Félix", "Gaby"])
    ids[given] = (await createPerson(pool, { givenName: given, familyName: "Époque e2e09", inICloud: false }, "owner")).id;
  await addPersonRole(pool, { personId: ids.Elsa!, typeId: "ami-proche", startedOn: "2015-03-01" }, "owner");
  await addPersonRole(pool, { personId: ids.Félix!, typeId: "collegue", startedOn: "2017-01-01", endedOn: "2018-06-30" }, "owner");
  await addPersonRole(pool, { personId: ids.Gaby!, typeId: "ami" }, "owner");
  await addLink(pool, { from: { personId: ids.Elsa! }, to: { personId: ids.Félix! }, typeId: "ami", startedOn: "2017-09-01" }, "owner");
  await recordEncounter(pool, { personIds: [ids.Félix!], occurredAt: "2016-11-05T12:00:00Z", approximate: true }, "owner");
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM items WHERE id = ANY($1)`, [Object.values(ids)]).catch(() => {});
  await pool
    ?.query(`DELETE FROM crm_encounters e WHERE NOT EXISTS (SELECT 1 FROM crm_encounter_people p WHERE p.encounter_id = e.id)`)
    .catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/${name}.png`, fullPage: true });
};

test("Compétences : noter sur une fiche, confirmer, retrouver par une variante", async () => {
  await page.goto(`/contacts/${ids.Elsa}?onglet=organisations`);
  const panel = page.getByRole("region", { name: /Compétences/ });
  await panel.getByText("Ajouter une compétence").click();
  await panel.getByLabel("Compétence", { exact: true }).fill("Levée de fonds");
  await panel.getByLabel("D'où tu le sais (facultatif)").fill("gala fictif");
  await panel.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(panel).toContainText("renseignée, pas confirmée");
  await panel.getByRole("button", { name: "Confirmer Levée de fonds" }).click();
  await expect(panel).toContainText(/confirmée le \d{4}-/);

  await page.goto("/contacts/competences");
  await page.getByLabel("Compétence cherchée").fill("fundraising");
  await page.getByRole("button", { name: "Chercher", exact: true }).click();
  const results = page.getByRole("region", { name: /Résultats/ });
  await expect(results.getByRole("link", { name: "Elsa Époque e2e09" })).toBeVisible();
  await expect(results).toContainText("gala fictif");
  await expect(results).toContainText("disponibilité inconnue");
  await expectNoA11yViolations(page);
  await capture("v7-competences");
});

test("Évolution : une date passée, le clavier, la lecture, la couche sans date", async () => {
  await page.goto("/contacts/reseau");
  await page.getByLabel("Personne", { exact: true }).fill("Époque");
  await page.getByRole("button", { name: "Zoom avant" }).click();
  await page.getByRole("link", { name: "Évolution", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Évolution du réseau", level: 1 })).toBeVisible();
  const date = page.getByRole("heading", { level: 2 }).first();
  await expect(date).toContainText("Aujourd'hui");
  await page.getByLabel("Personne", { exact: true }).fill("Époque e2e09");
  const image = page.getByRole("img", { name: /Ton réseau en/ });

  await page.getByText(/^2017 · /).click();
  await page.getByRole("button", { name: /Voir le réseau à cette date : Début : .*Félix/ }).click();
  await expect(date).toContainText("septembre 2017");
  await expect(date).toContainText("2 personnes");
  await expect(image.locator("title")).toHaveText(["Elsa Époque e2e09", "Félix Époque e2e09"]);
  await expect(page.getByText("vers le 2016-11-05")).toHaveCount(1);
  await expectNoA11yViolations(page);
  await capture("v7-evolution");

  const slider = page.getByRole("slider", { name: "Date" });
  await slider.press("ArrowLeft");
  await expect(date).toContainText("août 2017");
  await page.getByLabel("Par mois ou par année").selectOption("annee");
  await slider.press("ArrowLeft");
  await expect(date).toContainText("décembre 2016");
  await slider.press("Home");
  await page.getByRole("button", { name: "Lecture" }).click();
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(date).not.toContainText("Aujourd'hui");

  await page.getByLabel(/Montrer ce qui n'a pas de date/).check();
  await expect(page.getByRole("region", { name: "Sans date" })).toContainText("Gaby Époque e2e09 : ami (pour toi)");
  await page.getByRole("button", { name: "Retour à aujourd'hui" }).click();
  await expect(date).toContainText("Aujourd'hui");

  // Sortir : la carte actuelle retrouve son filtre et son zoom.
  await page.getByRole("link", { name: "Quitter" }).click();
  await expect(page.getByRole("heading", { name: "Mon réseau", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Personne", { exact: true })).toHaveValue("Époque");
  await expect(page.getByRole("group", { name: "Carte de ton réseau" })).toHaveAttribute("viewBox", /714/);
});

test("Mode réduit et téléphone : étapes instantanées, rien ne déborde", async () => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/contacts/reseau/evolution");
  const node = page
    .getByRole("img", { name: /Ton réseau en/ })
    .locator("g")
    .first();
  await expect(node).toHaveCSS("transition-duration", "0s");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  // La barre reste basse : elle ne cache pas le réseau, et ses boutons gardent leur nom.
  const bar = page.getByRole("group", { name: "Lecture dans le temps" });
  expect((await bar.boundingBox())!.height).toBeLessThan(130);
  await bar.getByRole("button", { name: "Période précédente" }).click();
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-evolution-mobile.png` });
});
