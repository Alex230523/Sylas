import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createPerson, deletePerson } from "../../src/domains/crm/people";
import { deleteVaultDocument, storeInVault } from "../../src/domains/documents/documents";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createPlace, getPlace, removePlace } from "../../src/domains/travel/places";
import { addStop, createTrip, removeTrip } from "../../src/domains/travel/trips";
import { saveTrack } from "../../src/domains/sport/treks";
import { archiveItem, createItem } from "../../src/lib/items/items";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { closeWindow, openAdd, openFrom, openOnly } from "./fenetres";

/**
 * Atlas (24/12/2026), parcours « Importer » : de la carte au bouton Importer,
 * trois exports Pin Traveler choisis ensemble, l'aperçu lu avant d'écrire, la
 * confirmation des lieux sans date, l'import, la carte et la liste, un
 * réimport sans effet, puis l'annulation du lot précédée de son essai.
 * Lieux fictifs.
 */
const PINS = [
  "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description",
  "",
  '"Tanja Fictive","MA","Morocco","","","","","35.7594651","-5.8339543","false","1000.5","1","0","0",""',
  '"Titwan Fictive","MA","Morocco","","","","","35.5888995","-5.3625516","false","1000.5","1","0","0",""',
  '"Cabo Azul","MA","Morocco","","","","","35.66","-5.29","false","1000.5","0","0","0",""',
  '"Valdor","BE","Belgium","","","","","50.0884","4.297","false","1000.5","0","0","0",""',
  '"Valdor","BE","Belgium","","","","","50.047","4.3221","false","1000.5","0","0","0",""',
  '"Port-Azur","BE","Belgium","","","","","51.0962794","2.5905629","false","1000.5","0","0","0",""',
  '"Port-Azur","BE","Belgium","","","","","51.096303","2.5905441","false","1000.5","0","0","0",""',
  "",
].join("\n");
const PLACES = `${PINS.split("\n")[0]}\n\n`;
const TRIPS = [
  "Name,Trip Name,Start Date,End Date,Nights,ISO Code,Local Country,State Short Name,State Long Name,Latitude,Longitude,Distance From Home (in meters),Description",
  "",
  '"Tanja → Titwan","","2025-09-15 00:00:00 +0000","26 Sep 2025","","","","","","","","",""',
  '"Tanja Fictive","","15 Sep 2025","18 Sep 2025","3","MA","Morocco","","","35.7594651","-5.8339543","1000.5",""',
  '"Titwan Fictive","","18 Sep 2025","26 Sep 2025","8","MA","Morocco","","","35.5888995","-5.3625516","1000.5","On réside à Cabo Azúl"',
  "",
].join("\n");
const file = (name: string, text: string) => ({ name, mimeType: "text/csv", buffer: Buffer.from(text, "utf8") });
const FILES = [file("userPins.csv", PINS), file("userPlaces.csv", PLACES), file("userTrips 2.csv", TRIPS)];

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
});

test.afterAll(async () => {
  await pool?.end();
  await page?.context().close();
});

test("importer : de la carte à l'aperçu, rien n'est écrit avant la confirmation", async () => {
  await page.goto("/voyages/carte");
  await page.getByRole("link", { name: "Importer", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sources et imports", level: 1 })).toBeVisible();
  await expect(page.getByText("Aucun import pour l'instant.")).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByLabel(/Fichiers exportés de Pin Traveler/).setInputFiles(FILES);
  const preview = page.getByRole("region", { name: "Aperçu avant import" });
  await expect(preview.getByText("userPlaces.csv").first()).toBeVisible();
  await expect(preview.getByRole("status")).toContainText("6 lieux à créer");
  await expect(preview.getByRole("status")).toContainText("1 en attente");
  await expect(preview.getByRole("status")).toContainText("1 voyage (2 étapes)");
  await expect(preview.getByText(/Tanja → Titwan.*11 nuits/)).toBeVisible();
  await expect(preview.getByLabel(/Relier « Cabo Azul » à ce voyage/)).not.toBeChecked();
  await expect(preview.getByText("aucune ligne de données")).toBeVisible();
  await expect(preview.getByRole("group", { name: "Lieux sans visite datée (4)" })).toBeVisible();
  await expect(preview.getByRole("group", { name: "Doublons probables (1)" })).toBeVisible();
  await expectNoA11yViolations(page);

  // Toujours rien en base : la carte n'a pas changé.
  await page.goto("/voyages/carte");
  await expect(page.getByText("Aucun lieu avec des coordonnées pour l'instant.")).toBeVisible();
});

test("importer : confirmation des lieux sans date avec une exception, import, carte et liste", async () => {
  await page.goto("/voyages/imports");
  await page.getByLabel(/Fichiers exportés de Pin Traveler/).setInputFiles(FILES);
  const preview = page.getByRole("region", { name: "Aperçu avant import" });
  await preview.getByLabel("Confirmer comme visités les lieux hors liste de souhaits sans visite datée").check();
  await preview.getByText(/^Exceptions/).click();
  await preview.getByLabel(/^Cabo Azul/).check();
  await preview.getByLabel(/Relier « Cabo Azul » à ce voyage/).check();
  await expect(preview.getByText(/^Exceptions \(1\)/)).toBeVisible();
  await preview.getByRole("button", { name: "Confirmer l'import" }).click();
  await expect(
    page.getByText(
      /6 lieux créés.*1 voyage \(2 étapes\).*1 lien confirmé.*1 à confirmer.*1 en attente de ta décision.*Aucune suppression\./,
    ),
  ).toBeVisible();
  await expect(page.getByText(/userPins\.csv \(7\)/)).toBeVisible();

  await page.goto("/voyages/carte");
  await expect(page.locator("#pays")).toContainText("Maroc");
  await expect(page.locator("#pays")).toContainText("Belgique");
  await expect(page.locator("#pays")).toContainText("sans date");
  await expect(page.locator("#lieux-visites")).toContainText("Tanja Fictive");
  await expect(page.locator("#lieux-a-confirmer")).toContainText("Cabo Azul");
  // Deux homonymes gardés, le doublon probable en attente : trois lieux belges.
  await expect(page.locator("#lieux-visites").getByRole("cell", { name: "Valdor" })).toHaveCount(2);
  await expect(page.locator("#lieux-visites").getByRole("cell", { name: "Port-Azur" })).toHaveCount(1);
  await expectNoA11yViolations(page);

  await page.goto("/voyages");
  await expect(page.getByRole("link", { name: /Tanja → Titwan/ })).toBeVisible();

  await page.goto("/voyages/lieux");
  const cabo = page.locator("li", { hasText: "Cabo Azul" }).first();
  await expect(cabo).toContainText("À confirmer");
  await cabo.getByRole("button", { name: /J'y suis allé/ }).click();
  await expect(cabo).toContainText("Visité, sans date");
});

test("carte : filtres par pays, année et statut, gardés dans l'adresse, sans fond de carte", async () => {
  await page.goto("/voyages/carte");
  const form = page.getByRole("form", { name: "Filtrer la carte" });
  const status = page.locator("#carte-compte");
  await expect(status).toHaveText("6 lieux sur la carte.");

  await form.getByLabel("Pays").selectOption({ label: "Belgique" });
  await form.getByRole("button", { name: "Afficher" }).click();
  await expect(page).toHaveURL(/pays=BE/);
  await expect(status).toContainText("3 lieux sur 6 avec ce filtre.");
  await expect(page.locator("#pays")).toContainText("Belgique");
  await expect(page.locator("#pays")).not.toContainText("Maroc");
  await expect(page.locator("#lieux-visites")).not.toContainText("Tanja Fictive");
  await expectNoA11yViolations(page);
  // Le filtre est dans l'adresse : un rechargement le garde.
  await page.reload();
  await expect(form.getByLabel("Pays")).toHaveValue("BE");
  await expect(status).toContainText("3 lieux sur 6");

  await form.getByLabel("Pays").selectOption("");
  await form.getByLabel("Année").selectOption("2025");
  await form.getByRole("button", { name: "Afficher" }).click();
  await expect(status).toContainText("2 lieux sur 6 avec ce filtre. Année : lieux dont la première ou la dernière visite datée y tombe.");
  await expect(page.locator("#lieux-visites")).toContainText("Tanja Fictive");
  await expect(page.locator("#lieux-visites")).not.toContainText("Valdor");

  await form.getByLabel("Année").selectOption("");
  await form.getByLabel("visité, sans date").check();
  await form.getByRole("button", { name: "Afficher" }).click();
  await expect(page).toHaveURL(/statut=confirmed/);
  await expect(status).toContainText("4 lieux sur 6");
  await expect(page.locator("#lieux-visites")).toContainText("Cabo Azul");
  await expect(page.locator("#lieux-visites")).not.toContainText("Tanja Fictive");

  await page.getByRole("link", { name: "Tout afficher" }).click();
  await expect(status).toHaveText("6 lieux sur la carte.");
  // Une valeur inconnue dans l'adresse est ignorée.
  await page.goto("/voyages/carte?pays=ZZ&annee=abc&statut=inconnu");
  await expect(status).toHaveText("6 lieux sur la carte.");
});

test("carte : couleurs par statut, palette fermée, gardées et remises d'origine", async () => {
  await page.goto("/voyages/carte");
  const form = page.getByRole("form", { name: "Couleurs de la carte" });
  const root = page.locator("div.stack").first();
  const custom = (name: string) => root.evaluate((el, n) => (el as HTMLElement).style.getPropertyValue(n), name);
  expect(await custom("--atlas-visited")).toBe("var(--accent)");
  await expect(form.getByRole("button", { name: "Enregistrer les couleurs" })).toBeDisabled();
  await expect(form.getByRole("button", { name: "Couleurs d'origine" })).toBeDisabled();

  // Deux statuts de la même couleur : refusé avant l'envoi.
  await form.getByRole("combobox", { name: "visité", exact: true }).selectOption("gris");
  await expect(form.getByRole("alert")).toContainText("Deux statuts ont la même couleur");
  await expect(form.getByRole("button", { name: "Enregistrer les couleurs" })).toBeDisabled();

  await form.getByRole("combobox", { name: "visité", exact: true }).selectOption("vert");
  await expect(form.getByRole("alert")).toHaveCount(0);
  await form.getByRole("button", { name: "Enregistrer les couleurs" }).click();
  await expect(page.getByText("Couleurs enregistrées.")).toBeVisible();
  await expect.poll(() => custom("--atlas-visited")).toBe("var(--success)");
  await expectNoA11yViolations(page);
  await page.reload();
  expect(await custom("--atlas-visited")).toBe("var(--success)");
  await expect(form.getByRole("combobox", { name: "visité", exact: true })).toHaveValue("vert");
  // La relecture de la chronologie suit le même réglage.
  await page.goto("/voyages/chronologie");
  expect(
    await page
      .locator("div.stack")
      .first()
      .evaluate((el) => (el as HTMLElement).style.getPropertyValue("--atlas-visited")),
  ).toBe("var(--success)");

  // Le serveur refuse aussi un doublon et une couleur hors palette.
  const put = (body: unknown) =>
    page.request.put("/api/voyages/carte/couleurs", { data: body, headers: { origin: new URL(page.url()).origin } });
  const all = { visited: "vert", confirmed: "azur", planned: "violet", to_confirm: "gris", wishlist: "ambre" };
  expect((await put({ colors: { ...all, confirmed: "vert" } })).status()).toBe(400);
  expect((await put({ colors: { ...all, visited: "#ff0000" } })).status()).toBe(400);

  await page.goto("/voyages/carte");
  await form.getByRole("button", { name: "Couleurs d'origine" }).click();
  await expect(page.getByText("Couleurs d'origine remises.")).toBeVisible();
  await expect.poll(() => custom("--atlas-visited")).toBe("var(--accent)");
  await expect(form.getByRole("combobox", { name: "visité", exact: true })).toHaveValue("bleu");
});

test("statistiques et chronologie : chaque chiffre s'ouvre, les lieux sans date restent hors des années", async () => {
  await page.goto("/voyages/statistiques");
  await expect(page.getByRole("heading", { name: "Statistiques", level: 1 })).toBeVisible();
  await expect(page.locator("#periode")).toContainText("Depuis toujours");
  await expect(page.locator("#periode")).toContainText("1 voyage daté, 2 lieux avec une date");
  await expect(page.locator("#chiffre-countries summary")).toContainText("2 / 250");
  await expect(page.locator("#chiffre-nights summary")).toContainText("11 nuits");
  // Aucun lieu de ce jeu ne porte le nom d'une capitale ; le Maroc borde la Méditerranée ; aucune dépense rattachée.
  await expect(page.locator("#chiffre-capitals summary")).toContainText("0 / 197");
  await expect(page.locator("#chiffre-mediterranean summary")).toContainText("1 / 22");
  await expect(page.locator("#chiffre-budget summary")).toContainText("indisponible");
  await page.locator("#chiffre-km summary").click();
  await expect(page.locator("#chiffre-km")).toContainText("à vol d'oiseau");
  await expect(page.locator("#chiffre-km").getByRole("link", { name: "Tanja → Titwan" })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.locator("#annees").getByRole("link", { name: "2025" }).click();
  await expect(page.locator("#periode")).toContainText("Année 2025");
  // Dans une année : les visites datées seulement (le Maroc), pas les lieux confirmés sans date (la Belgique).
  await expect(page.locator("#chiffre-countries summary")).toContainText("1 / 250");

  await page.goto("/voyages/chronologie");
  await expect(page.getByRole("heading", { name: "Chronologie", level: 1 })).toBeVisible();
  const replay = page.getByRole("group", { name: "Relecture des voyages" });
  await expect(replay.getByRole("link", { name: "Tanja → Titwan" })).toBeVisible();
  await expect(replay).toContainText("Tanja Fictive ⇢ Titwan Fictive");
  await expect(replay).toContainText("liaisons estimées");
  await replay.getByRole("button", { name: "Lire" }).click();
  await expect(replay.getByRole("button", { name: "Lire" })).toBeVisible();
  await expect(page.locator("#annee-2025")).toContainText("première visite documentée : Maroc");
  await expect(page.locator("#sans-date")).toContainText("Valdor");
  await expect(page.locator("#sans-date")).not.toContainText("Tanja Fictive");
  await expectNoA11yViolations(page);
});

test("fiche d'une destination et exports : visites, provenance, formats ouverts, version expurgée", async () => {
  await page.goto("/voyages/carte");
  await page.locator("#lieux-visites").getByRole("link", { name: "Titwan Fictive" }).click();
  await expect(page.getByRole("heading", { name: "Titwan Fictive", level: 1 })).toBeVisible();
  await expect(page.locator("#resume")).toContainText("Nuits cumulées");
  await expect(page.locator("#visites").getByRole("link", { name: "Tanja → Titwan" })).toBeVisible();
  await expect(page.locator("#visites")).toContainText("8 nuits");
  await expect(page.locator("#provenance")).toContainText("Pin Traveler");
  await expect(page.locator("#provenance")).toContainText("Visites comptées par la source");
  await expect(page.locator("#proches").getByRole("link", { name: "Cabo Azul" })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.locator("#proches").getByRole("link", { name: "Cabo Azul" }).click();
  await expect(page.locator("#visites")).toContainText("Nommé dans les notes de : Tanja → Titwan");

  await page.goto("/voyages/imports");
  await expect(page.locator("#exporter").getByRole("link", { name: "Télécharger GeoJSON, expurgé" })).toBeVisible();
  const csv = await page.request.get("/api/voyages/export?format=csv");
  expect(csv.headers()["content-disposition"]).toMatch(/attachment; filename="sylas-voyages-\d{4}-\d{2}-\d{2}-lieux\.csv"/);
  expect(await csv.text()).toContain("Tanja Fictive,Ville");
  const shared = (await (await page.request.get("/api/voyages/export?format=geojson&partage=1")).json()) as {
    features: { geometry: { type: string }; properties: { estimated?: boolean } }[];
  };
  expect(shared.features.some((f) => f.geometry.type === "LineString" && f.properties.estimated === true)).toBe(true);
  expect(JSON.stringify(shared)).not.toContain("35.7594651");
  expect((await page.request.get("/api/voyages/export?format=gpx")).status()).toBe(400);

  // La carte en image : un SVG autonome, servi avec une politique stricte ; le PNG est fabriqué par le navigateur.
  const svg = await page.request.get("/api/voyages/export?format=svg&cadrage=lieux&partage=1");
  expect(svg.headers()["content-type"]).toBe("image/svg+xml; charset=utf-8");
  expect(svg.headers()["content-security-policy"]).toContain("default-src 'none'");
  expect(svg.headers()["content-disposition"]).toMatch(/filename="sylas-voyages-\d{4}-\d{2}-\d{2}-partage-carte\.svg"/);
  const drawing = await svg.text();
  expect(drawing).toContain("<title>Mes voyages</title>");
  expect(drawing).toContain("<title>Maroc</title>");
  expect(drawing).not.toMatch(/Tanja|Titwan|Cabo Azul|<script/);
  expect((await page.request.get("/api/voyages/export?format=svg&annee=abc")).status()).toBe(400);
  const panel = page.locator("#carte-en-image");
  await expect(panel.getByRole("link", { name: "SVG Le monde entier, complète" })).toHaveAttribute(
    "href",
    "/api/voyages/export?format=svg&cadrage=monde",
  );
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    panel.getByRole("button", { name: "PNG Resserrée sur mes lieux, expurgée" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^sylas-voyages-\d{4}-\d{2}-\d{2}-partage-carte\.png$/);
  const png = readFileSync((await download.path())!);
  // Signature PNG, puis largeur et hauteur : deux fois les 1600 × 880 du SVG.
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3200, 1760]);
  expect(png.length).toBeGreaterThan(20_000);
  await expect(panel.getByText("Image PNG prête")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("réseau et bilan : un accompagnant noté, la personne placée une fois, le partage sans son nom", async () => {
  await createPerson(
    pool,
    {
      givenName: "Ada",
      familyName: "Fictive",
      addresses: [
        { label: "perso", street: "Rue Fictive 1", postalCode: null, city: "Valdor", region: null, country: "Belgique", countryCode: null },
      ],
      inICloud: false,
    },
    "owner",
  );
  await page.goto("/voyages");
  await page
    .getByRole("link", { name: /Tanja → Titwan/ })
    .first()
    .click();
  const companions = page.locator("#accompagnants");
  await expect(companions).toContainText("Personne de noté");
  const note = await openAdd(page, "Un accompagnant");
  await note.getByLabel("Personne du carnet").selectOption({ label: "Ada Fictive" });
  await note.getByRole("button", { name: "Noter l'accompagnant" }).click();
  await expect(companions.getByRole("link", { name: "Ada Fictive" })).toBeVisible();
  await expect(companions).toContainText("tout le voyage");
  await expectNoA11yViolations(page);
  const tripUrl = page.url();

  await page.goto("/voyages/reseau");
  await expect(page.getByRole("heading", { name: "Réseau", level: 1 })).toBeVisible();
  await expect(page.locator("#filtres").getByRole("status")).toContainText("1 personne distincte dans 2 pays");
  await expect(page.locator("#pays-MA")).toContainText("voyage commun");
  await expect(page.locator("#pays-BE")).toContainText("y habite");
  await expect(page.locator("#chiffres")).toContainText("Voyages avec un accompagnant noté : 1");
  await page.locator("#filtres").getByLabel("Y habite").check();
  await page.locator("#filtres").getByRole("button", { name: "Filtrer" }).click();
  await expect(page.locator("#filtres").getByRole("status")).toContainText("1 personne distincte dans 1 pays");
  await expectNoA11yViolations(page);

  await page.goto("/voyages/bilan?annee=2025");
  await expect(page.getByRole("heading", { name: "Mon année 2025 en voyages", level: 1 })).toBeVisible();
  const show = page.getByRole("group", { name: "Mon année 2025 en voyages" });
  await expect(show).toContainText("Ouverture");
  await show.getByRole("button", { name: "Suivant" }).click();
  await expect(show).toContainText("Découvertes");
  await show.press("ArrowLeft");
  await expect(show).toContainText("Historique partiel");
  await expect(page.locator("#sequence-rencontres")).toContainText("Ada Fictive");
  await expect(page.locator("#sequence-parcours")).toContainText("11 nuits");
  await expect(page.locator("#chiffres")).toContainText("Budget (sur demande seulement");
  await expectNoA11yViolations(page);

  const settings = page.locator("#reglages");
  // Immich n'est pas branché dans cette base : pas de couverture, et le réglage dit pourquoi.
  await expect(page.locator("#couverture")).toHaveCount(0);
  await expect(settings.getByText(/Couverture : Immich n'est pas branché/)).toBeVisible();
  await settings.getByLabel("Titre du bilan").fill("Le nord du Maroc");
  await settings.getByRole("button", { name: "Descendre Ouverture" }).click();
  await settings.getByRole("button", { name: "Enregistrer mes choix" }).click();
  await expect(page.getByRole("heading", { name: "Le nord du Maroc", level: 1 })).toBeVisible();
  await expect(page.locator("#chiffres section h3").first()).toContainText("Découvertes");

  await page.getByRole("link", { name: "Aperçu de partage" }).click();
  await expect(page.getByText(/^Aperçu de partage : sans budget/)).toBeVisible();
  await expect(page.locator("#sequence-rencontres")).toContainText("Les noms ne figurent pas");
  await expect(page.locator("#chiffres")).not.toContainText("Ada Fictive");
  await expect(page.locator("#reglages")).toHaveCount(0);

  // On retire l'accompagnant : le voyage redevient tel que l'import l'a laissé.
  await page.goto(tripUrl);
  await page.locator("#accompagnants").getByRole("button", { name: "Retirer Ada Fictive" }).click();
  await expect(page.locator("#accompagnants")).toContainText("Personne de noté");
});

test("bilan : la vidéo s'enregistre dans le navigateur, s'arrête sur demande, et la carte de l'année se télécharge", async () => {
  test.setTimeout(180_000);
  await page.goto("/voyages/bilan?annee=2025&partage=1");
  const bar = page.getByRole("navigation", { name: "Année et version du bilan" });
  await expect(bar.getByRole("link", { name: "SVG carte de 2025, expurgée" })).toHaveAttribute(
    "href",
    "/api/voyages/export?format=svg&cadrage=lieux&annee=2025&partage=1",
  );
  const record = bar.getByRole("button", { name: /^Enregistrer la vidéo \(\d+ s\)$/ });
  await expect(record).toBeVisible();
  await expectNoA11yViolations(page);

  // Arrêtée en route : aucun fichier.
  await record.click();
  await expect(bar.getByRole("status")).toContainText("Enregistrement :");
  await bar.getByRole("button", { name: "Arrêter" }).click();
  await expect(bar.getByText("Enregistrement arrêté : aucun fichier n'a été gardé.")).toBeVisible();
  await expect(record).toBeEnabled();

  // Menée au bout : un vrai fichier vidéo, fabriqué sur place.
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 120_000 }), record.click()]);
  expect(download.suggestedFilename()).toMatch(/^sylas-bilan-2025\.(webm|mp4)$/);
  // Gardée à côté des captures, pour pouvoir la regarder après un passage de tests.
  await download.saveAs("test-results/atlas-bilan-2025.video");
  const video = readFileSync((await download.path())!);
  // WebM commence par l'en-tête EBML ; MP4 porte « ftyp » à l'octet 4.
  const webm = video.subarray(0, 4).toString("hex") === "1a45dfa3";
  const mp4 = video.subarray(4, 8).toString("latin1") === "ftyp";
  expect(webm || mp4).toBe(true);
  expect(video.length).toBeGreaterThan(30_000);
  await expect(bar.getByText("Vidéo prête : regarde tes téléchargements.")).toBeVisible();
});

test("importer : un réimport ne refait rien, l'annulation dit d'abord ce qu'elle ferait", async () => {
  await page.goto("/voyages/imports");
  await page.getByLabel(/Fichiers exportés de Pin Traveler/).setInputFiles(FILES);
  const preview = page.getByRole("region", { name: "Aperçu avant import" });
  await expect(preview.getByText(/userPins\.csv.*déjà importé/)).toBeVisible();
  await expect(preview.getByRole("status")).toContainText("0 lieu à créer");
  await expect(preview.getByRole("status")).toContainText("0 voyage");

  await page.getByRole("button", { name: "Annuler ce lot…" }).click();
  // « Cabo Azul » a été confirmé à la main depuis : il est gardé.
  const undo = page.getByRole("group", { name: "Annulation du lot" });
  await expect(undo).toContainText("5 lieux retirés ; 1 voyage retiré ; 1 lien retiré ; 1 gardé (modifié ou relié depuis).");
  await undo.getByRole("button", { name: "Confirmer l'annulation" }).click();
  await expect(page.getByText(/^Lot annulé/)).toBeVisible();
  await expect(page.getByText(/annulé le/)).toBeVisible();

  await page.goto("/voyages/carte");
  await expect(page.locator("#lieux-visites")).toContainText("Cabo Azul");
  await expect(page.locator("#lieux-visites")).not.toContainText("Tanja Fictive");
});

test("dossier surveillé : le Mac dépose avec son jeton, rien n'est importé avant la validation, suspension", async () => {
  await page.goto("/reglages/raccourcis");
  await page.getByLabel("Nom de l'appareil").fill("Mac e2e · Pin Traveler");
  await page.getByLabel("Portée").selectOption("voyages");
  await page.getByRole("button", { name: "Créer un jeton" }).click();
  const token = (await page.locator("code.token").textContent())!.trim();
  const send = (text: string, bearer = token) =>
    page.request.post("/api/capture/voyages", {
      headers: { authorization: `Bearer ${bearer}` },
      data: { files: [{ name: "userPins.csv", text }] },
    });
  const pins = (rows: string[]) => [PINS.split("\n")[0], "", ...rows, ""].join("\n");
  const FIRST = pins(['"Baie Imaginaire","GR","Greece","","","","","37.9","23.7","false","1000.5","1","0","0",""']);
  const places = async () => (await pool.query(`SELECT count(*)::int AS n FROM places`)).rows[0].n as number;
  const before = await places();

  expect((await send(FIRST, "sylas_cap_inconnu")).status()).toBe(401);
  // Ce jeton ne sait que déposer : il n'ouvre pas la capture de tâches.
  expect(
    (await page.request.post("/api/capture", { headers: { authorization: `Bearer ${token}` }, data: { text: "Intrus" } })).status(),
  ).toBe(401);
  const received = await send(FIRST);
  expect(received.status()).toBe(201);
  expect(await received.json()).toMatchObject({ ok: true, status: "pending", duplicate: false });
  expect((await send(FIRST)).status()).toBe(200);
  expect((await send("pain,lait\n1,2\n")).status()).toBe(400);
  expect(await places()).toBe(before);

  // Le serveur et le navigateur ne sont pas toujours dans le même fuseau (CI en UTC, navigateur à Bruxelles) :
  // une heure écrite différemment des deux côtés fait refuser la page par React.
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  await page.goto("/voyages/imports");
  const panel = page.locator("#dossier-surveille");
  await expect(panel).toContainText("1 à valider");
  await expect(panel).toContainText("Dernier dépôt refusé");
  await page.waitForLoadState("networkidle");
  expect(errors).toEqual([]);
  page.off("pageerror", onError);
  await expect(panel).toContainText("Dernier dépôt refusé");
  await expectNoA11yViolations(page);
  await panel.getByRole("button", { name: /Relire et importer/ }).click();
  await panel.getByRole("button", { name: "Voir l'aperçu" }).click();
  const preview = panel.getByRole("region", { name: "Aperçu avant import" });
  await expect(preview.getByRole("status")).toContainText("1 lieu à créer");
  expect(await places()).toBe(before);
  await expectNoA11yViolations(page);
  await panel.getByRole("button", { name: "Confirmer l'import" }).click();
  await expect.poll(places).toBe(before + 1);
  await expect(panel).toContainText("userPins.csv · importé");
  await expect(page.locator("#historique")).toContainText("dossier surveillé");

  // Un second dépôt, écarté : rien n'est écrit.
  expect((await send(pins(['"Île Rêvée","IT","Italy","","","","","40.5","14.2","false","1000.5","1","0","0",""']))).status()).toBe(201);
  await page.reload();
  await panel.getByRole("button", { name: /^Écarter/ }).click();
  await expect(panel.getByText("Dépôt écarté : rien n'a été importé.")).toBeVisible();
  expect(await places()).toBe(before + 1);

  await panel.getByRole("button", { name: "Suspendre le dossier surveillé" }).click();
  await expect(panel.getByText("Suspendu.")).toBeVisible();
  expect((await send(pins(['"Cap Inventé","PT","Portugal","","","","","37.1","-8.6","false","1000.5","1","0","0",""']))).status()).toBe(
    409,
  );
  await panel.getByRole("button", { name: "Reprendre le dossier surveillé" }).click();
  await expect(panel.getByRole("button", { name: "Suspendre le dossier surveillé" })).toBeVisible();
});

test("fond de carte : sans dossier, la page guidée dit quoi faire et la carte y mène", async () => {
  test.skip(Boolean(process.env.SYLAS_E2E_MAP_DIR), "un fond de carte est posé pour cette exécution");
  await page.goto("/voyages/carte");
  await page.getByRole("link", { name: "Installation guidée" }).click();
  await expect(page.getByRole("heading", { name: "Fond de carte", level: 1 })).toBeVisible();
  await expect(page.locator("#etat")).toContainText("À installer");
  await expect(page.locator('[data-check="folder"]')).toHaveAttribute("data-state", "missing");
  await expect(page.locator("#fond")).toContainText("--maxzoom=8");
  await expect(page.getByRole("link", { name: "Ouvrir la carte" })).toHaveCount(0);
  await expectNoA11yViolations(page);
  await page.goto("/reglages");
  await expect(page.getByRole("link", { name: /Fond de carte/ })).toBeVisible();
});

test("souhaits : ajouter, comparer, détailler, en faire un voyage", async () => {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const ids = async (name: string) =>
    (
      await pool.query<{ id: string }>(
        `SELECT id::text FROM items WHERE title = $1 AND kind IN ('place', 'trip') AND archived_at IS NULL ORDER BY kind DESC`,
        [name],
      )
    ).rows.map((r) => r.id);
  try {
    await page.goto("/voyages/souhaits");
    await expect(page.getByRole("heading", { name: "Liste de souhaits", level: 1 })).toBeVisible();
    await expectNoA11yViolations(page);

    const form = page.getByRole("form", { name: "Ajouter un souhait" });
    const add = async (name: string, days: string, budget: string, saved = "", first = false) => {
      // Le formulaire s'ouvre dans une fenêtre, qui se referme une fois le souhait ajouté.
      await openOnly(page, "Ajouter un souhait");
      if (first) {
        await form.getByLabel("Priorité").selectOption("1");
        await form.getByLabel("Saison").selectOption("autumn");
        await form.getByLabel("Année visée").fill("2028");
      }
      await form.getByLabel("Lieu").fill(name);
      await form.getByLabel("Pays").selectOption("JP");
      await form.getByLabel("Durée (jours)").fill(days);
      await form.getByLabel("Budget (€)").fill(budget);
      await form.getByLabel("Déjà mis de côté (€)").fill(saved);
      await form.getByRole("button", { name: "Ajouter le souhait" }).click();
      await expect(page.locator("#comparer").getByRole("link", { name })).toBeVisible();
    };
    await add("Kyoto Fictive", "10", "2 500", "500", true);
    // Le formulaire repart vide après un ajout.
    await openOnly(page, "Ajouter un souhait");
    await expect(form.getByLabel("Lieu")).toHaveValue("");
    await closeWindow(page);
    await add("Oslo Fictive", "3", "900");

    const table = page.locator("#comparer table");
    const kyoto = table.getByRole("row", { name: /Kyoto Fictive/ });
    await expect(kyoto).toContainText("Haute");
    await expect(kyoto).toContainText("Automne 2028");
    await expect(kyoto).toContainText("250,00");
    await expect(kyoto).toContainText("20 %");
    await expect(kyoto).toContainText(/reste 2.000,00/);
    // Oslo n'a ni priorité ni épargne : des tirets, jamais zéro.
    const oslo = table.getByRole("row", { name: /Oslo Fictive/ }).locator("td");
    await expect(oslo.first()).toHaveText("—");
    await expect(oslo.last()).toHaveText("—");

    const first = () => table.locator("tbody tr").first();
    await expect(first()).toContainText("Kyoto Fictive");
    await page.getByRole("navigation", { name: "Trier les souhaits" }).getByRole("link", { name: "Budget" }).click();
    await expect(page).toHaveURL(/tri=budget/);
    await expect(first()).toContainText("Oslo Fictive");
    await page.getByRole("navigation", { name: "Trier les souhaits" }).getByRole("link", { name: "Coût par jour" }).click();
    await expect(first()).toContainText("Kyoto Fictive");
    await expectNoA11yViolations(page);

    // La fiche du lieu porte le détail ; on le change, puis on en fait un voyage sans dates.
    await table.getByRole("link", { name: "Kyoto Fictive" }).click();
    await expect(page.getByRole("heading", { name: "Kyoto Fictive", level: 1 })).toBeVisible();
    const detail = page.getByRole("form", { name: "Détail du souhait" });
    await expect(detail.getByLabel("Budget (€)")).toHaveValue("2500");
    await detail.getByLabel("Priorité").selectOption("3");
    await detail.getByRole("button", { name: "Enregistrer le souhait" }).click();
    await expect(page.getByText("Souhait enregistré.")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("form", { name: "En faire un voyage" }).getByRole("button", { name: "En faire un voyage" }).click();
    await expect(page).toHaveURL(/\/voyages\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { name: "Kyoto Fictive", level: 1 })).toBeVisible();

    await page.goto("/voyages/souhaits");
    await expect(page.locator("#prevus")).toContainText("Kyoto Fictive");
    await expect(page.locator("#prevus")).toContainText("sans dates");
    await expect(page.locator("#comparer table")).not.toContainText("Kyoto Fictive");

    // Retirer l'autre souhait depuis sa fiche : il quitte la liste, le lieu reste.
    await page.locator("#comparer").getByRole("link", { name: "Oslo Fictive" }).click();
    await page.getByRole("button", { name: "Retirer des souhaits" }).click();
    await expect(page.getByRole("heading", { name: "En faire un souhait" })).toBeVisible();
    await page.goto("/voyages/souhaits");
    await expect(page.locator("#comparer")).not.toContainText("Oslo Fictive");
    expect(errors).toEqual([]);
  } finally {
    page.off("pageerror", onError);
    // Les spécifications suivantes comptent les voyages et les lieux : on ne leur laisse rien.
    for (const name of ["Kyoto Fictive", "Oslo Fictive"]) {
      const [first, second] = await ids(name);
      if (second) await removeTrip(pool, first!, "owner");
      const place = second ?? first;
      if (place) await removePlace(pool, place, "owner");
    }
  }
});

test("souhait : un lien et un compagnon gardés sur la fiche, le compagnon suit le voyage", async () => {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const person = await createPerson(pool, { givenName: "Lin", familyName: "Fictive", inICloud: false }, "owner");
  const ids = async () =>
    (
      await pool.query<{ id: string }>(
        `SELECT id::text FROM items WHERE title = 'Lisbonne Fictive' AND kind IN ('place', 'trip') AND archived_at IS NULL ORDER BY kind DESC`,
      )
    ).rows.map((r) => r.id);
  try {
    await page.goto("/voyages/souhaits");
    await openOnly(page, "Ajouter un souhait");
    const form = page.getByRole("form", { name: "Ajouter un souhait" });
    await form.getByLabel("Lieu").fill("Lisbonne Fictive");
    await form.getByRole("button", { name: "Ajouter le souhait" }).click();
    await page.locator("#comparer").getByRole("link", { name: "Lisbonne Fictive" }).click();
    await expect(page.getByRole("heading", { name: "Lisbonne Fictive", level: 1 })).toBeVisible();

    // Un lien : il s'ouvre ailleurs, sans donner la page d'origine au site.
    const links = page.getByRole("region", { name: "Liens du souhait" });
    const addLink = page.getByRole("form", { name: "Ajouter un lien" });
    await addLink.getByLabel("Adresse (https://…)").fill("https://voyage.example.test/lisbonne");
    await addLink.getByLabel("Libellé (facultatif)").fill("Le guide");
    await addLink.getByRole("button", { name: "Garder le lien" }).click();
    const link = links.getByRole("link", { name: "Le guide" });
    await expect(link).toHaveAttribute("href", "https://voyage.example.test/lisbonne");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await expect(link).toHaveAttribute("rel", /noreferrer/);
    await expect(links).toContainText("voyage.example.test");
    await expect(addLink.getByLabel("Adresse (https://…)")).toHaveValue("");
    // Le même lien une seconde fois : refusé, avec une phrase.
    await addLink.getByLabel("Adresse (https://…)").fill("https://voyage.example.test/lisbonne");
    await addLink.getByRole("button", { name: "Garder le lien" }).click();
    await expect(page.getByText(/déjà gardé/)).toBeVisible();
    await expect(links.getByRole("listitem")).toHaveCount(1);

    // Un compagnon, choisi dans le carnet.
    const who = page.getByRole("region", { name: "Compagnons du souhait" });
    const addWho = page.getByRole("form", { name: "Ajouter un compagnon" });
    await addWho.getByLabel("Personne du carnet").selectOption({ label: "Lin Fictive" });
    await addWho.getByRole("button", { name: "Noter ce compagnon" }).click();
    await expect(who.getByRole("link", { name: "Lin Fictive" })).toBeVisible();
    await expectNoA11yViolations(page);

    await page.goto("/voyages/souhaits");
    await expect(page.locator("#comparer table").getByRole("columnheader", { name: "Avec" })).toBeVisible();
    await expect(page.locator("#comparer table").getByRole("row", { name: /Lisbonne Fictive/ })).toContainText("Lin Fictive");
    await expectNoA11yViolations(page);

    // Retirer le lien, puis faire du souhait un voyage : Lin en est l'accompagnante.
    await page.locator("#comparer").getByRole("link", { name: "Lisbonne Fictive" }).click();
    await links.getByRole("button", { name: /Retirer le lien Le guide/ }).click();
    await expect(links.getByRole("link", { name: "Le guide" })).toHaveCount(0);
    await page.getByRole("form", { name: "En faire un voyage" }).getByRole("button", { name: "En faire un voyage" }).click();
    await expect(page).toHaveURL(/\/voyages\/[0-9a-f-]{36}$/);
    await expect(page.locator("#accompagnants")).toContainText("Lin Fictive");
    await expect(page.locator("#accompagnants")).toContainText("tout le voyage");
    expect(errors).toEqual([]);
  } finally {
    page.off("pageerror", onError);
    // Les spécifications suivantes comptent les voyages, les lieux et les personnes : on ne leur laisse rien.
    const [first, second] = await ids();
    if (second) await removeTrip(pool, first!, "owner");
    const place = second ?? first;
    if (place) await removePlace(pool, place, "owner");
    await deletePerson(pool, person.id, "owner");
  }
});

test("souhaits : la colonne Agenda dit si la durée voulue tient dans la période visée", async () => {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  // Une année loin devant : aucun autre parcours n'y pose de voyage.
  const year = new Date().getFullYear() + 4;
  let tripId: string | null = null;
  try {
    await page.goto("/voyages/souhaits");
    await openOnly(page, "Ajouter un souhait");
    const form = page.getByRole("form", { name: "Ajouter un souhait" });
    await form.getByLabel("Lieu").fill("Madère Fictive");
    await form.getByLabel("Saison").selectOption("summer");
    await form.getByLabel("Année visée").fill(String(year));
    await form.getByLabel("Durée (jours)").fill("10");
    await form.getByRole("button", { name: "Ajouter le souhait" }).click();
    const table = page.locator("#comparer table");
    const row = table.getByRole("row", { name: /Madère Fictive/ });
    await expect(table.getByRole("columnheader", { name: "Agenda" })).toBeVisible();
    // Rien de pris : les 92 jours de l'été sont libres.
    await expect(row).toContainText("tient · 92 j libres d'affilée");
    await expect(page.locator("#comparer")).toContainText("Agenda (estimation)");
    await expectNoA11yViolations(page);

    // Un autre voyage prend presque tout l'été : il ne reste que six jours d'affilée.
    tripId = await createTrip(pool, { title: "Grand tour fictif", startsOn: `${year}-06-01`, endsOn: `${year}-08-25` }, "owner");
    await page.reload();
    await expect(row).toContainText("ne tient pas · 6 j libres d'affilée");
    await expect(row).toContainText(`26 août au 31 août ${year}`);

    // La fiche du lieu le dit en toutes lettres.
    await row.getByRole("link", { name: "Madère Fictive" }).click();
    const sentence = page.locator("[data-wish-calendar]");
    await expect(sentence).toContainText("86 jours déjà pris (86 par d'autres voyages, 0 par l'agenda)");
    await expect(sentence).toContainText("Plus longue suite libre : 6 jours");
    await expect(sentence).toContainText("Les 10 jours voulus n'y tiennent pas.");
    await expectNoA11yViolations(page);
    expect(errors).toEqual([]);
  } finally {
    page.off("pageerror", onError);
    if (tripId) await removeTrip(pool, tripId, "owner");
    const place = (
      await pool.query<{ id: string }>(
        `SELECT id::text FROM items WHERE title = 'Madère Fictive' AND kind = 'place' AND archived_at IS NULL`,
      )
    ).rows[0];
    if (place) await removePlace(pool, place.id, "owner");
  }
});

test("souhait : une tâche créée sur la fiche rejoint la checklist du voyage", async () => {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const ids = async (kinds: string[]) =>
    (
      await pool.query<{ id: string }>(
        `SELECT id::text FROM items
          WHERE title = ANY($1::text[]) AND kind = ANY($2::text[]) AND archived_at IS NULL ORDER BY kind DESC`,
        [["Naxos Fictive", "Réserver le ferry fictif"], kinds],
      )
    ).rows.map((r) => r.id);
  try {
    await page.goto("/voyages/souhaits");
    await openOnly(page, "Ajouter un souhait");
    const form = page.getByRole("form", { name: "Ajouter un souhait" });
    await form.getByLabel("Lieu").fill("Naxos Fictive");
    await form.getByRole("button", { name: "Ajouter le souhait" }).click();
    await page.locator("#comparer").getByRole("link", { name: "Naxos Fictive" }).click();
    await expect(page.getByRole("heading", { name: "Naxos Fictive", level: 1 })).toBeVisible();

    // Une vraie tâche : elle mène à sa fiche dans Tâches.
    const tasks = page.getByRole("region", { name: "Tâches du souhait" });
    const addTask = page.getByRole("form", { name: "Ajouter une tâche au souhait" });
    await addTask.getByLabel("À faire pour ce souhait").fill("Réserver le ferry fictif");
    await addTask.getByRole("button", { name: "Ajouter la tâche" }).click();
    const task = tasks.getByRole("link", { name: "Réserver le ferry fictif" });
    await expect(task).toHaveAttribute("href", /^\/taches\/[0-9a-f-]{36}$/);
    await expect(addTask.getByLabel("À faire pour ce souhait")).toHaveValue("");
    await expectNoA11yViolations(page);

    // Le souhait devient un voyage : la tâche est dans sa checklist.
    await page.getByRole("form", { name: "En faire un voyage" }).getByRole("button", { name: "En faire un voyage" }).click();
    await expect(page).toHaveURL(/\/voyages\/[0-9a-f-]{36}$/);
    await expect(page.locator("#checklist").getByRole("link", { name: "Réserver le ferry fictif" })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    page.off("pageerror", onError);
    // Les spécifications suivantes comptent les tâches, les voyages et les lieux : on ne leur laisse rien.
    for (const id of await ids(["task"])) await archiveItem(pool, id, "owner");
    for (const id of await ids(["trip"])) await removeTrip(pool, id, "owner");
    for (const id of await ids(["place"])) await removePlace(pool, id, "owner");
  }
});

test("souhait : un document relié depuis la fiche, puis délié ; jamais un document de santé", async () => {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
  const pdf = (text: string) => Buffer.from(`%PDF-1.7\n${text}\n%%EOF\n`);
  const passport = await storeInVault(
    pool,
    keyring,
    { title: "Passeport fictif (souhait)", category: "identite", expiresOn: "2031-05-31" },
    { name: "passeport.pdf", bytes: pdf("passeport") },
    "owner",
  );
  const health = await storeInVault(
    pool,
    keyring,
    { title: "Vaccins fictifs (souhait)", category: "sante" },
    { name: "vaccins.pdf", bytes: pdf("vaccins") },
    "owner",
  );
  try {
    await page.goto("/voyages/souhaits");
    await openOnly(page, "Ajouter un souhait");
    const form = page.getByRole("form", { name: "Ajouter un souhait" });
    await form.getByLabel("Lieu").fill("Paros Fictive");
    await form.getByRole("button", { name: "Ajouter le souhait" }).click();
    await page.locator("#comparer").getByRole("link", { name: "Paros Fictive" }).click();
    await expect(page.getByRole("heading", { name: "Paros Fictive", level: 1 })).toBeVisible();

    const documents = page.getByRole("region", { name: "Documents du souhait" });
    const choose = page.getByRole("form", { name: "Relier un document au souhait" }).getByLabel("Document à relier");
    // Le passeport est proposé ; le document de santé, jamais, sous aucun nom.
    await expect(choose.locator("option", { hasText: "Passeport fictif (souhait)" })).toHaveCount(1);
    await expect(choose.locator("option", { hasText: /Vaccins|médical/i })).toHaveCount(0);
    await choose.selectOption({ label: "Passeport fictif (souhait) (Papiers d'identité)" });
    await page.getByRole("button", { name: "Relier le document" }).click();
    const linked = documents.getByRole("listitem").filter({ hasText: "Passeport fictif (souhait)" });
    await expect(linked.getByRole("link", { name: "Passeport fictif (souhait)" })).toHaveAttribute("href", `/documents/${passport}`);
    await expect(linked).toContainText("Papiers d'identité · expire le 31/05/2031");
    await expectNoA11yViolations(page);

    await linked.getByRole("button", { name: /Délier/ }).click();
    await expect(documents.getByRole("link", { name: "Passeport fictif (souhait)" })).toHaveCount(0);
    await expect(choose.locator("option", { hasText: "Passeport fictif (souhait)" })).toHaveCount(1);
    expect(errors).toEqual([]);
  } finally {
    page.off("pageerror", onError);
    // Les spécifications suivantes comptent les documents et les lieux : on ne leur laisse rien.
    await deleteVaultDocument(pool, passport, "owner");
    await deleteVaultDocument(pool, health, "owner");
    const place = (
      await pool.query<{ id: string }>(
        `SELECT id::text FROM items WHERE title = 'Paros Fictive' AND kind = 'place' AND archived_at IS NULL`,
      )
    ).rows[0];
    if (place) await removePlace(pool, place.id, "owner");
  }
});

test("fiche d'un lieu : favori, note, visite à la main, puis fusion de deux fiches après aperçu", async () => {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const keep = await createPlace(pool, { name: "Rade Fictive", countryCode: "PT", latitude: 37.02, longitude: -7.93 }, "owner");
  const other = await createPlace(pool, { name: "Rade Fictive", countryCode: "PT", city: "Ville Fictive" }, "owner");
  try {
    await page.goto(`/voyages/lieux/${keep}`);
    await expect(page.getByRole("heading", { name: "Rade Fictive", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: /Mettre en favori/ }).click();
    await expect(page.getByRole("button", { name: /★ Favori/ })).toHaveAttribute("aria-pressed", "true");
    await page.getByLabel("Ma note").selectOption("4");
    await expect(page.locator(".page-intro")).toContainText("★ favori · 4 sur 5");

    await page.getByText("Ajouter une visite à la main").click();
    const visit = page.getByRole("form", { name: "Ajouter une visite" });
    await visit.getByLabel("Jour de la visite").fill("2020-03-04");
    await visit.getByRole("button", { name: "Ajouter la visite" }).click();
    await expect(page.getByText("Visite notée.")).toBeVisible();
    await expect(page.locator(".page-intro")).toContainText("Visité");
    await expect(page.locator("#resume")).toContainText("4 mars 2020");

    // L'autre fiche du même nom est proposée ; l'aperçu se lit avant d'écrire.
    const merge = page.locator("#fusion");
    await merge.getByLabel("Fiche à absorber dans celle-ci").selectOption(other);
    await merge.getByRole("button", { name: "Voir l'aperçu" }).click();
    const preview = page.getByRole("region", { name: "Aperçu de la fusion" });
    await expect(preview).toContainText("est gardée");
    await expect(preview).toContainText("0 étape de voyage, 0 billet, 0 mention");
    await expect(preview).toContainText("Cases vides remplies par l'autre fiche : ville.");
    expect(await getPlace(pool, other)).not.toBeNull();
    await expectNoA11yViolations(page);

    await preview.getByRole("button", { name: /^Fusionner : absorber/ }).click();
    await expect(page.getByText("Les deux fiches n'en font plus qu'une.")).toBeVisible();
    await expect(page.locator("#fusion")).toHaveCount(0);
    expect(await getPlace(pool, other)).toBeNull();
    expect(await getPlace(pool, keep)).toMatchObject({ city: "Ville Fictive", favorite: true, rating: 4, firstVisitedOn: "2020-03-04" });

    await page.goto(`/voyages/lieux#lieu-${keep}`);
    await expect(page.locator(`#lieu-${keep}`)).toContainText("favori");

    // Sur la carte : la case « Favoris seulement » ne garde que lui, et le filtre tient dans l'adresse.
    await page.goto("/voyages/carte");
    await page.getByLabel("Favoris seulement").check();
    await page.getByRole("button", { name: "Afficher", exact: true }).click();
    await expect(page).toHaveURL(/favoris=1/);
    await expect(page.locator("#carte-compte")).toContainText(/^1 lieu sur \d+ avec ce filtre/);
    await expect(page.getByRole("link", { name: "Rade Fictive" }).first()).toBeVisible();
    await expect(page.getByLabel("Favoris seulement")).toBeChecked();
    await expectNoA11yViolations(page);
    expect(errors).toEqual([]);
  } finally {
    page.off("pageerror", onError);
    // Les spécifications suivantes comptent les lieux et les pays visités : on ne leur laisse rien.
    for (const id of [keep, other]) if (await getPlace(pool, id)) await removePlace(pool, id, "owner");
  }
});

test("voyage : le sport pendant les dates et l'état de chaque source", async () => {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const tripId = await createTrip(pool, { title: "Escale Fictive 2023", startsOn: "2023-04-10", endsOn: "2023-04-13" }, "owner");
  let sportPlace: string | null = null;
  // Une séance posée telle quelle : ce parcours ne doit déclencher ni record ni trophée pour les spécifications suivantes.
  const workout = await createItem(pool, { kind: "workout", title: "Randonnée fictive" }, "owner");
  await pool.query(
    `INSERT INTO workouts (item_id, sport, activity_name, source, status, started_at, duration_seconds, distance_m, elevation_gain_m, indoor)
     VALUES ($1, 'hiking', 'Randonnée fictive', 'manual', 'done', '2023-04-11T08:00:00Z', 9000, 12400, 350, false)`,
    [workout.id],
  );
  try {
    await page.goto(`/voyages/${tripId}`);
    await expect(page.getByRole("heading", { name: "Escale Fictive 2023", level: 1 })).toBeVisible();

    const sport = page.locator("#sport");
    await expect(sport.getByRole("link", { name: "Randonnée fictive" })).toHaveAttribute("href", `/sport/seances/${workout.id}`);
    await expect(sport).toContainText("1 séance sur 1 jour");
    await expect(sport).toContainText("2 h 30");
    await expect(sport).toContainText("12,4 km");
    await expect(sport).toContainText("350 m de dénivelé");
    await expect(sport).toContainText("Rapprochées par les dates");
    // Sans trace ni étape située, la fiche ne dit ni « sur place » ni « hors des étapes ».
    const session = sport.getByRole("listitem");
    await expect(session).toHaveCount(1);
    await expect(session).not.toContainText("sur place");
    await expect(session).not.toContainText("hors des étapes");

    const sources = page.locator("#sources");
    await expect(sources.locator("li[data-source]")).toHaveCount(7);
    await expect(sources.locator('[data-source="pin_traveler"]')).toHaveAttribute("data-state", "ready");
    await expect(sources.locator('[data-source="sport"]')).toHaveAttribute("data-state", "used");
    await expect(sources.locator('[data-source="sport"]')).toContainText("1 séance pendant les dates du voyage");
    // Immich n'est pas branché dans cette base : la page le dit et mène au réglage.
    const immich = sources.locator('[data-source="immich"]');
    await expect(immich).toHaveAttribute("data-state", "missing");
    await expect(immich.getByRole("link", { name: /Régler/ })).toHaveAttribute("href", "/reglages/photos");
    await expectNoA11yViolations(page);

    // Le même sport dans les statistiques (une estimation : par les dates) et dans le bilan de l'année.
    await page.goto("/voyages/statistiques");
    const figure = page.locator("#chiffre-sport");
    await expect(figure.locator("summary")).toContainText(/Sport en voyage : 1 séance sur 1 jour · 2 h 30 · 12,4 km · 350 m de dénivelé/);
    await figure.locator("summary").click();
    await expect(figure).toContainText("Rapprochées par les dates seulement");
    await expect(figure.getByRole("link", { name: "Escale Fictive 2023" })).toBeVisible();
    await page.goto("/voyages/bilan?annee=2023");
    await expect(page.getByText(/Sport pendant les voyages : 1 séance sur 1 jour/).first()).toBeVisible();
    await page.goto("/voyages/bilan?annee=2023&partage=1");
    await expect(page.getByText(/Sport pendant les voyages/)).toHaveCount(0);

    // Sur place : la séance reçoit une trace, le voyage une étape située à quelques kilomètres.
    sportPlace = await createPlace(pool, { name: "Crique Fictive", countryCode: "PT", latitude: 37.1, longitude: -8.5 }, "owner");
    await addStop(pool, tripId, { placeId: sportPlace }, "owner");
    await saveTrack(
      pool,
      parseKeyring(E2E_ENCRYPTION_KEYS),
      workout.id,
      Array.from({ length: 12 }, (_, i) => ({ lat: 37.13 + i * 0.002, lon: -8.5, ele: 20 + i, time: null })),
      "apple_health",
    );
    await page.goto(`/voyages/${tripId}`);
    await expect(session).toContainText("sur place, près de Crique Fictive (à 3 km)");
    await expect(sport).toContainText("1 sur place");
    // La page ne porte aucune coordonnée de la trace.
    expect(await sport.innerText()).not.toMatch(/37[.,]1\d/);
    await expectNoA11yViolations(page);
    expect(errors).toEqual([]);
  } finally {
    page.off("pageerror", onError);
    await archiveItem(pool, workout.id, "owner");
    await removeTrip(pool, tripId, "owner");
    if (sportPlace) await removePlace(pool, sportPlace, "owner");
  }
});

test("voyage : un budget dans une autre monnaie se compare aux dépenses au taux noté", async () => {
  const errors: string[] = [];
  const onError = (error: Error) => errors.push(error.message);
  page.on("pageerror", onError);
  const tripId = await createTrip(
    pool,
    { title: "Budget Fictif 2022", startsOn: "2022-05-02", endsOn: "2022-05-06", budget: 5000 },
    "owner",
  );
  try {
    await page.goto(`/voyages/${tripId}`);
    const budget = page.locator("#budget");
    const openEdit = () => openFrom(page, page.getByRole("button", { name: "Modifier le voyage" }));
    await expect(budget).toContainText(/sur 5.000,00.€ prévus/);
    // En euros, pas de case pour le taux.
    let edit = await openEdit();
    await expect(edit.getByLabel(/^Taux/)).toHaveCount(0);

    await edit.getByLabel("Monnaie du budget").fill("mad");
    await edit.getByLabel("Taux : 1 MAD vaut combien d'euros ?").fill("0,0925");
    await edit.getByLabel("Jour de ce taux").fill("2022-04-28");
    await edit.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(page.getByText("Voyage enregistré.")).toBeVisible();
    await expect(budget).toContainText(/sur 462,50.€ prévus/);
    await expect(budget).toContainText(/Budget de 5.000.MAD/);
    await expect(budget).toContainText(/1.MAD = 0,0925.€, le jeu\. 28 avr\./);
    await expect(budget.getByRole("img", { name: "0 % du budget dépensé" })).toBeVisible();
    await expectNoA11yViolations(page);

    // Le taux retiré : la page ne compare plus, et le dit.
    edit = await openEdit();
    await edit.getByLabel("Taux : 1 MAD vaut combien d'euros ?").fill("");
    await edit.getByRole("button", { name: "Enregistrer", exact: true }).click();
    await expect(budget).toContainText("Pas de taux noté pour cette monnaie");
    await expect(budget.getByRole("img")).toHaveCount(0);
    await page.reload();
    edit = await openEdit();
    await expect(edit.getByLabel("Monnaie du budget")).toHaveValue("MAD");
    await expect(edit.getByLabel("Taux : 1 MAD vaut combien d'euros ?")).toHaveValue("");
    expect(errors).toEqual([]);
  } finally {
    page.off("pageerror", onError);
    await removeTrip(pool, tripId, "owner");
  }
});

test("importer : sur un écran de téléphone, sans débordement", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/voyages/imports");
  await page.getByLabel(/Fichiers exportés de Pin Traveler/).setInputFiles(FILES);
  await expect(page.getByRole("region", { name: "Aperçu avant import" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
