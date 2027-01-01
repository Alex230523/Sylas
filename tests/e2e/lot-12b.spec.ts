import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { openOnly } from "./fenetres";

/**
 * Parcours du lot 12B (objets dans les meubles, déménagement) : une
 * sous-catégorie ajoutée, un objet fragile saisi avec ses mesures et rangé
 * depuis sa fiche ; une table posée dans le plan de « Chez moi », qui devient
 * un objet de l'inventaire et reçoit un objet sur son dessus ; le plan de
 * déménagement (carton fragile, objet trop grand) ; puis le téléphone.
 * Données fictives ; le décor (logement, pièces, meubles) est posé par l'API
 * pour ne dépendre d'aucun autre parcours.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const ids: Record<string, string> = {};
const status = (text: string | RegExp) => page.getByRole("status").filter({ hasText: text });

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
  const post = async (path: string, data: Record<string, unknown>) => {
    const response = await page.request.post(path, { data, headers: { origin: E2E_BASE_URL } });
    expect(response.ok(), `${path} ${await response.text()}`).toBe(true);
    return ((await response.json()) as { id: string }).id;
  };
  ids.flat = await post("/api/homestead/plan/parties", { site: "home", kind: "building", name: "Studio 12B", x: 13, y: 1, w: 6, d: 5 });
  ids.room = await post("/api/homestead/plan/parties", {
    site: "home",
    kind: "room",
    name: "Séjour 12B",
    parentId: ids.flat,
    x: 13,
    y: 1,
    w: 6,
    d: 5,
  });
  ids.case = await post("/api/homestead/plan/parties", {
    site: "home",
    kind: "furniture",
    name: "Étagère 12B",
    parentId: ids.room,
    x: 13.3,
    y: 1.2,
    w: 0.8,
    d: 0.3,
    h: 1,
    layout: { columns: 1, rows: 3 },
  });
  const kiosk = await post("/api/homestead/plan/parties", { kind: "kiosk", name: "Kiosque 12B", x: 4, y: 36 });
  ids.thereCase = await post("/api/homestead/plan/parties", {
    kind: "furniture",
    name: "Vitrine 12B",
    parentId: kiosk,
    x: 4.5,
    y: 36.5,
    w: 1,
    d: 0.4,
    h: 1.8,
    layout: { columns: 1, rows: 4 },
  });
  ids.table = await post("/api/inventaire/objets", { name: "Table de ferme 12B", widthCm: 180, heightCm: 76, depthCm: 85 });
  ids.lamp = await post("/api/inventaire/objets", { name: "Lampe 12B", widthCm: 18, heightCm: 45, depthCm: 18 });
  ids.poster = await post("/api/inventaire/objets", { name: "Affiche 12B", widthCm: 70, heightCm: 100, depthCm: 3 });
});

test.afterAll(async () => {
  await pool?.end();
  await page?.context().close();
});

test("objets : une sous-catégorie, un objet fragile avec ses mesures", async () => {
  await page.goto("/inventaire/objets");
  await expect(page.getByRole("heading", { name: "Inventaire", level: 1 })).toBeVisible();
  await page.getByText("Ranger, renommer, ajouter des catégories").click();
  const categories = page.getByRole("region", { name: /^Catégories/ });
  await categories.getByLabel("Nouvelle catégorie").fill("Pendules 12B");
  await categories.getByLabel("Dans").selectOption({ label: "Antiquité" });
  await categories.getByRole("button", { name: "Ajouter la catégorie" }).click();
  await expect(status("Catégorie ajoutée.")).toBeVisible();
  await expect(categories.getByRole("list", { name: "Sous-catégories de Antiquité" }).getByLabel("Nom de Pendules 12B")).toBeVisible();
  await expectNoA11yViolations(page);

  const form = await openOnly(page, "Ajouter un objet");
  await form.getByLabel("Objet", { exact: true }).fill("Pendule 12B");
  await form.getByLabel("Catégorie").selectOption({ label: "Pendules 12B" });
  await form.getByLabel("Largeur").fill("28");
  await form.getByLabel("Hauteur").fill("40");
  await form.getByLabel("Profondeur").fill("14");
  await form.getByLabel(/^Fragile/).check();
  await form.getByRole("button", { name: "Ajouter l'objet" }).click();
  await expect(page.getByRole("heading", { name: "Pendule 12B", level: 1 })).toBeVisible();
  await expect(page.getByText("Antiquité › Pendules 12B · fragile")).toBeVisible();
  const row = await pool.query(
    `SELECT o.width_cm::text, o.fragile, o.category FROM inventory_objects o JOIN items i ON i.id = o.item_id WHERE i.title = 'Pendule 12B'`,
  );
  expect(row.rows[0]).toMatchObject({ width_cm: "28.0", fragile: true, category: "antiquite" });
});

test("un objet se range depuis sa fiche, dans chaque maison", async () => {
  const places = page.getByRole("region", { name: "Emplacements" });
  await places.getByLabel("Étagère pour Pendule 12B (Chez moi)").selectOption({ label: "Étagère 12B (Séjour 12B) — Étagère 2" });
  await places.getByRole("button", { name: "Ranger : Pendule 12B (Chez moi)" }).click();
  await expect(places).toContainText("Chez moi : Étagère 12B (Séjour 12B) · Étagère 2, rang 1");
  await places.getByLabel("Étagère pour Pendule 12B (Homestead)").selectOption({ label: "Vitrine 12B (Kiosque 12B) — Étagère 1" });
  await places.getByRole("button", { name: "Ranger : Pendule 12B (Homestead)" }).click();
  await expect(places).toContainText("Homestead : Vitrine 12B (Kiosque 12B) · Étagère 1, rang 1");
  await expectNoA11yViolations(page);
});

test("plan de chez moi : une table qui est un objet, avec un objet sur son dessus", async () => {
  await page.goto("/maison/plan");
  await page.getByRole("button", { name: "Modifier le plan" }).click();
  await page.getByRole("button", { name: "Ouvrir Séjour 12B" }).click();
  const editor = page.getByRole("complementary", { name: "Modifier le plan" });
  await editor.getByLabel("Forme du meuble").selectOption({ label: "Table, bureau, console" });
  await editor.getByRole("button", { name: "Ajouter un meuble" }).click();
  await expect(status(/sur son dessus/)).toBeVisible();
  await page.getByRole("button", { name: "Ouvrir Meuble 2" }).click();
  await editor.getByLabel("C'est un objet de l'inventaire").selectOption({ label: "Table de ferme 12B" });
  await editor.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await expect(status("Enregistré.")).toBeVisible();
  await expect(editor.getByRole("region", { name: "Dessus" })).toBeVisible();
  const panes = page.getByRole("region", { name: "Fenêtres de Meuble 2" });
  await expect(panes.getByRole("region", { name: "Rangement" })).toContainText("C'est Table de ferme 12B");
  await expectNoA11yViolations(page);
  const table = await pool.query<{ id: string; furniture_style: string }>(
    `SELECT id, furniture_style FROM homestead_parts WHERE object_id = $1 AND site = 'home'`,
    [ids.table],
  );
  expect(table.rows[0]?.furniture_style).toBe("table");
  ids.tablePart = table.rows[0]!.id;
});

test("un meuble à dessus vu de près : l'objet posé, sa catégorie, sans étagères", async () => {
  const top = await pool.query<{ id: string }>(`SELECT id FROM furniture_shelves WHERE part_id = $1`, [ids.tablePart]);
  expect(top.rows).toHaveLength(1);
  const response = await page.request.post("/api/inventaire/rangement", {
    data: { itemId: ids.lamp, shelfId: top.rows[0]!.id },
    headers: { origin: E2E_BASE_URL },
  });
  expect(response.ok()).toBe(true);
  await page.goto(`/inventaire/bibliotheque/meuble/${ids.tablePart}`);
  await expect(page.getByRole("heading", { name: "Meuble 2", level: 1 })).toBeVisible();
  await expect(page.locator(".bookcase-stage canvas")).toBeVisible();
  const surface = page.getByRole("article", { name: "Dessus" });
  await surface.getByRole("button", { name: "Lampe 12B" }).click();
  const side = page.getByRole("complementary", { name: "Livre ou objet choisi" });
  await expect(side.getByRole("link", { name: "Fiche de l'objet" })).toBeVisible();
  await expect(page.getByText("Je range une étagère (scanner de gauche à droite)")).toHaveCount(0);
  await expectNoA11yViolations(page);
});

test("déménagement : cartons, fragile seul, objet trop grand, meubles", async () => {
  // L'affiche : chez moi sur l'étagère, prévue dans la vitrine du Homestead.
  for (const shelf of [
    `SELECT s.id FROM furniture_shelves s WHERE s.part_id = '${ids.case}' AND s.row = 0`,
    `SELECT s.id FROM furniture_shelves s WHERE s.part_id = '${ids.thereCase}' AND s.row = 3`,
  ]) {
    const shelfId = (await pool.query<{ id: string }>(shelf)).rows[0]!.id;
    expect(
      (
        await page.request.post("/api/inventaire/rangement", { data: { itemId: ids.poster, shelfId }, headers: { origin: E2E_BASE_URL } })
      ).ok(),
    ).toBe(true);
  }
  await page.goto("/inventaire/demenagement");
  await expect(page.getByRole("heading", { name: "Déménagement", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Inventaire" }).getByRole("link", { name: "Déménagement" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const fragile = page.getByRole("article").filter({ hasText: "Pendule 12B" });
  await expect(fragile).toContainText("Fragile");
  await expect(fragile).toContainText("De : Étagère 12B — Séjour 12B");
  await expect(fragile).toContainText("Vers : Vitrine 12B — Kiosque 12B");
  await expect(page.getByRole("region", { name: /^Voyagent tels quels/ })).toContainText("Affiche 12B");
  await expect(page.getByRole("region", { name: /^Sans place prévue au Homestead/ })).toContainText("Lampe 12B");
  await expect(page.getByRole("region", { name: /^Meubles qui déménagent/ })).toContainText("Table de ferme 12B");
  await expect(page.getByRole("button", { name: "Imprimer les étiquettes" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("sur téléphone, le déménagement et les objets se lisent sans déborder", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/inventaire/demenagement", "/inventaire/objets", `/inventaire/bibliotheque/meuble/${ids.tablePart}`]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});
