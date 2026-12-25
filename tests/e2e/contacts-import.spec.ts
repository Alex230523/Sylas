import { expect, test, type Page } from "@playwright/test";
import { createPerson } from "../../src/domains/crm/people";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Étape 16D : importer des contacts depuis un fichier. Aperçu, colonne corrigée, doublon complété, nouveaux choisis un à un,
 * import, annulation. Données fictives ; rien ne part vers iCloud.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let known = "";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/import-${name}.png`, fullPage: true });
};
const people = async () =>
  (
    await pool.query<{ title: string }>(
      `SELECT i.title FROM crm_people p JOIN items i ON i.id = p.item_id WHERE i.archived_at IS NULL AND p.family_name = 'e2e-16d' ORDER BY i.title`,
    )
  ).rows.map((r) => r.title);
const choose = (name: string, text: string) =>
  page.getByLabel("Fichier Excel (.xlsx), CSV ou vCard (.vcf)").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });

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
  known = (
    await createPerson(
      pool,
      { givenName: "Léa", familyName: "e2e-16d", emails: [{ label: null, value: "lea-16d@example.test" }], inICloud: false },
      "owner",
    )
  ).id;
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM items WHERE id IN (SELECT item_id FROM crm_people WHERE family_name = 'e2e-16d')`).catch(() => {});
  await pool?.query(`DELETE FROM crm_imports`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("de l'annuaire à l'aperçu : colonne corrigée, doublon reconnu, rien d'écrit", async () => {
  await page.goto("/contacts");
  await page.getByRole("link", { name: "Importer", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Importer des contacts" })).toBeVisible();
  await expectNoA11yViolations(page);
  await choose("photo.png", "\u0000\u0000binaire\u0000");
  await expect(page.getByRole("alert").filter({ hasText: "Choisis un fichier Excel" })).toBeVisible();
  await choose(
    "club.csv",
    [
      "Prénom;Nom;Rôle au club;Mail;GSM",
      "Léa;e2e-16d;Coach;LEA-16D@example.test;470 12 34 56",
      "Zoé;e2e-16d;Joueuse;zoe-16d@example.test;",
      "Max;e2e-16d;Joueur;max-16d@example.test;",
      ";;;;0470 99 99 99",
    ].join("\n"),
  );
  await expect(page.getByText("2 nouveaux, 1 à décider, 1 sans nom.")).toBeVisible();
  await page.getByText("4 colonnes lues sur 5 : vérifier ou corriger").click();
  await page.getByLabel("Rôle au club").selectOption({ label: "Fonction" });
  await expect(page.getByText("5 colonnes lues sur 5 : vérifier ou corriger")).toBeVisible();
  const doubt = page.getByRole("region", { name: "À décider" }).getByRole("listitem");
  await expect(doubt).toContainText(
    "Déjà dans tes contacts : Léa e2e-16d (même adresse mail, même nom). À ajouter : fonction, 0470 12 34 56.",
  );
  await expect(page.getByRole("region", { name: "Nouveaux" }).getByRole("listitem").first()).toContainText("Joueuse");
  await expectNoA11yViolations(page);
  await capture("apercu");
  expect(await people()).toEqual(["Léa e2e-16d"]);
});

test("importer ce qui est choisi, puis annuler : la fiche complétée garde ses ajouts", async () => {
  await page.getByLabel("Que faire de Léa e2e-16d, ligne 2").selectOption({ label: "Compléter la fiche" });
  await page.getByRole("region", { name: "Nouveaux" }).getByRole("checkbox", { name: /Max/ }).uncheck();
  await page.getByLabel(/^Étiquette à poser/).fill("Club-16d");
  await page.getByRole("button", { name: "Importer : 1 à créer, 1 à compléter" }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 contact créé, 1 fiche complétée, 2 lignes laissées de côté." })).toBeVisible();
  expect(await people()).toEqual(["Léa e2e-16d", "Zoé e2e-16d"]);
  expect((await pool.query(`SELECT job_title FROM crm_people WHERE item_id = $1`, [known])).rows[0].job_title).toBe("Coach");
  await capture("resultat");
  await page.getByRole("link", { name: "Voir mes contacts" }).click();
  await expect(page.getByRole("heading", { level: 2, name: /· 1 personne$/ })).toBeVisible();

  await page.goto("/contacts/importer");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: /^Annuler l'import/ }).click();
  await expect(page.getByRole("status").filter({ hasText: "1 contact retiré." })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Annuler l'import/ })).toHaveCount(0);
  expect(await people()).toEqual(["Léa e2e-16d"]);
});

test("une vCard sur téléphone, en sombre : pas d'étape « colonnes »", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/contacts/importer");
  await choose(
    "carte.vcf",
    "BEGIN:VCARD\r\nVERSION:3.0\r\nN:e2e-16d;Inès;;;\r\nFN:Inès e2e-16d\r\nTEL;TYPE=CELL:+32 470 00 00 01\r\nEND:VCARD\r\n",
  );
  await expect(page.getByRole("heading", { name: "2. Les contacts" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Les colonnes/ })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /Inès/ })).toBeChecked();
  await expectNoA11yViolations(page);
  await capture("telephone");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Abandonner" }).click();
  await expect(page.getByRole("heading", { name: "2. Les contacts" })).toHaveCount(0);
  expect(await people()).toEqual(["Léa e2e-16d"]);
});
