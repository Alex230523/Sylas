import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createPerson } from "../../src/domains/crm/people";
import { createTrip } from "../../src/domains/travel/trips";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 09A (C9) : adresses de la fiche, vue Géographique (une rangée par adresse, filtres,
 * Google Maps sans le nom), carte générale par pays et par ville, contacts d'une destination de voyage.
 * Données fictives ; aucun service de cartes appelé.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let nora = "";
let trip = "";

const address = (label: string, street: string, postalCode: string, city: string) => ({
  label,
  street,
  postalCode,
  city,
  region: null,
  country: "Belgique",
  countryCode: null,
});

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
  nora = (
    await createPerson(
      pool,
      {
        givenName: "Nora",
        familyName: "Carte e2e09",
        addresses: [address("perso", "Rue Fictive 9", "1000", "Bruxelles"), address("travail", "Quai Exemple 4", "9000", "Zorgand")],
        inICloud: false,
      },
      "owner",
    )
  ).id;
  trip = await createTrip(pool, { title: "Escapade e2e09", destination: "Zorgand, Belgique" }, "owner");
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM items WHERE id = ANY($1)`, [[nora, trip]]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("fiche : adresses dans les coordonnées et vue Géographique, Google Maps sans le nom", async () => {
  await page.goto(`/contacts/${nora}`);
  const coordinates = page.getByRole("region", { name: "Coordonnées" });
  await expect(coordinates).toContainText("Rue Fictive 9, 1000 Bruxelles, Belgique");
  const maps = coordinates.getByRole("link", { name: "Ouvrir dans Google Maps : Adresse personnelle" });
  await expect(maps).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=Rue%20Fictive%209/);
  expect(await maps.getAttribute("href")).not.toMatch(/Nora|e2e09/);

  await page.goto(`/contacts/${nora}?fiche=geographique`);
  const rows = page.getByRole("list", { name: "Adresses de la fiche" });
  await expect(rows.getByRole("listitem")).toHaveCount(2);
  await expect(rows).toContainText("Personnelle");
  await expect(rows).toContainText("Professionnelle");
  await expect(rows.getByRole("button", { name: "Copier l'adresse : Personnelle" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("checkbox", { name: "Professionnelles" }).uncheck();
  await expect(rows.getByRole("listitem")).toHaveCount(1);
  await expect(rows).not.toContainText("Zorgand");
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-carte-fiche.png`, fullPage: true });
});

test("modifier la fiche : une adresse s'ajoute depuis le formulaire", async () => {
  await page.goto(`/contacts/${nora}?onglet=details`);
  await page.getByText("Modifier la fiche").click();
  await page.getByRole("button", { name: "Ajouter une adresse postale" }).click();
  await page.getByLabel("Type (adresse 3)").selectOption("autre");
  await page.getByLabel("Ville (adresse 3)").fill("Liège");
  await page.getByLabel("Pays (adresse 3)").fill("Belgique");
  await page.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect
    .poll(async () => (await pool.query(`SELECT addresses FROM crm_people WHERE item_id = $1`, [nora])).rows[0].addresses.length)
    .toBe(3);
});

test("carte générale : par pays puis par ville, filtre personnel / professionnel ; contacts d'un voyage", async () => {
  await page.goto("/contacts/carte");
  await expect(page.getByRole("heading", { name: "Ma carte", level: 1 })).toBeVisible();
  const list = page.getByRole("list", { name: "Contacts par pays et par ville" });
  await list.getByText("Belgique", { exact: true }).click();
  await expect(list.getByRole("link", { name: "Nora Carte e2e09" }).first()).toBeVisible();
  await expect(list).toContainText("Zorgand");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-carte-generale.png`, fullPage: true });

  await page.getByRole("link", { name: "Personnelles" }).click();
  await expect(page).toHaveURL(/filtre=perso/);
  await page.getByRole("list", { name: "Contacts par pays et par ville" }).getByText("Belgique", { exact: true }).click();
  await expect(page.getByRole("list", { name: "Contacts par pays et par ville" })).not.toContainText("Zorgand");

  await page.goto(`/voyages/${trip}`);
  const nearby = page.getByRole("region", { name: /^Contacts sur place/ });
  await expect(nearby.getByRole("link", { name: "Nora Carte e2e09", exact: true })).toBeVisible();
  await expect(nearby).toContainText("Adresse professionnelle à Zorgand (Belgique)");
  await expect(nearby.getByRole("link", { name: "Préparer un message : Nora Carte e2e09" })).toHaveAttribute(
    "href",
    `/messages?contact=${nora}`,
  );
  await expect(nearby).toContainText("rien ne dit qu'ils seront là à ces dates");
  await expectNoA11yViolations(page);
});

test("Ma carte, vue Lieux : villes du volet, fiche d'une ville, Google Maps sans nom, « Voir leurs liens »", async () => {
  const soon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const later = new Date(Date.now() + 33 * 86_400_000).toISOString().slice(0, 10);
  const weekend = await createTrip(
    pool,
    { title: "Week-end e2e09 lieux", destination: "Zorgand, Belgique", startsOn: soon, endsOn: later },
    "owner",
  );
  try {
    await page.goto("/contacts/carte");
    const side = page.getByRole("complementary", { name: "À côté de la carte" });
    await expect(side.getByRole("heading", { name: "Là où tu connais du monde" })).toBeVisible();
    await expect(side).toContainText("Voyage à venir");
    await expect(side.getByRole("link", { name: "Week-end e2e09 lieux" })).toBeVisible();
    await expect(side.getByRole("link", { name: "Nora Carte e2e09" })).toBeVisible();
    await expect(side).toContainText("rien ne dit qu'ils seront là à ces dates");
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/ma-carte-lieux.png` });

    await side
      .getByRole("list", { name: "Villes où tu connais le plus de monde" })
      .getByRole("button", { name: /^Zorgand/ })
      .click();
    const city = side.getByRole("region", { name: "Zorgand" });
    await expect(city).toContainText("Belgique · 1 personne");
    await expect(city.getByRole("list", { name: "Personnes à Zorgand" })).toContainText("travail");
    const maps = city.getByRole("link", { name: /^Ouvrir dans Google Maps/ });
    await expect(maps).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=Zorgand%2C%20Belgique");
    // La ville s'est aussi ouverte dans la liste, pour qui lit sans la carte.
    await expect(
      page.getByRole("list", { name: "Contacts par pays et par ville" }).getByRole("button", { name: /: Zorgand$/ }),
    ).toHaveAttribute("aria-pressed", "true");
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/ma-carte-lieux-ville.png` });

    await city.getByRole("link", { name: "Voir leurs liens" }).click();
    await expect(page).toHaveURL(/\/contacts\/reseau\?ville=BE%7Czorgand$/);
    const answer = page.getByRole("region", { name: "Demander à la carte" }).getByRole("status");
    await expect(answer).toContainText("À Zorgand (Belgique) : 1 personne");
    // Nommée une seule fois, avec sa raison ; pas répétée sous « Hors de la carte ».
    await expect(answer.getByRole("link", { name: "Nora Carte e2e09" })).toHaveCount(1);
    await expect(answer.getByRole("list", { name: "Pourquoi ces personnes" })).toContainText("travail · hors de la carte");
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/ma-carte-lieux-liens.png` });
    await answer.getByRole("link", { name: "Retour à la vue Lieux" }).click();
    await expect(page).toHaveURL(/\/contacts\/carte$/);

    // Une clé inventée n'allume rien et ne casse rien.
    await page.goto("/contacts/reseau?ville=XX%7Cnulle-part");
    await expect(page.getByRole("heading", { name: "Ma carte", level: 1 })).toBeVisible();
    await expect(page.getByRole("region", { name: "Demander à la carte" }).getByRole("status")).toHaveCount(0);
  } finally {
    await pool.query(`DELETE FROM items WHERE id = $1`, [weekend]).catch(() => {});
  }
});
