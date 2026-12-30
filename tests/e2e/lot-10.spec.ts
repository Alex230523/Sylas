import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 10 (plan 3D du Homestead) : un terrain vide, une maison
 * posée en cliquant dans la vue, renommée, un étage et une pièce ajoutés ;
 * les fenêtres qui s'ouvrent au clic, se ferment et se déplacent, et dont la
 * place est retenue ; une consommation estimée lue dans la vue Électricité,
 * une condition d'entretien, une rigole tracée et sa pente, deux chauffages
 * comparés ; une pièce retirée puis remise. Puis la consultation sur
 * téléphone. La 3D tourne en WebGL logiciel (SwiftShader). Données fictives.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;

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
});

test.afterAll(async () => {
  await pool?.end();
  await page?.context().close();
});

const canvas = () => page.locator(".plan-stage canvas");
const editor = () => page.getByRole("complementary", { name: "Modifier le plan" });
const status = (text: string) => page.getByRole("status").filter({ hasText: text });

/** Un clic dans la vue 3D, à un décalage du centre (le centre de la vue est le centre du terrain). */
async function clickStage(dx = 0, dy = 0) {
  const box = (await canvas().boundingBox())!;
  await canvas().click({ position: { x: box.width / 2 + dx, y: box.height / 2 + dy } });
}

test("plan 3D : une maison posée dans la vue, ses fenêtres, un étage et une pièce", async () => {
  await page.goto("/homestead/plan");
  await expect(page.getByRole("heading", { name: "Plan 3D", level: 1 })).toBeVisible();
  await expect(page.getByText("Le terrain est vide.", { exact: false })).toBeVisible();
  await expect(canvas()).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Modifier le plan" }).click();
  await editor().getByRole("button", { name: "Bâtiment", exact: true }).click();
  await clickStage();
  await expect(status("Partie posée.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Bâtiment 1/ })).toBeVisible();

  // La partie posée est choisie : ses fenêtres s'ouvrent toutes, de part et d'autre de la vue.
  const panes = page.getByRole("region", { name: "Fenêtres de Bâtiment 1" });
  await expect(panes.getByRole("region", { name: "Aperçu" })).toBeVisible();
  await expect(panes.getByRole("region", { name: "Énergie" })).toBeVisible();
  await expect(panes.getByRole("region", { name: "Budget" })).toBeVisible();

  await editor().getByLabel("Nom", { exact: true }).fill("Maison (test)");
  await editor().getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(status("Enregistré.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Maison \(test\)/ })).toBeVisible();

  await editor().getByRole("button", { name: "Ajouter un étage" }).click();
  await expect(status("Étage ajouté.")).toBeVisible();
  const levels = page.getByRole("group", { name: "Niveaux de Maison (test)" });
  await expect(levels.getByRole("button", { name: "Étage" })).toBeVisible();
  await editor().getByRole("button", { name: "Ajouter une pièce : Rez-de-chaussée" }).click();
  await expect(status("Pièce ajoutée.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Pièce 1/ })).toBeVisible();
  await levels.getByRole("button", { name: "Rez-de-chaussée" }).click();
  await expect(levels.getByRole("button", { name: "Rez-de-chaussée" })).toHaveAttribute("aria-pressed", "true");
  await expectNoA11yViolations(page);
});

test("plan 3D : les fenêtres se ferment, se déplacent au clavier, et leur place est retenue", async () => {
  const panes = page.getByRole("region", { name: "Fenêtres de Maison (test)" });
  await panes.getByRole("button", { name: "Fermer la fenêtre Budget" }).click();
  await expect(panes.getByRole("region", { name: "Budget" })).toHaveCount(0);
  await expect(panes.getByRole("button", { name: "Rouvrir : Budget" })).toBeVisible();

  const grip = panes.getByRole("button", { name: /Déplacer la fenêtre Aperçu/ });
  await grip.focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect
    .poll(async () => (await pool.query(`SELECT x, y, hidden FROM homestead_windows WHERE pane = 'overview'`)).rows[0])
    .toEqual({ x: 32, y: 76, hidden: false });
  await expect
    .poll(async () => (await pool.query(`SELECT hidden FROM homestead_windows WHERE pane = 'budget'`)).rows[0]?.hidden)
    .toBe(true);

  // Retenu : après un rechargement, Budget reste fermé et Aperçu à sa nouvelle place.
  await page.reload();
  await page.getByRole("button", { name: "Ouvrir Maison (test)" }).click();
  const again = page.getByRole("region", { name: "Fenêtres de Maison (test)" });
  await expect(again.getByRole("region", { name: "Aperçu" })).toHaveCSS("left", "32px");
  await expect(again.getByRole("region", { name: "Budget" })).toHaveCount(0);
  await again.getByRole("button", { name: "Remettre les fenêtres en place" }).click();
  await expect(again.getByRole("region", { name: "Budget" })).toBeVisible();
  await expect.poll(async () => (await pool.query(`SELECT count(*)::int AS n FROM homestead_windows`)).rows[0].n).toBe(0);
});

test("plan 3D : consommation estimée et entretien d'une partie, lus dans la vue Électricité", async () => {
  const panes = page.getByRole("region", { name: "Fenêtres de Maison (test)" });
  const energy = panes.getByRole("region", { name: "Énergie" });
  await energy.getByText("Ajouter une estimation").click();
  // Le compteur se choisit dans la liste de Home Assistant (conseillé pour l'électricité, d'après son unité) ; son nom vient avec.
  const meter = energy.getByLabel("Appareil de Home Assistant (facultatif)");
  await expect(meter.locator("optgroup", { has: page.locator('option[value="sensor.compteur_electricite"]') })).toHaveAttribute(
    "label",
    "Conseillés pour : Électricité",
  );
  await meter.selectOption("sensor.compteur_electricite");
  await expect(energy.getByLabel("Nom")).toHaveValue("Compteur électrique");
  await energy.getByLabel("Nom").fill("Lampadaires de l'allée (test)");
  await energy.getByLabel("Par jour").fill("0,5");
  await energy.getByRole("button", { name: "Ajouter" }).click();
  await expect(energy.getByText("Lampadaires de l'allée (test)")).toBeVisible();
  await expect(energy.getByText(/mesuré 1234\.5 kWh/)).toBeVisible();

  const care = panes.getByRole("region", { name: "Entretien et automatisations" });
  await care.getByText("Ajouter une condition d'entretien").click();
  await care.getByLabel("Quoi").fill("Vérifier la toiture (test)");
  await care.getByLabel("Tous les … jours").fill("30");
  await care.getByRole("button", { name: "Ajouter" }).click();
  await expect(care.getByText("Vérifier la toiture (test)")).toBeVisible();
  await expect(care.getByText("chaque mois", { exact: false })).toBeVisible();
  await care.getByRole("button", { name: "Fait" }).click();
  await expect(status("C'est noté.")).toBeVisible();

  await page.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Électricité" }).click();
  const side = page.getByRole("complementary", { name: "Réseau : Électricité" });
  await expect(side.getByText("Consommé")).toBeVisible();
  await expect(side.getByRole("button", { name: /Maison \(test\)/ })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("plan 3D : une rigole tracée et sa pente, deux chauffages comparés", async () => {
  await page.getByRole("button", { name: "Fermer tout" }).click();
  // Le rechargement du deuxième parcours a quitté le mode édition.
  await page.getByRole("button", { name: "Modifier le plan" }).click();
  await editor().getByRole("button", { name: "Tracer" }).click();
  await clickStage(-220, 160);
  await clickStage(-60, 200);
  await editor()
    .getByRole("button", { name: /Terminer \(2 points\)/ })
    .click();
  await expect(status("Ligne tracée.")).toBeVisible();

  await page.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Eau" }).click();
  const water = page.getByRole("complementary", { name: "Réseau : Eau" });
  await expect(water.getByText("Pente des rigoles")).toBeVisible();
  // Terrain plat : la rigole ne remonte pas, mais l'eau risque de stagner.
  await expect(water.getByText("très plat", { exact: false })).toBeVisible();

  await page.getByRole("group", { name: "Vue" }).getByRole("button", { name: "Chaleur" }).click();
  const heat = page.getByRole("complementary", { name: "Réseau : Chaleur" });
  // Le formulaire reste ouvert d'un ajout à l'autre.
  await heat.getByText("Ajouter une option").click();
  for (const [kind, install] of [
    ["Pompe à chaleur air-eau", "12000"],
    ["Poêle à bois", "4500"],
  ] as const) {
    await heat.getByLabel("Sorte").selectOption({ label: kind });
    await heat.getByLabel("Installation (€)").fill(install);
    await heat.getByRole("button", { name: "Ajouter" }).click();
    await expect(heat.getByRole("row", { name: new RegExp(kind) })).toBeVisible();
  }
  await expect(heat.getByText("le moins cher")).toBeVisible();
  await heat.getByRole("button", { name: "Choisir Poêle à bois" }).click();
  await expect(heat.getByRole("row", { name: /Poêle à bois · choisi/ })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("plan 3D : une pièce retirée du plan, puis remise", async () => {
  await page.getByRole("button", { name: "Ouvrir Pièce 1" }).click();
  await editor().getByRole("button", { name: "Retirer du plan" }).click();
  await expect(status("Partie retirée du plan")).toBeVisible();
  await expect(page.getByRole("row", { name: /Pièce 1/ })).toHaveCount(0);
  await editor().getByText("Parties retirées (1)").click();
  await editor().getByRole("button", { name: "Remettre Pièce 1 sur le plan" }).click();
  await expect(status("Partie remise sur le plan.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Pièce 1/ })).toBeVisible();
});

test("plan 3D : sur téléphone, consultation et fenêtres empilées sous la vue", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Modifier le plan" })).toBeHidden();
  await page.getByRole("button", { name: "Ouvrir Maison (test)" }).click();
  const overview = page.getByRole("region", { name: "Fenêtres de Maison (test)" }).getByRole("region", { name: "Aperçu" });
  await expect(overview).toBeVisible();
  await expect(overview).toHaveCSS("position", "static");
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("maison : un compteur de Home Assistant se relie au plan sans taper d'identifiant", async () => {
  // Délié d'abord : on refait le lien depuis la page Maison, en deux choix.
  await pool.query(`UPDATE homestead_flows SET ha_entity_id = NULL WHERE ha_entity_id = 'sensor.compteur_electricite'`);
  await page.goto("/maison");
  await expect(page.getByRole("region", { name: "Ajouter un appareil connecté" })).toBeVisible();
  const sensors = page.getByRole("region", { name: /Capteurs/ });
  await sensors.getByText("Relier au plan").click();
  await sensors.getByLabel("Partie du plan pour Compteur électrique").selectOption({ label: "Maison (test)" });
  await sensors.getByRole("button", { name: /Relier à : Électricité/ }).click();
  await expect(sensors.getByText("Relié au plan : Électricité · Maison (test)")).toBeVisible();
  // Une température n'est ni de l'électricité ni de l'eau : rien à relier.
  await expect(sensors.getByText("Relier au plan")).toHaveCount(0);
  await expectNoA11yViolations(page);
});

test("plan 3D : le rendu soigné est le rendu par défaut, se coupe d'un bouton et le choix se retient sur l'appareil", async () => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/homestead/plan");
  await expect(canvas()).toBeVisible();
  const fine = page.getByRole("button", { name: "Rendu soigné" });
  await expect(fine).toHaveAttribute("aria-pressed", "true");
  if (process.env.SYLAS_E2E_CAPTURES) await canvas().screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan-rendu-soigne.png` });
  await fine.click();
  await expect(fine).toHaveAttribute("aria-pressed", "false");
  // La vue reste là, redessinée sans le ciel ni les matières.
  await expect(canvas()).toBeVisible();
  if (process.env.SYLAS_E2E_CAPTURES) await canvas().screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan-rendu-simple.png` });
  await page.reload();
  await expect(page.getByRole("button", { name: "Rendu soigné" })).toHaveAttribute("aria-pressed", "false");
  await expectNoA11yViolations(page);
  // Remis comme avant pour les parcours suivants.
  await page.getByRole("button", { name: "Rendu soigné" }).click();
  await expect(page.getByRole("button", { name: "Rendu soigné" })).toHaveAttribute("aria-pressed", "true");
});
