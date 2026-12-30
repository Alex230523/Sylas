import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/** Inventaire › Consommables (30/12/2026) : ajouter, entamer, alerte sous le seuil, racheter. Article fictif, retiré à la fin. */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const NAME = "Têtes de brosse (e2e-conso)";

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1280, height: 900 },
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM notifications WHERE item_id IN (SELECT id FROM items WHERE title = $1)`, [NAME]).catch(() => {});
  await pool?.query(`DELETE FROM items WHERE title = $1`, [NAME]).catch(() => {});
  await pool?.query(`DELETE FROM capture_tokens WHERE label LIKE 'Bouton e2e-conso%'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("consommables : ajouter par « + », entamer jusqu'au seuil, l'alerte, racheter", async () => {
  await page.goto("/inventaire/consommables");
  await expect(page.getByRole("heading", { name: "Consommables", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Inventaire" }).getByRole("link", { name: "Consommables" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Ajouter un consommable", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Ajouter un consommable" });
  await add.getByLabel("Consommable", { exact: true }).fill(NAME);
  await add.getByLabel("Il en reste", { exact: true }).fill("3");
  await expect(add.getByLabel("Me prévenir quand il en reste (vide : jamais)")).toHaveValue("2");
  await add.getByLabel("Compté en (facultatif)").fill("tête");
  await add.getByLabel("Rangé où (facultatif)").fill("Salle de bain");
  await expectNoA11yViolations(page);
  await add.getByRole("button", { name: "Ajouter le consommable" }).click();
  await expect(add.getByText("Consommable ajouté.")).toBeVisible();
  await page.keyboard.press("Escape");

  const stock = page.getByRole("region", { name: /^En stock/ });
  await expect(stock.getByRole("listitem").filter({ hasText: NAME })).toContainText("3 têtes");
  await expect(stock.getByRole("listitem").filter({ hasText: NAME })).toContainText("Alerte à 2 ou moins · Salle de bain");

  // Une tête entamée : il en reste 2, le seuil. L'article passe sous « À racheter », et la notification part sans son nom.
  await page.getByRole("button", { name: `J'en entame un : ${NAME}` }).click();
  const low = page.getByRole("region", { name: /^À racheter/ });
  await expect(low.getByRole("listitem").filter({ hasText: NAME })).toContainText("2 têtes");
  await expect
    .poll(
      async () =>
        (await pool.query(`SELECT n.title FROM notifications n JOIN items i ON i.id = n.item_id WHERE i.title = $1`, [NAME])).rows,
    )
    .toEqual([{ title: "Un consommable est presque fini" }]);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/consommables.png`, fullPage: true });

  // Jusqu'à zéro : le bouton s'éteint, on ne retire pas ce qu'on n'a plus.
  await page.getByRole("button", { name: `J'en entame un : ${NAME}` }).click();
  await expect(low.getByRole("listitem").filter({ hasText: NAME })).toContainText("1 tête");
  await page.getByRole("button", { name: `J'en entame un : ${NAME}` }).click();
  await expect(low.getByRole("listitem").filter({ hasText: NAME })).toContainText("0 tête");
  await expect(page.getByRole("button", { name: `J'en entame un : ${NAME}` })).toBeDisabled();

  // Modifier le stock d'un coup (une boîte de six rachetée) : retour « En stock ».
  await page.getByRole("button", { name: `Modifier : ${NAME}` }).click();
  const edit = page.getByRole("dialog", { name: "Modifier le consommable" });
  await edit.getByLabel("Il en reste", { exact: true }).fill("6");
  await edit.getByRole("button", { name: "Enregistrer le consommable" }).click();
  await expect(edit).toBeHidden();
  await expect(stock.getByRole("listitem").filter({ hasText: NAME })).toContainText("6 têtes");
  await page.getByRole("button", { name: `Racheté : +1 : ${NAME}` }).click();
  await expect(stock.getByRole("listitem").filter({ hasText: NAME })).toContainText("7 têtes");
});

test("QR code : la page d'un consommable (celle que le QR ouvre) et la feuille d'étiquettes", async () => {
  await page.goto("/inventaire/consommables");
  await page.getByRole("link", { name: NAME }).click();
  await expect(page.getByRole("heading", { name: NAME, level: 1 })).toBeVisible();
  const id = page.url().split("/").pop()!;
  await expect(page.getByText("Il en reste 7 têtes")).toBeVisible();
  await expect(page.getByRole("img", { name: `QR code de ${NAME}` })).toBeVisible();
  // Ouvrir la page ne retire rien : c'est le bouton qui retire.
  expect((await pool.query(`SELECT quantity FROM consumables WHERE item_id = $1`, [id])).rows[0].quantity).toBe(7);
  await page.getByRole("button", { name: `J'en entame un : ${NAME}` }).click();
  await expect(page.getByText("Il en reste 6 têtes")).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/consommable-qr.png`, fullPage: true });

  await page.getByRole("link", { name: "Imprimer toutes les étiquettes" }).click();
  await expect(page.getByRole("heading", { name: "Étiquettes des consommables", level: 1 })).toBeVisible();
  const label = page.getByRole("list", { name: "Étiquettes" }).getByRole("listitem").filter({ hasText: NAME });
  await expect(label.getByRole("img", { name: `QR code de ${NAME}` })).toBeVisible();
  await expect(label).toContainText("Salle de bain");
  await expect(page.getByRole("button", { name: "Imprimer les étiquettes" })).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/consommables-etiquettes.png`, fullPage: true });

  // Le bouton physique : un jeton « consommables » retire 1, et rien d'autre ; un double appui ne compte qu'une fois.
  await page.goto(`/inventaire/consommables/${id}`);
  await expect(page.getByRole("region", { name: "Bouton physique" }).getByText(`{"id":"${id}"}`)).toBeVisible();
  const made = async (scope: "consommables" | "sport") =>
    (await createCaptureToken(pool, { label: `Bouton e2e-conso (${scope})`, scope }, "owner")).token;
  const [button, wrong] = [await made("consommables"), await made("sport")];
  const press = (token: string, data: unknown) =>
    page.request.post("/api/capture/consommable", { headers: { authorization: `Bearer ${token}` }, data });
  expect((await press(wrong, { id })).status()).toBe(401);
  expect((await press("", { id })).status()).toBe(401);
  expect((await press(button, { id: "00000000-0000-4000-8000-000000000000" })).status()).toBe(404);
  expect((await press(button, { id, delta: 50 })).status()).toBe(200);
  const first = await pool.query(`SELECT quantity FROM consumables WHERE item_id = $1`, [id]);
  expect(first.rows[0].quantity).toBe(5);
  const twice = await press(button, { id });
  expect(await twice.json()).toMatchObject({ ok: true, repeated: true, quantity: 5, message: "Appui déjà noté." });
  expect((await pool.query(`SELECT quantity FROM consumables WHERE item_id = $1`, [id])).rows[0].quantity).toBe(5);
  await page.reload();
  await expect(page.getByText("Il en reste 5 têtes")).toBeVisible();
  // Une adresse inventée ne montre rien.
  expect((await page.goto("/inventaire/consommables/00000000-0000-4000-8000-000000000000"))!.status()).toBe(404);
});
test("logements : un onglet par logement, ranger un consommable, le retrouver sous son logement", async () => {
  await page.goto("/inventaire/consommables");
  const card = page.getByRole("listitem").filter({ hasText: NAME });
  await card.getByLabel(`Rangé dans : ${NAME}`).selectOption({ label: "Chez moi" });
  await expect(card.getByText("Logement enregistré.")).toBeVisible();

  await page.getByRole("navigation", { name: "Inventaire" }).getByRole("link", { name: "Logements" }).click();
  await expect(page.getByRole("heading", { name: "Logements", level: 1 })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Logement", exact: true });
  await expect(tabs.getByRole("link", { name: /^Chez moi/ })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: /^Homestead/ })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Consommables : Chez moi/ })).toContainText(NAME);
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: `${folder}/logements.png`, fullPage: true });

  // Déplacé au Homestead depuis l'onglet : il quitte « Chez moi ».
  await page.getByLabel(`Rangé dans : ${NAME}`).selectOption({ label: "Homestead" });
  await expect(page.getByRole("region", { name: /^Consommables : Chez moi/ })).not.toContainText(NAME);
  await tabs.getByRole("link", { name: /^Homestead/ }).click();
  await expect(page.getByRole("region", { name: /^Consommables : Homestead/ })).toContainText(NAME);
});
