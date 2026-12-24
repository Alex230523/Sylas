import { expect, test, type Page } from "@playwright/test";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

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

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
});

test.afterAll(async () => {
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

test("statistiques et chronologie : chaque chiffre s'ouvre, les lieux sans date restent hors des années", async () => {
  await page.goto("/voyages/statistiques");
  await expect(page.getByRole("heading", { name: "Statistiques", level: 1 })).toBeVisible();
  await expect(page.locator("#periode")).toContainText("Depuis toujours");
  await expect(page.locator("#periode")).toContainText("1 voyage daté, 2 lieux avec une date");
  await expect(page.locator("#chiffre-countries summary")).toContainText("2 / 250");
  await expect(page.locator("#chiffre-nights summary")).toContainText("11 nuits");
  await expect(page.locator("#chiffre-capitals summary")).toContainText("indisponible");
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

test("importer : sur un écran de téléphone, sans débordement", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/voyages/imports");
  await page.getByLabel(/Fichiers exportés de Pin Traveler/).setInputFiles(FILES);
  await expect(page.getByRole("region", { name: "Aperçu avant import" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
