import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 04A : l'annuaire des contacts (C3), la fiche à trois vues (C4) et les organisations
 * suivies (C7), avec des personnes fictives (domaines example.test). Tout ce qui est créé est archivé à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const people: Record<string, string> = {};
const tag = "annuaire-e2e";
let organizationId = "";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
    acceptDownloads: true,
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  const create = async (key: string, input: Record<string, unknown>) => {
    people[key] = (
      (await runAction(pool, { kind: "owner" }, "crm.person.create", { inICloud: false, tags: [tag], ...input })) as { id: string }
    ).id;
  };
  await create("ines", {
    givenName: "Inès",
    familyName: "Annuaire-Essai",
    organization: "Fondation Essai (e2e)",
    jobTitle: "Coordinatrice",
    emails: [{ label: "travail", value: "ines@example.test" }],
    phones: [{ label: "mobile", value: "+32 470 55 66 77" }],
  });
  await create("paul", { givenName: "Paul", familyName: "Annuaire-Essai", emails: [{ label: null, value: "paul@example.test" }] });
  await create("sans", { givenName: "Sans", familyName: "Coordonnées-Essai" });
  organizationId = (
    await pool.query<{ id: string }>(
      `SELECT o.item_id AS id FROM crm_organizations o JOIN items i ON i.id = o.item_id WHERE i.title = 'Fondation Essai (e2e)'`,
    )
  ).rows[0]!.id;
});

test.afterAll(async () => {
  for (const id of Object.values(people)) await pool?.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [id]);
  await pool?.query(`DELETE FROM crm_lists WHERE name LIKE '%(e2e)'`);
  await pool?.query(`DELETE FROM crm_organization_projects WHERE organization_item_id = $1`, [organizationId]);
  await pool?.query(`DELETE FROM crm_directory_settings`);
  await pool?.end();
  await page?.context().close();
});

const grid = () => page.getByRole("list", { name: "Personnes" });
const card = (name: string) =>
  grid()
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name, exact: true }) });

test("premier accès : toutes les personnes en grille, recherche tolérante, filtres actifs et remise à zéro", async () => {
  await page.goto(`/contacts?etiquette=${tag}`);
  await expect(page.getByRole("heading", { name: "Contacts", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: /Tous · 3 personnes/ })).toBeVisible();
  // La carte : nom, fonction et organisation, deux étiquettes au plus, coordonnée principale ; pas de ligne vide.
  await expect(card("Inès Annuaire-Essai")).toContainText("Coordinatrice · Fondation Essai (e2e)");
  await expect(card("Inès Annuaire-Essai")).toContainText("ines@example.test");
  await expect(card("Sans Coordonnées-Essai").locator(".person-card-body p")).toHaveCount(0);
  await expectNoA11yViolations(page);

  // Un numéro, quelle que soit son écriture ; l'accent ne compte pas.
  await page.getByLabel(/^Rechercher/).fill("0470 556 677");
  await page.getByRole("button", { name: "Rechercher", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: /· 1 personne$/ })).toBeVisible();
  await page.getByLabel(/^Rechercher/).fill("ines annuaire");
  await page.getByRole("button", { name: "Rechercher", exact: true }).click();
  await expect(card("Inès Annuaire-Essai")).toBeVisible();

  // Filtre « Sans téléphone » : la puce active se retire, et « Réinitialiser » garde la vue.
  await page.goto(`/contacts?etiquette=${tag}`);
  await page.locator(".filter-menu > summary").click();
  await page.locator(".filter-panel").getByRole("link", { name: "Sans téléphone" }).click();
  await expect(page.getByRole("heading", { level: 2, name: /· 2 personnes$/ })).toBeVisible();
  const active = page.getByLabel("Filtres actifs");
  await expect(active.getByRole("link", { name: "Retirer le filtre Sans téléphone" })).toBeVisible();
  await active.getByRole("link", { name: "Réinitialiser les filtres" }).click();
  await expect(page).toHaveURL(/\/contacts$/);
});

test("favori par le menu au clavier, sans ouvrir la fiche ; bande des favoris", async () => {
  await page.goto(`/contacts?etiquette=${tag}`);
  const more = card("Paul Annuaire-Essai").getByRole("button", { name: "Actions pour Paul Annuaire-Essai" });
  await more.focus();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu", { name: "Actions pour Paul Annuaire-Essai" });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await expectNoA11yViolations(page);
  await menu.getByRole("menuitem", { name: "Ajouter aux favoris" }).click();
  await expect(page).toHaveURL(/\/contacts\?/);
  await expect(page.getByRole("region", { name: "Favoris" }).getByRole("link", { name: /Paul Annuaire-Essai/ })).toBeVisible();
  // Le favori est compté une seule fois.
  await expect(page.getByRole("heading", { level: 2, name: /· 3 personnes$/ })).toBeVisible();
  // Échap ferme le menu et rend le focus au bouton.
  await more.click();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more).toBeFocused();
});

test("liste compacte, colonnes et tri mémorisés", async () => {
  await page.goto(`/contacts?etiquette=${tag}`);
  await page.getByRole("group", { name: "Affichage" }).getByRole("button", { name: "Liste" }).click();
  await expect(page).toHaveURL(/affichage=liste/);
  const table = page.locator("table.person-table");
  await expect(table.getByRole("columnheader", { name: "Organisation" })).toBeVisible();
  await page.getByRole("button", { name: "Colonnes" }).click();
  const dialog = page.getByRole("dialog", { name: "Colonnes de la liste" });
  await dialog.getByLabel("Ville").uncheck();
  await dialog.getByRole("button", { name: "Enregistrer" }).click();
  await expect(table.getByRole("columnheader", { name: "Ville" })).toHaveCount(0);
  await page.getByLabel("Trier par").selectOption("first_name");
  await expect(page).toHaveURL(/tri=first_name/);
  await page.goto(`/contacts?etiquette=${tag}`);
  // Sans paramètre, l'annuaire reprend le choix enregistré.
  await expect(page.locator("table.person-table")).toBeVisible();
  await expect(page.getByLabel("Trier par")).toHaveValue("first_name");
  const names = await page.locator("table.person-table tbody tr td:nth-child(2) a").allInnerTexts();
  // Paul a son étoile depuis l'essai d'avant : il passe devant, puis le tri par prénom reprend.
  expect(names).toEqual(["Paul Annuaire-Essai", "Inès Annuaire-Essai", "Sans Coordonnées-Essai"]);
  await expectNoA11yViolations(page);
  await page.getByRole("group", { name: "Affichage" }).getByRole("button", { name: "Grille" }).click();
  await expect(grid()).toBeVisible();
});

test("la carte ouvre la fiche, avec ses voisins ; trois vues, onglets, et retour à la même carte", async () => {
  await page.goto(`/contacts?etiquette=${tag}`);
  await card("Inès Annuaire-Essai").getByRole("link", { name: "Inès Annuaire-Essai", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Inès Annuaire-Essai", level: 1 })).toBeVisible();
  const neighbours = page.getByRole("navigation", { name: "Résultats de l'annuaire" });
  await expect(neighbours.getByRole("link")).toHaveCount(3);
  await expect(neighbours.getByRole("link", { name: "Inès Annuaire-Essai" })).toHaveAttribute("aria-current", "page");
  const views = page.getByRole("navigation", { name: "Vue de la fiche" });
  await expect(views.getByRole("link")).toHaveCount(3);
  await expect(views.getByRole("link", { name: /Basique/ })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("region", { name: "Coordonnées" })).toContainText("ines@example.test");
  await expect(page.getByRole("region", { name: /^Organisations/ })).toContainText("Fondation Essai (e2e)");
  await expectNoA11yViolations(page);

  await page.getByRole("navigation", { name: "Onglets de la fiche" }).getByRole("link", { name: "Détails" }).click();
  await expect(page.getByRole("region", { name: /Historique de la fiche/ })).toBeVisible();
  await views.getByRole("link", { name: /Relationnelle/ }).click();
  await expect(page.getByRole("region", { name: /^Relations/ })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Onglets de la fiche" })).toHaveCount(0);
  await views.getByRole("link", { name: /Géographique/ }).click();
  await expect(page.getByRole("region", { name: "Lieux" })).toContainText("Aucune adresse dans la fiche");
  await expectNoA11yViolations(page);

  // Le voisin s'ouvre sans repasser par la grille ; le retour revient à l'annuaire filtré, sur la carte.
  await neighbours.getByRole("link", { name: "Paul Annuaire-Essai" }).click();
  await expect(page.getByRole("heading", { name: "Paul Annuaire-Essai", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Retour à l'annuaire" }).click();
  await expect(page).toHaveURL(new RegExp(`/contacts\\?etiquette=${tag}#carte-${people.paul}$`));
  await expect(card("Paul Annuaire-Essai")).toBeVisible();
});

test("sélection multiple : mail collectif en copie cachée, sans rien envoyer ; liste dynamique aperçue puis créée", async () => {
  await page.goto(`/contacts?etiquette=${tag}`);
  // Paul, favori, est le premier de la liste : de lui au dernier, la plage prend les trois.
  await page.getByRole("checkbox", { name: "Sélectionner Paul Annuaire-Essai" }).click();
  await page.getByRole("checkbox", { name: "Sélectionner Sans Coordonnées-Essai" }).click({ modifiers: ["Shift"] });
  const bar = page.getByRole("region", { name: "Sélection" });
  await expect(bar).toContainText("3 sélectionnées parmi les 3 affichées");
  await bar.getByRole("button", { name: "Préparer un mail collectif" }).click();
  const mail = page.getByRole("dialog", { name: "Mail collectif" });
  await expect(mail).toContainText("2 destinataires");
  await expect(mail).toContainText("Sans adresse mail : Sans Coordonnées-Essai");
  await expect(mail.getByRole("link", { name: "Ouvrir dans l'application de mail" })).toHaveAttribute(
    "href",
    "mailto:?bcc=paul@example.test,ines@example.test",
  );
  await mail.getByRole("button", { name: "Fermer" }).click();

  await page.getByRole("navigation", { name: "Listes de contacts" }).getByRole("button", { name: "Nouvelle liste" }).click();
  const dialog = page.getByRole("dialog", { name: "Nouvelle liste" });
  await dialog.getByLabel("Nom").fill("Essai dynamique (e2e)");
  await dialog.getByRole("radio", { name: /^Dynamique/ }).check();
  await dialog.getByRole("checkbox", { name: `Étiquette ${tag}` }).check();
  await dialog.getByRole("checkbox", { name: "A une adresse mail" }).check();
  await dialog.getByRole("button", { name: "Voir l'aperçu" }).click();
  await expect(dialog.getByRole("status")).toContainText("2 personnes");
  await dialog.getByRole("button", { name: "Créer la liste" }).click();
  const lists = page.getByRole("navigation", { name: "Listes de contacts" });
  await lists.getByRole("link", { name: /Essai dynamique \(e2e\)/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: /Essai dynamique \(e2e\) · 2 personnes/ })).toBeVisible();
});

test("export : aperçu (format, nombre, omissions) avant le fichier ; CSV en UTF-8 sans note privée", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto(`/contacts?etiquette=${tag}`);
  await page.getByRole("link", { name: "Exporter", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Exporter des contacts", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Aperçu" })).toContainText("3 fiches au format CSV (UTF-8)");
  await expect(page.getByRole("region", { name: "Aperçu" })).toContainText("notes privées");
  await expectNoA11yViolations(page);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Télécharger le fichier" }).click();
  const file = await download;
  const text = await readFile((await file.path())!, "utf8");
  expect(text.charCodeAt(0)).toBe(0xfeff);
  expect(text).toContain("Inès");
  expect(text).toContain("+32 470 55 66 77");
  // Une session trop ancienne : l'export est refusé, l'écran propose de reconfirmer.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.reload();
  await expect(page.getByRole("button", { name: /Reconfirmer/ })).toBeVisible();
  expect((await page.request.get(`/api/contacts/export?etiquette=${tag}&format=csv`)).status()).toBe(403);
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
});

test("organisations : suivies seulement quand elles sont reliées à un projet", async () => {
  await page.goto("/contacts/organisations");
  await expect(page.getByRole("link", { name: "Fondation Essai (e2e)" })).toHaveCount(0);
  await page.goto(`/contacts/organisations/${organizationId}`);
  await expect(page.getByRole("heading", { name: "Fondation Essai (e2e)", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Relier à un projet" }).click();
  const form = page.getByRole("form", { name: "Relier à un projet" });
  await form.getByLabel("Projet").selectOption("tigerstorm");
  await form.getByLabel("Relation").selectOption("sponsor");
  await form.getByRole("button", { name: "Relier", exact: true }).click();
  await expect(page.getByRole("region", { name: /Avec mes projets/ })).toContainText("Sponsor");
  await page.getByRole("navigation", { name: "Onglets de l'organisation" }).getByRole("link", { name: "Finances publiques" }).click();
  await expect(page.getByRole("region", { name: "Finances publiques" })).toContainText("Identité légale non vérifiée");
  await expectNoA11yViolations(page);
  await page.goto("/contacts/organisations");
  await expect(page.getByRole("link", { name: "Fondation Essai (e2e)" })).toBeVisible();
});

test("téléphone : rien ne déborde, la fiche se lit en pleine largeur", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [`/contacts?etiquette=${tag}`, `/contacts/${people.ines}?depuis=annuaire`, "/contacts/exporter"]) {
    await page.goto(path);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      path,
    ).toBeLessThanOrEqual(0);
    if (process.env.SYLAS_E2E_CAPTURES)
      await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-04-${path.split("?")[0]!.replace(/\W+/g, "-")}-390.png` });
  }
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  if (process.env.SYLAS_E2E_CAPTURES) {
    await page.goto(`/contacts?etiquette=${tag}`);
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-04-annuaire-1440.png` });
    await page.goto(`/contacts/${people.ines}?etiquette=${tag}`);
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-04-fiche-1440.png` });
  }
});
