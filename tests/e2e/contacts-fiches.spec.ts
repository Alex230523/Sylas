import { expect, test, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { getPerson } from "../../src/domains/crm/people";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Contacts, demande d'Alex du 2 janvier 2027 : surnom à côté du nom, étoile cliquable et favoris devant, « Fusionner
 * avec… » et la fiche complète avant de valider, liens sans projet ni précision, groupes, rangement à plusieurs.
 * Personnes fictives (example.test).
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: Record<string, string> = {};
const owner = { kind: "owner" } as const;
const act = <T>(name: Parameters<typeof runAction>[2], input: unknown) => runAction(pool, owner, name, input as never) as Promise<T>;
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/contacts-fiches-${name}.png`, fullPage: true });
};
const card = (name: string) => page.locator(".person-card").filter({ hasText: name });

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
  const create = async (key: string, input: Record<string, unknown>) => {
    ids[key] = (await act<{ id: string }>("crm.person.create", { inICloud: false, tags: ["fiches-e2e"], ...input })).id;
  };
  await create("nico", {
    givenName: "Nicolas",
    familyName: "Fichefictif",
    jobTitle: "Coach",
    phones: [{ label: "mobile", value: "+32 470 00 00 01" }],
    emails: [{ label: null, value: "nicolas.fiche@example.test" }],
  });
  await create("double", {
    givenName: "Nicolas",
    familyName: "Fichedouble",
    jobTitle: "Entraîneur adjoint",
    emails: [{ label: null, value: "nico.fiche@example.test" }],
    addresses: [
      {
        label: "home",
        street: "Rue Exemple 12",
        postalCode: "1000",
        city: "Bruxelles",
        region: null,
        country: "Belgique",
        countryCode: "BE",
      },
    ],
  });
  await create("sam", { givenName: "Sam", familyName: "Fichexemple" });
  await create("thea", { givenName: "Théa", familyName: "Fichevirtuelle" });
});

test.afterAll(async () => {
  await pool.query(`DELETE FROM crm_lists WHERE name IN ('Potes de la fiche', 'Voisins de la fiche')`);
  await pool.query(`DELETE FROM items WHERE id = ANY($1::uuid[])`, [Object.values(ids)]);
  await pool.end();
  await page.context().close();
});

test("le surnom se note dans la fiche, se voit à côté du nom et se cherche", async () => {
  await page.goto(`/contacts/${ids.nico}?onglet=details#modifier`);
  const form = page.locator("#modifier");
  await form.getByText("Modifier la fiche").click();
  await form.getByLabel("Surnom (facultatif, dans SYLAS seulement)").fill("Nicofiche");
  await form.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Nicolas Fichefictif « Nicofiche »");

  await page.goto("/contacts?q=nicofiche");
  await expect(card("Nicolas Fichefictif")).toContainText("« Nicofiche »");
  await capture("surnom");
  await expect(page.locator(".person-card")).toHaveCount(1);
});

test("l'étoile se met d'un appui dans la liste, et met la personne devant", async () => {
  await page.goto("/contacts?etiquette=fiches-e2e");
  const names = () => page.locator(".person-card .person-card-link").allTextContents();
  expect((await names())[0]).toBe("Nicolas Fichedouble");
  await card("Théa Fichevirtuelle").getByRole("button", { name: "Mettre en favori : Théa Fichevirtuelle" }).click();
  await expect(card("Théa Fichevirtuelle").getByRole("button", { name: "Retirer des favoris : Théa Fichevirtuelle" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(async () => (await names())[0]).toBe("Théa Fichevirtuelle");
  await expectNoA11yViolations(page);
});

test("plusieurs personnes cochées : une étoile, un nouveau groupe", async () => {
  await page.goto("/contacts?etiquette=fiches-e2e");
  await page.getByRole("checkbox", { name: "Sélectionner Sam Fichexemple" }).click();
  await page.getByRole("checkbox", { name: "Sélectionner Nicolas Fichefictif" }).click();
  const bar = page.getByRole("region", { name: "Sélection" });
  // Deux personnes : la fusion se propose aussi.
  await expect(bar.getByRole("link", { name: "Fusionner ces deux fiches" })).toBeVisible();
  await capture("selection");
  await bar.getByRole("button", { name: "Mettre une étoile" }).click();
  await expect(card("Sam Fichexemple").getByRole("button", { name: /^Retirer des favoris/ })).toBeVisible();

  await bar.getByRole("button", { name: "Ranger dans un groupe" }).click();
  const dialog = page.getByRole("dialog", { name: "Ranger dans un groupe" });
  const existing = dialog.getByLabel("Groupe", { exact: true });
  if (await existing.count()) await existing.selectOption({ label: "Nouveau groupe…" });
  await dialog.getByLabel("Nom du nouveau groupe").fill("Potes de la fiche");
  await dialog.getByRole("button", { name: "Ranger" }).click();
  await expect(dialog).toBeHidden();
  await page.goto(`/contacts/${ids.sam}`);
  await expect(page.locator(".person-header").getByRole("link", { name: "Potes de la fiche" })).toBeVisible();
});

test("liens et groupes : plusieurs liens, un projet sans précision, un groupe créé sur place", async () => {
  await page.goto(`/contacts/${ids.nico}`);
  await page.getByRole("button", { name: "Liens et groupes" }).click();
  const dialog = page.getByRole("dialog", { name: "Liens et groupes" });
  await dialog.getByRole("button", { name: "Amis" }).click();
  await expect(dialog.getByRole("button", { name: "✓ Amis" })).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Connaissances" }).click();
  await expect(dialog.getByRole("button", { name: "✓ Connaissances" })).toHaveAttribute("aria-pressed", "true");
  // Déjà rangé par la sélection : le groupe est coché ; un autre se crée ici.
  await expect(dialog.getByRole("button", { name: "✓ Potes de la fiche" })).toBeVisible();
  await dialog.getByRole("button", { name: "+ Nouveau groupe" }).click();
  await dialog.getByLabel("Nom du groupe").fill("Voisins de la fiche");
  await dialog.getByRole("button", { name: "Créer et y ranger" }).click();
  await expect(dialog.getByRole("button", { name: "✓ Voisins de la fiche" })).toBeVisible();

  // Un projet suffit : « Précision » reste sur « Aucune ».
  const project = dialog.getByRole("form", { name: "Relier à un projet" });
  await project.getByLabel("Projet").selectOption({ label: "Tigerstorm" });
  await expect(project.getByLabel("Précision (facultatif)")).toHaveValue("");
  await project.getByRole("button", { name: "Relier" }).click();
  await expect(dialog.getByRole("list", { name: "Projets de la personne" })).toContainText("Tigerstorm");
  await capture("liens");
  await expectNoA11yViolations(page);

  // Un lien posé par erreur se retire, sans laisser de trace.
  await dialog.getByRole("button", { name: "✓ Connaissances" }).click();
  await expect(dialog.getByRole("button", { name: "Connaissances" })).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  const header = page.locator(".person-header");
  await expect(header).toContainText("Tigerstorm");
  await expect(header.getByRole("link", { name: "Voisins de la fiche" })).toBeVisible();
  await expect(header).not.toContainText("Connaissance");
  await capture("fiche");
});

test("« Fusionner avec… » : la fiche complète se voit avant de valider, et l'adresse suit", async () => {
  await page.goto(`/contacts/${ids.nico}`);
  await page.getByRole("button", { name: "Fusionner avec…" }).click();
  const picker = page.getByRole("dialog", { name: "Fusionner avec une autre fiche" });
  await picker.getByLabel("L'autre fiche de la même personne").fill("Fichedouble");
  await picker
    .getByRole("list", { name: /^Résultats/ })
    .getByRole("button")
    .first()
    .click();
  await picker.getByRole("button", { name: "Comparer les deux fiches" }).click();
  await expect(page).toHaveURL(new RegExp(`/contacts/doublons\\?a=${ids.nico}&b=${ids.double}`));

  const form = page.getByRole("form", { name: "Fusionner les deux fiches" });
  const preview = form.getByRole("region", { name: "La fiche complète" });
  // Ce qui manque d'un côté vient de l'autre ; les mails s'additionnent.
  await expect(preview).toContainText("Rue Exemple 12");
  await expect(preview).toContainText("nicolas.fiche@example.test");
  await expect(preview).toContainText("nico.fiche@example.test");
  await expect(preview).toContainText("+32 470 00 00 01");
  // Un vrai désaccord se tranche, ou se réécrit.
  const job = form.getByRole("group", { name: "Désaccord : Fonction" });
  await job.getByLabel("Écrire autre chose").check();
  await job.getByLabel("Fonction à garder").fill("Coach principal");
  await expect(preview).toContainText("Coach principal");
  await expect(preview).toContainText("Écrit par toi");
  await form.getByRole("group", { name: "Désaccord : Nom" }).getByLabel("Fichefictif").check();
  await capture("fusion");
  await expectNoA11yViolations(page);

  page.once("dialog", (dialog) => void dialog.accept());
  await form.getByRole("button", { name: "Fusionner" }).click();
  await expect(page).toHaveURL(new RegExp(`/contacts/${ids.nico}$`));
  const merged = (await getPerson(pool, ids.nico!))!;
  expect(merged).toMatchObject({ familyName: "Fichefictif", jobTitle: "Coach principal" });
  expect(merged.addresses.map((a) => a.city)).toEqual(["Bruxelles"]);
  expect(merged.emails).toHaveLength(2);
});
