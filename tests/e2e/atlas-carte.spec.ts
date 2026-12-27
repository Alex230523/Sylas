import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { runAction } from "../../src/actions/run";
import { createPerson } from "../../src/domains/crm/people";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Atlas, carte à grande échelle — seulement avec un fond posé
 * (`SYLAS_E2E_MAP_DIR=<dossier>`, runbook carte-sur-le-nas.md) : au-delà de
 * 200 lieux, la carte devient une couche groupée. On vérifie ce qu'elle
 * dessine vraiment (groupes, points, liaisons) par les attributs qu'elle
 * expose, puis la relecture et le réseau sur la carte. Lieux fictifs.
 */
const HEADER =
  "Name,ISO Code,Local Country,Alias,State Short Name,State Long Name,Parent,Latitude,Longitude,Is Wishlisted,Distance From Home (in meters),# of Visits,# of Saved Places,# of Wishlisted Places,Description";
const TRIP_HEADER =
  "Name,Trip Name,Start Date,End Date,Nights,ISO Code,Local Country,State Short Name,State Long Name,Latitude,Longitude,Distance From Home (in meters),Description";
// Une grille de 17 × 16 lieux autour de l'Italie : 272 épingles, donc des groupes au premier affichage.
const GRID = Array.from({ length: 272 }, (_, i) => ({
  name: `Grille ${i + 1}`,
  lat: 38 + Math.floor(i / 17) * 0.5,
  lng: 8 + (i % 17) * 0.5,
}));
const PINS = [
  HEADER,
  ...GRID.map((p) => `"${p.name}","IT","Italy","","","","","${p.lat}","${p.lng}","false","1000.5","0","0","0",""`),
  // Deux repères exactement superposés.
  '"Jumelle A","IT","Italy","","","","","41.9","12.5","false","1000.5","0","0","0",""',
  '"Jumelle B","IT","Italy","","","","","41.9","12.5","false","1000.5","0","0","0",""',
].join("\n");
const stop = (name: string, from: string, to: string) => {
  const p = GRID.find((g) => g.name === name)!;
  return `"${name}","","${from}","${to}","","IT","Italy","","","${p.lat}","${p.lng}","",""`;
};
const TRIPS = [
  TRIP_HEADER,
  '"Tour du nord","","1 Jun 2024","5 Jun 2024","","","","","","","","",""',
  stop("Grille 1", "1 Jun 2024", "3 Jun 2024"),
  stop("Grille 40", "3 Jun 2024", "5 Jun 2024"),
  '"Tour du sud","","10 Sep 2024","16 Sep 2024","","","","","","","","",""',
  stop("Grille 200", "10 Sep 2024", "12 Sep 2024"),
  stop("Grille 230", "12 Sep 2024", "14 Sep 2024"),
  stop("Grille 260", "14 Sep 2024", "16 Sep 2024"),
].join("\n");

test.skip(!process.env.SYLAS_E2E_MAP_DIR, "sans fond de carte posé (SYLAS_E2E_MAP_DIR), la couche ne peut pas se dessiner");
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const errors: string[] = [];

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
  });
  page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await runAction(pool, { kind: "owner" }, "travel.import.apply", {
    files: [
      { name: "userPins.csv", text: PINS },
      { name: "userTrips.csv", text: TRIPS },
    ],
    options: { confirmUndated: true },
  });
  await createPerson(
    pool,
    {
      givenName: "Gia",
      familyName: "Fictive",
      addresses: [
        {
          label: "perso",
          street: "Via Fittizia 1",
          postalCode: null,
          city: "Grille 5",
          region: null,
          country: "Italie",
          countryCode: null,
        },
      ],
      inICloud: false,
    },
    "owner",
  );
});

test.afterAll(async () => {
  await pool?.end();
  await page?.context().close();
});

const number = async (locator: ReturnType<Page["locator"]>, name: string) => Number(await locator.getAttribute(`data-${name}`));

test("carte : au-delà de 200 lieux, une couche groupée qui s'ouvre au clic", async () => {
  await page.goto("/voyages/carte");
  const map = page.getByRole("region", { name: "Carte des lieux visités et prévus" });
  await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
  await expect(map.locator("canvas")).toBeVisible();
  // Plus aucun bouton par lieu : les lieux sont dans la couche.
  await expect(map.getByRole("button", { name: /Grille/ })).toHaveCount(0);
  await expect.poll(() => number(map, "points")).toBeGreaterThanOrEqual(274);
  await expect.poll(() => number(map, "clusters")).toBeGreaterThan(0);
  // Deux voyages : deux liaisons estimées, jamais reliées entre elles.
  await expect.poll(() => number(map, "routes")).toBeGreaterThan(0);
  const clusters = await number(map, "clusters");
  const shown = await number(map, "shown");
  expect(clusters + shown).toBeLessThan(274);
  await expect(page.getByRole("list", { name: "Légende de la carte" })).toContainText("visité, sans date");
  await expect(page.getByRole("list", { name: "Légende de la carte" })).toContainText("liaison estimée entre étapes");
  await page.screenshot({ path: "test-results/atlas-carte-groupes.png" });

  // Un clic sur le plus gros groupe : la carte zoome et le découpe.
  const zoom = await number(map, "zoom");
  const [x, y] = (await map.getAttribute("data-cluster"))!.split(",").map(Number);
  await map.click({ position: { x: x!, y: y! } });
  await expect.poll(() => number(map, "zoom"), { timeout: 10_000 }).toBeGreaterThan(zoom);
  await expect.poll(() => number(map, "shown")).toBeGreaterThan(0);
  await page.screenshot({ path: "test-results/atlas-carte-zoom.png" });
  await expectNoA11yViolations(page);
  expect(errors).toEqual([]);
});

test("carte : vue globe et filtre, la couche suit sans se remonter", async () => {
  await page.goto("/voyages/carte?vue=globe");
  const map = page.getByRole("region", { name: "Carte des lieux visités et prévus" });
  await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
  await expect(map).toHaveAttribute("data-projection", "globe");
  const all = await number(map, "points");
  expect(all).toBeGreaterThanOrEqual(274);
  await page.screenshot({ path: "test-results/atlas-carte-globe.png" });

  // Un filtre de statut : moins de points dans la même carte, le globe est gardé.
  const form = page.getByRole("form", { name: "Filtrer la carte" });
  await form.getByLabel("visité", { exact: true }).check();
  await form.getByRole("button", { name: "Afficher" }).click();
  await expect(page).toHaveURL(/statut=visited.*vue=globe/);
  await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
  await expect.poll(() => number(map, "points")).toBeLessThan(all);
  await expect.poll(() => number(map, "points")).toBeGreaterThan(0);
  await expect(map).toHaveAttribute("data-projection", "globe");

  // Retour à plat, sans filtre : tous les lieux, donc toujours la couche groupée.
  await form.getByLabel("visité", { exact: true }).uncheck();
  await form.getByLabel("Vue").selectOption("");
  await form.getByRole("button", { name: "Afficher" }).click();
  await expect(map).toHaveAttribute("data-projection", "mercator", { timeout: 30_000 });
  await expect.poll(() => number(map, "points")).toBe(all);
  await expectNoA11yViolations(page);
  expect(errors).toEqual([]);
});

test("fond de carte : la page guidée lit le fichier posé et signale un fond régional", async () => {
  await page.goto("/reglages/carte");
  // Le fond de test est un petit extrait : utilisable, mais il ne couvre pas le monde.
  await expect(page.locator("#etat")).toContainText("Utilisable, à revoir");
  await expect(page.locator('[data-check="folder"]')).toHaveAttribute("data-state", "ok");
  const basemap = page.locator('[data-check="basemap"]');
  await expect(basemap).toHaveAttribute("data-state", "warning");
  await expect(basemap).toContainText(/niveaux de zoom \d+ à \d+/);
  await expect(basemap).toContainText("ne couvre qu'une région");
  await expect(page.locator('[data-check="fonts"]')).toHaveAttribute("data-state", "ok");
  await expect(page.locator('[data-check="sprites"]')).toHaveAttribute("data-state", "ok");
  await expectNoA11yViolations(page);
  await page.getByRole("link", { name: "Ouvrir la carte" }).click();
  await expect(page.getByRole("heading", { name: "Carte", level: 1 })).toBeVisible();
});

test("carte : une couleur réglée arrive jusqu'à la couche de la carte", async () => {
  await page.goto("/voyages/carte");
  const map = page.getByRole("region", { name: "Carte des lieux visités et prévus" });
  await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
  const colorOf = async (status: string) =>
    ((await map.getAttribute("data-status-colors")) ?? "")
      .split(" ")
      .find((pair) => pair.startsWith(`${status}:`))
      ?.slice(status.length + 1);
  const token = (name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  expect(await colorOf("visited")).toBe(await token("--accent"));

  const form = page.getByRole("form", { name: "Couleurs de la carte" });
  await form.getByRole("combobox", { name: "visité", exact: true }).selectOption("rose");
  await form.getByRole("button", { name: "Enregistrer les couleurs" }).click();
  await expect(page.getByText("Couleurs enregistrées.")).toBeVisible();
  await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
  await expect.poll(() => colorOf("visited")).toBe(await token("--pink-ink"));
  // Les autres statuts gardent la leur.
  expect(await colorOf("wishlist")).toBe(await token("--warn"));
  await page.screenshot({ path: "test-results/atlas-carte-couleurs.png" });

  await form.getByRole("button", { name: "Couleurs d'origine" }).click();
  await expect(page.getByText("Couleurs d'origine remises.")).toBeVisible();
  await expect.poll(() => colorOf("visited")).toBe(await token("--accent"));
  expect(errors).toEqual([]);
});

test("carte : un favori porte son anneau, sur la carte simple comme sur la couche groupée", async () => {
  const id = (
    await pool.query<{ id: string }>(`SELECT id::text FROM items WHERE kind = 'place' AND title = 'Grille 1' AND archived_at IS NULL`)
  ).rows[0]!.id;
  await runAction(pool, { kind: "owner" }, "travel.place.update", { id, patch: { favorite: true } });
  try {
    // Favoris seulement : un seul lieu, donc la carte simple (un bouton par pin).
    await page.goto("/voyages/carte?favoris=1");
    const pin = page.getByRole("button", { name: /^Grille 1.*, favori$/ });
    await expect(pin).toBeVisible({ timeout: 30_000 });
    await expect(pin).toHaveAttribute("data-favorite", "");
    await expect(page.getByText("Un anneau autour d'un repère : un de tes favoris.")).toBeVisible();
    await expectNoA11yViolations(page);

    // Le même lieu sur la couche groupée (le globe n'existe que là) : l'anneau est dessiné, la légende le dit.
    await page.goto("/voyages/carte?favoris=1&vue=globe");
    const map = page.getByRole("region", { name: "Carte des lieux visités et prévus" });
    await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
    await expect.poll(() => number(map, "favorites")).toBe(1);
    expect(await map.getAttribute("data-favorite-color")).toBe(
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--warn").trim()),
    );
    await expect(page.getByRole("list", { name: "Légende de la carte" })).toContainText("favori (anneau autour du repère)");
    await page.screenshot({ path: "test-results/atlas-carte-favori.png" });

    // Tous les lieux : l'anneau n'entoure que le favori (et seulement quand son groupe est ouvert).
    await page.goto("/voyages/carte?vue=globe");
    await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
    await expect.poll(() => number(map, "favorites")).toBeLessThanOrEqual(1);
    await expect(page.getByRole("list", { name: "Légende de la carte" })).toContainText("favori");
    await expectNoA11yViolations(page);
    expect(errors).toEqual([]);
  } finally {
    await runAction(pool, { kind: "owner" }, "travel.place.update", { id, patch: { favorite: false } });
  }
});

test("chronologie : la relecture dessine les lieux et les liaisons jusqu'au curseur", async () => {
  await page.goto("/voyages/chronologie");
  const map = page.getByRole("region", { name: "Carte de la relecture" });
  await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
  const replay = page.getByRole("group", { name: "Relecture des voyages" });
  await expect(replay).toContainText("Tour du sud");
  await expect.poll(() => number(map, "points")).toBe(5);
  await replay.getByRole("button", { name: "Revenir au début" }).click();
  await expect(replay).toContainText("Tour du nord");
  await expect.poll(() => number(map, "points")).toBe(2);
  await replay.getByRole("button", { name: "Suivant" }).click();
  await expect.poll(() => number(map, "points")).toBe(5);
  await replay.getByLabel("Compteurs").selectOption("year");
  await expect.poll(() => number(map, "points")).toBe(5);
  await page.screenshot({ path: "test-results/atlas-carte-relecture.png" });
  expect(errors).toEqual([]);
});

test("réseau : les villes connues de Voyages sur la carte, les autres dans la liste", async () => {
  await page.goto("/voyages/reseau");
  const map = page.getByRole("region", { name: "Carte du réseau" });
  await expect(map).toHaveAttribute("data-ready", "", { timeout: 30_000 });
  await expect.poll(() => number(map, "points")).toBeGreaterThanOrEqual(1);
  await expect(page.getByRole("list", { name: "Légende de la carte" })).toContainText("y habite");
  await page.screenshot({ path: "test-results/atlas-carte-reseau.png" });
  expect(errors).toEqual([]);
});
