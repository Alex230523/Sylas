import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Documents : « SYLAS propose » au dépôt, d'après le nom du fichier. Rien n'est déposé ici : le test s'arrête
 * avant l'envoi, la proposition se calcule dans le navigateur.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const pdf = (name: string) => ({
  name,
  mimeType: "application/pdf",
  buffer: Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n"),
});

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
  // La connexion récente posée pour le coffre est retirée : les parcours suivants repartent d'une session ancienne.
  await pool?.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("coffre : catégorie, titre, date et échéance proposés, remplis seulement après « Appliquer »", async () => {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  await page.goto("/documents");
  const vault = page.locator("form").filter({ has: page.getByRole("button", { name: "Ranger dans le coffre" }) });
  await vault.getByLabel("Fichier (PDF ou photo, 20 Mo au plus)").setInputFiles(pdf("Garantie_perceuse_2026-01-12.pdf"));
  const note = vault.getByRole("status").filter({ hasText: "SYLAS propose" });
  await expect(note).toContainText("catégorie « Garantie »");
  await expect(note).toContainText("titre « Garantie perceuse »");
  await expect(note).toContainText("date du 12 janv. 2026");
  await expect(note).toContainText("échéance le 12 janv. 2028");
  await expect(note).toContainText("à vérifier");
  // Rien n'est rempli tant qu'Alex n'a pas validé.
  await expect(vault.getByLabel("Titre")).toHaveValue("");
  await expect(vault.getByLabel("Catégorie")).toHaveValue("identite");
  await expectNoA11yViolations(page);
  if (folder) await vault.screenshot({ path: `${folder}/documents-proposition.png` });
  await note.getByRole("button", { name: "Appliquer" }).click();
  await expect(vault.getByLabel("Titre")).toHaveValue("Garantie perceuse");
  await expect(vault.getByLabel("Catégorie")).toHaveValue("garantie");
  await expect(vault.getByLabel("Date du document")).toHaveValue("2026-01-12");
  await expect(vault.getByLabel("Expire le")).toHaveValue("2028-01-12");
  await expect(note).toHaveCount(0);

  // « Ignorer » laisse le formulaire tel quel ; un nom d'appareil photo ne propose rien.
  await vault.getByLabel("Fichier (PDF ou photo, 20 Mo au plus)").setInputFiles(pdf("facture-salle.pdf"));
  await note.getByRole("button", { name: "Ignorer" }).click();
  await expect(note).toHaveCount(0);
  await expect(vault.getByLabel("Catégorie")).toHaveValue("garantie");
  await vault.getByLabel("Fichier (PDF ou photo, 20 Mo au plus)").setInputFiles(pdf("IMG_4521.pdf"));
  await expect(note).toHaveCount(0);
});

test("déposer : un passeport est proposé en « Papiers d'identité », que Claude ne lit jamais", async () => {
  await page.goto("/deposer");
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Déposer", exact: true }) });
  await form.locator("input[type=file]").setInputFiles(pdf("Passeport Démo.pdf"));
  const note = form.getByRole("status").filter({ hasText: "SYLAS propose" });
  await expect(note).toContainText("catégorie « Papiers d'identité »");
  const read = form.getByRole("checkbox");
  await expect(read).toBeEnabled();
  await note.getByRole("button", { name: "Appliquer" }).click();
  await expect(form.getByLabel("Catégorie")).toHaveValue("identite");
  await expect(form.getByLabel("Titre (facultatif)")).toHaveValue("Passeport Démo");
  // La catégorie sensible coupe la lecture par Claude.
  await expect(read).toBeDisabled();
  await expect(read).not.toBeChecked();
  await expectNoA11yViolations(page);
});

test("réglages : laisser Claude lire les papiers d'identité se coche à la main, connexion récente exigée", async () => {
  const stored = async () => (await pool.query<{ on: boolean }>(`SELECT read_identity_documents AS on FROM ai_settings`)).rows[0]!.on;
  try {
    // Éteint par défaut ; sans connexion récente, la case n'est même pas proposée.
    expect(await stored()).toBe(false);
    await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
    await page.goto("/reglages/documents");
    const panel = page.getByRole("region", { name: "Lecture par Claude" });
    await expect(panel).toContainText("ton nom, ta date de naissance et ton adresse, non");
    await expect(panel.getByRole("checkbox")).toHaveCount(0);

    await pool.query(`UPDATE "session" SET "createdAt" = now()`);
    await page.reload();
    const box = panel.getByRole("checkbox", { name: "Laisser Claude lire mes papiers d'identité (PDF)" });
    await expect(box).not.toBeChecked();
    await expectNoA11yViolations(page);
    await box.check();
    await expect(panel.getByText("Claude peut lire tes papiers d'identité en PDF.")).toBeVisible();
    await expect.poll(stored).toBe(true);
    if (folder) await panel.screenshot({ path: `${folder}/documents-lecture-identite.png` });

    // À « Déposer », un papier d'identité peut alors être lu ; la santé jamais.
    await page.goto("/deposer");
    const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Déposer", exact: true }) });
    await form.getByLabel("Catégorie").selectOption("identite");
    await expect(form.getByRole("checkbox")).toBeEnabled();
    await form.getByLabel("Catégorie").selectOption("sante");
    await expect(form.getByRole("checkbox")).toBeDisabled();

    await page.goto("/reglages/documents");
    await box.uncheck();
    await expect(panel.getByText("Tes papiers d'identité ne partent plus chez Claude.")).toBeVisible();
    await expect.poll(stored).toBe(false);
  } finally {
    await pool.query(`UPDATE ai_settings SET read_identity_documents = false`).catch(() => {});
  }
});
