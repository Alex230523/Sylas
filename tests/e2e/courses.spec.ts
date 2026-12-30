import { createConsumable, getConsumable, moveConsumable } from "@/domains/inventory/consumables";
import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addShoppingItem, setShoppingDone } from "../../src/domains/health/shopping";
import { createPlant } from "../../src/domains/homestead/plants";
import { createItem } from "../../src/lib/items/items";
import { addDays, localDate, zonedTimeToInstant } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Liste de courses : rayons, mode magasin et « souvent achetés ». Articles fictifs, retirés à la fin
 * (la liste et la mémoire des achats).
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const TAG = "(e2e-courses)";
const CONNECTOR = "cal-e2e-courses";
const created: string[] = [];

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
  for (const label of ["Bananes", "Tomates", "Pain", "Café"]) await addShoppingItem(pool, { label: `${label} ${TAG}` }, "owner");
  // Deux achats passés du même article : il devient « souvent acheté ».
  for (let i = 0; i < 2; i++) {
    const milk = await addShoppingItem(pool, { label: `Lait ${TAG}` }, "owner");
    await setShoppingDone(pool, milk.id, true, "owner");
  }
  await pool.query("DELETE FROM shopping_list_items WHERE label = $1", [`Lait ${TAG}`]);
  // Un rendez-vous « courses » après-demain, et une plante à récolter ce mois-ci.
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'icloud-caldav', 'Agenda fictif (e2e-courses)', false, '{}')
     ON CONFLICT DO NOTHING`,
    [CONNECTOR],
  );
  const calendar = (
    await pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name, writable) VALUES ($1, 'https://cal.example.test/e2e-courses/', $2, false)
       ON CONFLICT (connector_id, remote_url) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`,
      [CONNECTOR, `Foyer ${TAG}`],
    )
  ).rows[0]!.id;
  const event = await createItem(pool, { kind: "event", title: `Courses du foyer ${TAG}` }, "owner");
  created.push(event.id);
  // Aujourd'hui, tard : aucun autre parcours ne pose de rendez-vous « courses » avant.
  const start = zonedTimeToInstant(addDays(localDate(), 2), "10:00");
  const end = new Date(start.getTime() + 3_600_000);
  await pool.query(
    `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, recurring) VALUES ($1, $2, $3, $4, '', $5, $6, false)`,
    [event.id, calendar, `/e2e-courses/${event.id}.ics`, `e2e-courses-${event.id}`, start, end],
  );
  await pool.query("INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)", [
    event.id,
    start,
    end,
  ]);
  created.push(
    await createPlant(pool, { name: `Tomates ${TAG}`, status: "planted", harvestMonths: [Number(localDate().slice(5, 7))] }, "owner"),
  );
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM shopping_list_items WHERE label LIKE $1", [`%${TAG}`]).catch(() => {});
  await pool?.query("DELETE FROM shopping_lists WHERE name LIKE $1", [`%${TAG}`]).catch(() => {});
  await pool?.query("DELETE FROM shopping_history WHERE label LIKE $1", [`%${TAG}`]).catch(() => {});
  await pool?.query("DELETE FROM items WHERE id = ANY($1::uuid[])", [created]).catch(() => {});
  await pool?.query("DELETE FROM items WHERE kind IN ('object', 'consumable') AND title LIKE $1", [`%${TAG}`]).catch(() => {});
  await pool?.query("DELETE FROM calendars WHERE connector_id = $1", [CONNECTOR]).catch(() => {});
  await pool?.query("DELETE FROM connectors WHERE id = $1", [CONNECTOR]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const aisle = (name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });

test("les articles sont rangés par rayon ; le rayon se choisit à l'ajout", async () => {
  await page.goto("/courses");
  await expect(aisle("Fruits et légumes").getByRole("checkbox")).toHaveCount(2);
  await expect(aisle("Boulangerie").getByRole("checkbox", { name: `Pain ${TAG}` })).toBeVisible();
  await expect(aisle("Épicerie").getByRole("checkbox", { name: `Café ${TAG}` })).toBeVisible();
  // Les rayons suivent l'ordre du magasin.
  const fruits = (await aisle("Fruits et légumes").boundingBox())!;
  const grocery = (await aisle("Épicerie").boundingBox())!;
  expect(fruits.y).toBeLessThan(grocery.y);
  // Un nom que SYLAS ne connaît pas, rangé à la main.
  await page.getByRole("textbox", { name: "À acheter" }).fill(`Truc ${TAG}`);
  await page.getByText("Préciser la quantité ou le rayon").click();
  await page.getByLabel("Rayon").selectOption({ label: "Maison" });
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(aisle("Maison").getByRole("checkbox", { name: `Truc ${TAG}` })).toBeVisible();
  // Un seul champ pour plusieurs articles : la virgule sépare, le nombre en tête est la quantité, le rayon est deviné.
  await page.getByRole("textbox", { name: "À acheter" }).fill(`2 citrons ${TAG}, 1 kg de riz ${TAG}`);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const lemons = aisle("Fruits et légumes")
    .getByRole("listitem")
    .filter({ hasText: `Citrons ${TAG}` });
  await expect(lemons).toContainText("· 2");
  await expect(
    aisle("Épicerie")
      .getByRole("listitem")
      .filter({ hasText: `Riz ${TAG}` }),
  ).toContainText("· 1 kg");
  await expect(page.getByRole("textbox", { name: "À acheter" })).toHaveValue("");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-rayons-1440.png`, fullPage: true });
});

test("à côté de la liste : prochaines courses de l'agenda, récoltes du potager, liste à copier", async () => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/courses");
  const side = page.getByRole("complementary", { name: "Autour des courses" });
  // À droite de la liste, pas dessous.
  const main = (await page.getByRole("region", { name: "À acheter" }).boundingBox())!;
  expect((await side.boundingBox())!.x).toBeGreaterThan(main.x + main.width - 1);
  const next = side.getByRole("region", { name: "Prochaines courses" });
  await expect(next.getByRole("link", { name: `Courses du foyer ${TAG}` })).toHaveAttribute("href", /\/agenda\/evenements\/[0-9a-f-]{36}$/);
  await expect(next).toContainText("à 10:00");
  const garden = side.getByRole("region", { name: /^Du potager en / });
  await expect(garden).toContainText(`Tomates ${TAG}`);
  await expect(garden).toContainText(`Aussi sur ta liste : Tomates ${TAG}`);
  await side.getByRole("button", { name: "Copier la liste" }).click();
  await expect(side.getByRole("status")).toHaveText("Liste copiée : colle-la où tu veux.");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^Fruits et légumes\n- /);
  expect(copied).toContain(`Boulangerie\n- Pain ${TAG}`);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-autour-1440.png`, fullPage: true });
});

test("souvent achetés : un clic remet l'article sur la liste, et il n'est plus proposé", async () => {
  await page.goto("/courses");
  const often = page.getByRole("region", { name: "Souvent achetés" });
  const button = often.getByRole("button", { name: `Ajouter Lait ${TAG}` });
  expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await button.click();
  await expect(aisle("Frais").getByRole("checkbox", { name: `Lait ${TAG}` })).toBeVisible();
  await expect(page.getByRole("button", { name: `Ajouter Lait ${TAG}` })).toHaveCount(0);
});

test("mode magasin : la liste en grand, on coche d'un doigt, le compte avance", async () => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/courses");
  await page.getByRole("link", { name: "Mode magasin" }).click();
  await expect(page).toHaveURL(/magasin=1/);
  // Ni formulaire ni bouton « Retirer » : seulement la liste.
  await expect(page.getByRole("textbox", { name: "À acheter" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Retirer/ })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Souvent achetés" })).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Autour des courses" })).toHaveCount(0);
  const bread = page.getByRole("checkbox", { name: `Pain ${TAG}` });
  const row = page.locator(".shop-row").filter({ hasText: `Pain ${TAG}` });
  expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(56);
  const progress = page.getByRole("status").filter({ hasText: "dans le panier" });
  const before = Number((await progress.textContent())!.match(/^(\d+) sur/)![1]);
  await bread.check();
  await expect(page.getByRole("region", { name: "Dans le panier" }).getByRole("checkbox", { name: `Pain ${TAG}` })).toBeChecked();
  await expect(progress).toContainText(`${before + 1} sur`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-magasin-390.png`, fullPage: true });
  await page.getByRole("link", { name: "Quitter le mode magasin" }).click();
  await expect(page.getByRole("textbox", { name: "À acheter" })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("listes par magasin : créer une liste, y ranger des articles (menu et glisser), trier, relier à un rendez-vous", async () => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/courses");
  const tabs = page.getByRole("navigation", { name: "Listes de courses" });
  await expect(tabs.getByRole("link", { name: /^Tout/ })).toHaveAttribute("aria-current", "true");
  await expect(tabs.getByRole("link", { name: /^À ranger/ })).toBeVisible();

  // Une liste = un magasin. La créer ouvre la liste.
  const market = `Marché ${TAG}`;
  const create = page.getByRole("form", { name: "Nouvelle liste" });
  await create.getByLabel("Nouvelle liste (un magasin)").fill(market);
  await create.getByRole("button", { name: "Créer la liste" }).click();
  await expect(page).toHaveURL(/liste=[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: `Courses : ${market}` })).toBeVisible();
  const listId = new URL(page.url()).searchParams.get("liste")!;

  // Un article ajouté ici va dans cette liste.
  await page.getByRole("textbox", { name: "À acheter" }).fill(`Yaourt ${TAG}`);
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: `Yaourt ${TAG}` })).toBeVisible();
  await expect(tabs.getByRole("link", { name: new RegExp(`^Marché.*1`) })).toBeVisible();

  // « Tout » : d'un coup, par magasin ; le reste est « À ranger ».
  await tabs.getByRole("link", { name: /^Tout/ }).click();
  await expect(page.getByRole("button", { name: "Par magasin" })).toHaveAttribute("aria-pressed", "true");
  const group = (name: string) => page.getByRole("region", { name: new RegExp(`^${name}`) });
  await expect(group("Marché").getByRole("checkbox", { name: `Yaourt ${TAG}` })).toBeVisible();
  await expect(group("À ranger").getByRole("checkbox", { name: `Tomates ${TAG}` })).toBeVisible();

  // Ranger par le menu de la ligne.
  await page.getByLabel(`Liste de Tomates ${TAG}`).selectOption({ label: market });
  await expect(group("Marché").getByRole("checkbox", { name: `Tomates ${TAG}` })).toBeVisible();

  // Ranger en glissant la ligne sur la pastille de la liste.
  const coffee = page.getByRole("listitem").filter({ has: page.getByRole("checkbox", { name: `Café ${TAG}` }) });
  // On saisit la ligne par son nom : au milieu, le pointeur tomberait sur le menu « Liste ».
  await coffee
    .getByText(`Café ${TAG}`)
    .first()
    .dragTo(tabs.getByRole("link", { name: /^Marché/ }));
  await expect(group("Marché").getByRole("checkbox", { name: `Café ${TAG}` })).toBeVisible();
  await expect(tabs.getByRole("link", { name: /^Marché.*3/ })).toBeVisible();

  // Les autres tris.
  await page.getByRole("button", { name: "Par rayon" }).click();
  await expect(group("Fruits et légumes").getByRole("checkbox", { name: `Tomates ${TAG}` })).toBeVisible();
  await page.getByRole("button", { name: "Ordre d'ajout" }).click();
  await expect(group("Tout").getByRole("checkbox", { name: `Tomates ${TAG}` })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-listes-1440.png`, fullPage: true });

  // Relier la liste au rendez-vous de l'agenda.
  await tabs.getByRole("link", { name: /^Marché/ }).click();
  const settings = page.getByRole("region", { name: "Cette liste" });
  await settings.getByLabel("Rendez-vous relié").selectOption(created[0]!);
  await expect(settings.getByRole("status")).toHaveText("Liste reliée au rendez-vous.");
  await expect(settings.getByRole("link", { name: `Courses du foyer ${TAG}` })).toBeVisible();
  await expect(tabs.getByRole("link", { name: /^Marché/ })).toContainText("à 10:00");
  await expectNoA11yViolations(page);

  // Depuis le rendez-vous : la liste, et un bouton pour l'ouvrir au magasin.
  await settings.getByRole("link", { name: `Courses du foyer ${TAG}` }).click();
  const panel = page.getByRole("region", { name: `Liste de courses : ${market}` });
  await expect(panel).toContainText(`Yaourt ${TAG}`);
  await expect(panel).toContainText(`Café ${TAG}`);
  await expectNoA11yViolations(page);
  await panel.getByRole("link", { name: "Ouvrir au magasin" }).click();
  await expect(page).toHaveURL(new RegExp(`magasin=1&liste=${listId}`));
  // Au magasin : seulement cette liste.
  await expect(page.getByRole("checkbox", { name: `Café ${TAG}` })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: `Bananes ${TAG}` })).toHaveCount(0);

  // L'ordre des rayons de ce magasin : le frais avant les fruits et légumes, ici et au magasin.
  await pool.query("UPDATE shopping_list_items SET list_id = $1 WHERE label = $2", [listId, `Bananes ${TAG}`]);
  await page.goto(`/courses?liste=${listId}`);
  const aisles = () => page.getByRole("region", { name: "À acheter" }).locator("section.aisle h3");
  await expect(aisles().first()).toContainText("Fruits et légumes");
  const order = page.getByRole("region", { name: "Cette liste" }).locator("details", { hasText: "Ordre des rayons" });
  await order.locator("summary").click();
  await order.getByRole("button", { name: "Monter Frais" }).click();
  await expect(order.getByRole("listitem").nth(1)).toContainText("Frais");
  await order.getByRole("button", { name: "Monter Frais" }).click();
  await expect(order.getByRole("listitem").first()).toContainText("Frais");
  await expect(order.getByRole("button", { name: "Monter Frais" })).toBeDisabled();
  await expect(aisles().first()).toContainText("Frais");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-ordre-rayons-1440.png`, fullPage: true });
  await page.goto(`/courses?magasin=1&liste=${listId}`);
  await expect(aisles().first()).toContainText("Frais");
  await page.goto(`/courses?liste=${listId}`);
  await order.locator("summary").click();
  await order.getByRole("button", { name: "Remettre l'ordre habituel" }).click();
  await expect(aisles().first()).toContainText("Fruits et légumes");
  await pool.query("UPDATE shopping_list_items SET list_id = NULL WHERE label = $1", [`Bananes ${TAG}`]);

  // Supprimer la liste : ses articles retournent « À ranger ».
  await page.goto(`/courses?liste=${listId}`);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Supprimer la liste" }).click();
  await expect(page).toHaveURL(/\/courses$/);
  await expect(page.getByRole("navigation", { name: "Listes de courses" }).getByRole("link", { name: /^Marché/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: `Café ${TAG}` })).toBeVisible();
});

test("courses finies : le panier se range, ce qui n'a pas été trouvé reste, un objet part à l'inventaire", async () => {
  for (const label of ["Lampe", "Semoule", "Poivre"]) await addShoppingItem(pool, { label: `${label} ${TAG}` }, "owner");
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/courses?magasin=1");
  await page.getByRole("checkbox", { name: `Lampe ${TAG}` }).check();
  await page.getByRole("checkbox", { name: `Semoule ${TAG}` }).check();
  await page.getByRole("link", { name: "Courses finies" }).click();
  await expect(page).toHaveURL(/fini=1/);

  const panel = page.getByRole("region", { name: "Dans le panier" });
  await expect(panel).toContainText(`Semoule ${TAG}`);
  await expect(panel).toContainText(`Poivre ${TAG}`);
  await expect(panel).toContainText("sur la liste pour la prochaine fois");
  await panel.getByRole("checkbox", { name: new RegExp(`objet à garder : Lampe`) }).check();
  await expect(panel).toContainText("1 article sera ajouté aux objets de l'inventaire");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-finies-390.png`, fullPage: true });

  await panel.getByRole("button", { name: "Ranger" }).click();
  await expect(page).toHaveURL(/\/courses$/);
  await expect(page.getByRole("checkbox", { name: `Poivre ${TAG}` })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: `Semoule ${TAG}` })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: `Lampe ${TAG}` })).toHaveCount(0);
  const objects = await pool.query<{ purchased_on: string | null }>(
    `SELECT o.purchased_on::text FROM items i JOIN inventory_objects o ON o.item_id = i.id WHERE i.title = $1`,
    [`Lampe ${TAG}`],
  );
  expect(objects.rows).toHaveLength(1);
  expect(objects.rows[0]!.purchased_on).not.toBeNull();
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("stock bas : le consommable arrive « à ranger », et « Courses finies » le remet en stock", async () => {
  const id = await createConsumable(pool, { name: `Éponges ${TAG}`, quantity: 3, alertAt: 2 }, "owner");
  await moveConsumable(pool, id, { delta: -1 }, "owner");
  await page.goto("/courses?liste=a-ranger");
  const row = page.locator(".shop-row").filter({ hasText: `Éponges ${TAG}` });
  await expect(row).toContainText("ajouté par SYLAS (stock bas)");

  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto("/courses?magasin=1&liste=a-ranger");
  await page.getByRole("checkbox", { name: `Éponges ${TAG}` }).check();
  await page.getByRole("link", { name: "Courses finies" }).click();
  const panel = page.getByRole("region", { name: "Dans le panier" });
  // Un consommable se remet en stock : pas de case « objet à garder » pour lui.
  await expect(panel.getByRole("checkbox", { name: /objet à garder : Éponges/ })).toHaveCount(0);
  await panel.getByRole("spinbutton", { name: /Remis en stock : Éponges/ }).fill("4");
  await expect(panel).toContainText("1 consommable remonte en stock");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/courses-finies-stock-390.png`, fullPage: true });
  await panel.getByRole("button", { name: "Ranger" }).click();
  await expect(page).toHaveURL(/\/courses\?liste=a-ranger$/);
  await expect(page.getByRole("checkbox", { name: `Éponges ${TAG}` })).toHaveCount(0);
  expect(await getConsumable(pool, id)).toMatchObject({ quantity: 6, low: false });
  await page.setViewportSize({ width: 1440, height: 1000 });
});
