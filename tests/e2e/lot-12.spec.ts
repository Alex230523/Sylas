import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 12 (bibliothèque en 3D) : « Chez moi » dessiné dans le même
 * atelier (un logement posé dans la vue, une pièce, un meuble redécoupé) ;
 * des livres rangés à la main, puis par le pré-tri ; un genre proposé et
 * validé ; un meuble vu de près (3D et liste) où un livre se déplace, une
 * étagère reçoit un genre et un livre scanné se pose au bout ; la fiche d'un
 * livre qui dit où il est ; puis le téléphone. Données fictives ; aucun appel
 * à Open Library (le livre scanné est déjà dans la bibliothèque).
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
const status = (text: string | RegExp) => page.getByRole("status").filter({ hasText: text });
const ISBN = "9782999990128";

test("chez moi : un logement, une pièce et un meuble dans le même atelier", async () => {
  await page.goto("/maison/plan");
  await expect(page.getByRole("heading", { name: "Plan 3D de chez moi", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Chez moi" }).getByRole("link", { name: "Plan 3D" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  // Ni réseaux ni soleil chez moi.
  await expect(page.getByRole("group", { name: "Vue" })).toHaveCount(0);
  await expect(page.getByLabel("Heure du soleil")).toHaveCount(0);
  await expect(canvas()).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Modifier le plan" }).click();
  await expect(editor().getByRole("button", { name: "Relief" })).toHaveCount(0);
  await expect(editor().getByRole("button", { name: "Piscine naturelle" })).toHaveCount(0);
  await editor().getByRole("button", { name: "Bâtiment", exact: true }).click();
  const box = (await canvas().boundingBox())!;
  await canvas().click({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect(status("Partie posée.")).toBeVisible();
  await expect(editor().getByLabel("Espace du Homestead")).toHaveCount(0);
  await editor().getByRole("button", { name: "Ajouter une pièce : Rez-de-chaussée" }).click();
  await expect(status("Pièce ajoutée.")).toBeVisible();

  await page.getByRole("button", { name: "Ouvrir Pièce 1" }).click();
  await editor().getByRole("button", { name: "Ajouter un meuble" }).click();
  await expect(status(/Meuble ajouté/)).toBeVisible();
  await page.getByRole("button", { name: "Ouvrir Meuble 1" }).click();
  const shelves = editor().getByRole("region", { name: "Étagères" });
  await shelves.getByLabel("Colonnes").fill("2");
  await shelves.getByLabel("Étagères par colonne").fill("4");
  await shelves.getByRole("button", { name: "Redécouper" }).click();
  await expect(status(/Découpe enregistrée/)).toBeVisible();
  const panes = page.getByRole("region", { name: "Fenêtres de Meuble 1" });
  await expect(panes.getByRole("region", { name: "Rangement" })).toContainText("8 étagères");
  await expectNoA11yViolations(page);
});

test("bibliothèque : ranger à la main, valider un genre, pré-trier par genre", async () => {
  for (const book of [
    { title: "Roman e2e", authors: ["Autrice Exemple"], pages: 300, genre: "novel" },
    { title: "Polar e2e", authors: ["Auteur Fictif"], pages: 250, genre: "crime" },
    { title: "Jardin e2e", authors: ["Botaniste Exemple"], pages: 180 },
    { title: "Scanné e2e", authors: ["Autrice Exemple"], pages: 200, isbn: ISBN, genre: "novel" },
  ]) {
    expect((await page.request.post("/api/inventaire/livres", { data: book, headers: { origin: E2E_BASE_URL } })).ok()).toBe(true);
  }
  // Ce que ferait le worker : une proposition de genre à valider.
  await pool.query(
    `UPDATE books b SET genre_proposal = 'nature', genre_source = 'claude' FROM items i WHERE i.id = b.item_id AND i.title = 'Jardin e2e'`,
  );

  await page.goto("/inventaire/bibliotheque");
  await expect(page.getByRole("heading", { name: "Bibliothèque", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Maison" }).getByRole("link", { name: "Chez moi" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("link", { name: "Meuble 1", exact: true })).toBeVisible();
  await expectNoA11yViolations(page);

  const toShelve = page.getByRole("region", { name: /^À ranger/ }).last();
  await toShelve.getByLabel("Étagère pour Roman e2e").selectOption({ label: "Meuble 1 (Pièce 1) — Colonne 1, étagère 1" });
  await toShelve.getByRole("button", { name: "Ranger : Roman e2e" }).click();
  // Le livre rangé quitte la liste « À ranger » (et sa ligne avec elle) ; le compteur « Rangés » le compte.
  await expect(toShelve.getByLabel("Étagère pour Roman e2e")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Rangés 1" })).toBeVisible();

  const genres = page.getByRole("region", { name: /Genres proposés/ });
  await expect(genres.getByLabel("Genre de Jardin e2e")).toHaveValue("nature");
  await genres.getByRole("button", { name: /^Valider/ }).click();
  await expect(status(/genre\(s\) validé\(s\)/)).toBeVisible();
  expect(
    (await pool.query(`SELECT b.genre FROM books b JOIN items i ON i.id = b.item_id WHERE i.title = 'Jardin e2e'`)).rows[0]?.genre,
  ).toBe("nature");

  await page.getByRole("button", { name: "Proposer un rangement" }).click();
  const preview = page.getByRole("region", { name: "Aperçu du rangement" });
  await expect(preview).toContainText("Polar e2e");
  await expect(preview).not.toContainText("Roman e2e");
  await page.getByRole("button", { name: "Appliquer ce rangement" }).click();
  await expect(status(/Rangement appliqué/)).toBeVisible();
  const placed = await pool.query(
    `SELECT i.title FROM placements p JOIN items i ON i.id = p.item_id WHERE p.site = 'home' AND i.title LIKE '%e2e'`,
  );
  expect(placed.rows.map((r) => r.title).sort()).toEqual(["Jardin e2e", "Polar e2e", "Roman e2e", "Scanné e2e"]);
});

test("un meuble de près : la 3D et la liste, déplacer un livre, le genre d'une étagère, scanner", async () => {
  await page.goto("/inventaire/bibliotheque");
  await page.getByRole("link", { name: "Meuble 1", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Meuble 1", level: 1 })).toBeVisible();
  await expect(page.locator(".bookcase-stage canvas")).toBeVisible();
  const first = page.getByRole("article", { name: "Colonne 1, étagère 1" });
  await expect(first).toContainText("Roman e2e");
  await expectNoA11yViolations(page);

  await first.getByRole("button", { name: "Roman e2e" }).click();
  const side = page.getByRole("complementary", { name: "Livre ou objet choisi" });
  await expect(side.getByRole("heading", { name: "Roman e2e" })).toBeVisible();
  await side.getByLabel("Déplacer vers").selectOption({ label: "Meuble 1 (Pièce 1) — Colonne 2, étagère 1" });
  await side.getByLabel(/^Rang/).fill("1");
  await side.getByRole("button", { name: "Déplacer" }).click();
  await expect(status("Déplacé.")).toBeVisible();
  const target = page.getByRole("article", { name: "Colonne 2, étagère 1" });
  await expect(target.getByRole("listitem").first()).toContainText("Roman e2e");

  await target.getByLabel("Genre de Colonne 2, étagère 1").selectOption({ label: "Histoire" });
  await expect
    .poll(
      async () =>
        (
          await pool.query(
            `SELECT s.genre FROM furniture_shelves s JOIN homestead_parts p ON p.id = s.part_id
              WHERE p.name = 'Meuble 1' AND p.site = 'home' AND p.archived_at IS NULL AND s.col = 1 AND s.row = 0`,
          )
        ).rows[0]?.genre,
    )
    .toBe("history");

  await page.getByText("Je range une étagère (scanner de gauche à droite)").click();
  const scan = page.locator("details").filter({ hasText: "Je range une étagère" });
  await scan.getByRole("combobox").selectOption({ label: "Colonne 2, étagère 4" });
  await scan.getByLabel("ISBN").fill(ISBN);
  await scan.getByRole("button", { name: "Poser au bout" }).click();
  await expect(scan.getByRole("listitem").first()).toContainText(/Scanné e2e → rang \d+/);
  await expect(page.getByRole("article", { name: "Colonne 2, étagère 4" })).toContainText("Scanné e2e");
});

test("la fiche d'un livre dit où il est, dans chaque maison", async () => {
  const id = (await pool.query<{ id: string }>(`SELECT id FROM items WHERE title = 'Roman e2e' AND archived_at IS NULL`)).rows[0]!.id;
  await page.goto(`/inventaire/livres/${id}`);
  const places = page.getByRole("region", { name: "Emplacements" });
  await expect(places).toContainText("Chez moi : Meuble 1 (Pièce 1) · Colonne 2, étagère 1, rang 1");
  await expect(places).toContainText("Homestead : pas encore rangé");
  await page.getByLabel("Reliure (donne la hauteur)").selectOption({ label: "Relié" });
  await page.getByRole("button", { name: "Enregistrer le livre" }).click();
  await expect(status("Livre enregistré.")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("sur téléphone, la bibliothèque et un meuble se lisent sans déborder", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/inventaire/bibliotheque", "/maison/plan"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
  await page.goto("/inventaire/bibliotheque");
  await page.getByRole("link", { name: "Meuble 1", exact: true }).click();
  await expect(page.getByRole("article", { name: "Colonne 2, étagère 1" })).toContainText("Roman e2e");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});
