import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { addDays, localDate } from "../../src/lib/time";
import { handleLowStock } from "../../src/automations/health-reminders";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Parcours du lot 3, dans l'ordre où Alex le vivra : une personne dans le CRM
 * (sans iCloud pendant les tests), son échange noté et son anniversaire ;
 * la zone santé (un complément, la prise du jour confirmée d'un geste, le
 * stock bas qui remplit la liste de courses) ; le coffre chiffré (un PDF
 * déposé, ouvert, avec sa date d'expiration) ; puis le cockpit.
 *
 * Il reprend la session ouverte par tests/e2e/socle.spec.ts. Les zones
 * protégées (santé, coffre) demandent une connexion de moins de 10 minutes :
 * le test la « reconfirme » en rajeunissant la session en base, comme le
 * ferait Face ID (le geste lui-même est testé par le socle).
 */
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const today = localDate();

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;

async function reconfirm() {
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
}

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

test("contacts : une personne créée dans SYLAS, un échange noté, son anniversaire", async () => {
  await page.goto("/contacts?nouvelle=1");
  await expect(page.getByRole("heading", { name: "Contacts", level: 1 })).toBeVisible();
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Créer la personne" }) });
  await form.getByLabel("Prénom").fill("Marie");
  await form.getByLabel("Nom", { exact: true }).fill("Exemple");
  await form.getByLabel("Organisation", { exact: true }).fill("Club Exemple");
  await form.getByRole("button", { name: "Ajouter une adresse" }).click();
  await form.getByLabel("Adresses mail 1").fill("marie@example.test");
  // Anniversaire aujourd'hui (jour et mois) ; un <select> porte ses options dans son nom : viser par le champ.
  const [, month, day] = today.split("-");
  await form.locator('input[name="birthDay"]').fill(String(Number(day)));
  await form.locator('select[name="birthMonth"]').selectOption(String(Number(month)));
  await form.getByRole("button", { name: "Créer la personne" }).click();
  await expect(page.getByRole("heading", { name: "Marie Exemple", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByLabel("Ce qui s'est dit").fill("Appel pour le tournoi de mars");
  await page.getByRole("button", { name: "Noter l'échange" }).click();
  await expect(page.getByText("Appel pour le tournoi de mars")).toBeVisible();

  await page.goto("/contacts?vue=anniversaires");
  await expect(page.getByRole("link", { name: "Marie Exemple" })).toBeVisible();
  await page.goto("/contacts/organisations");
  await expect(page.getByRole("link", { name: "Club Exemple" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("santé : zone protégée, complément ajouté, prise confirmée sans nom, stock bas sur la liste de courses", async () => {
  // Session trop ancienne : la zone santé ne montre rien.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sante");
  await expect(page.getByRole("heading", { name: "Santé", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Reconfirmer/ })).toBeVisible();
  await expectNoA11yViolations(page);

  await reconfirm();
  await page.goto("/sante/dossier");
  await page.getByText("Ajouter un traitement").click();
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Ajouter le traitement" }) });
  await form.getByLabel("Nom", { exact: true }).fill("Vitamine D");
  await form.getByLabel("Stock (dans l'unité)").fill("8");
  await form.getByLabel("Prévenir sous").fill("10");
  await form.getByRole("button", { name: "Ajouter le traitement" }).click();
  await expect(page.getByText("Traitement ajouté.")).toBeVisible();
  await expect(page.getByText("Vitamine D", { exact: true })).toBeVisible();
  await expectNoA11yViolations(page);

  // Sans reconfirmer : l'heure et un nombre, jamais le nom.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sante/prises");
  await expect(page.getByRole("heading", { name: "Prises du jour", level: 1 })).toBeVisible();
  await expect(page.getByText("1 à prendre sur 1")).toBeVisible();
  await expect(page.getByText("Vitamine D")).toHaveCount(0);
  await page.getByRole("button", { name: "C'est pris : prises de 8 h" }).click();
  await expect(page.getByText("Prises de 8 h notées.")).toBeVisible();
  await expect(page.getByText("tout est noté")).toBeVisible();
  await expectNoA11yViolations(page);

  // Le worker passe : le stock est sous le seuil, la vitamine arrive sur la liste de courses.
  await handleLowStock(pool, keyring, "automation:rappels-de-prise", false);
  await page.goto("/courses");
  await expect(page.getByRole("heading", { name: "Liste de courses", level: 1 })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /^Vitamine D · ajouté par SYLAS/ })).toBeVisible();
  await page.getByRole("textbox", { name: "À acheter" }).fill("Pain");
  await page.getByRole("button", { name: "Ajouter", exact: true }).click();
  const bread = page.getByRole("checkbox", { name: "Pain", exact: true });
  await expect(bread).toBeVisible();
  await bread.check();
  await expect(page.getByText("Cochés (7 derniers jours)")).toBeVisible();
  await expectNoA11yViolations(page);
});

test("santé : fiche de base, prise de sang collée puis suivie en courbe, génome et marqueur", async () => {
  await reconfirm();
  await page.goto("/sante");
  await expect(page.getByRole("heading", { name: "Santé", level: 1 })).toBeVisible();
  const card = page.getByRole("region", { name: "Fiche" });
  await card.getByText("Modifier la fiche").click();
  await card.getByLabel("Groupe sanguin").selectOption("O+");
  await card.getByLabel("Allergies et intolérances").fill("Pollen (fictif)");
  await card.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(card.getByText("Fiche enregistrée.")).toBeVisible();
  await expect(card.getByRole("definition").filter({ hasText: "Pollen (fictif)" })).toBeVisible();
  await expectNoA11yViolations(page);

  // Deux prises de sang, la seconde collée : la ferritine fait une courbe, la valeur basse se voit au tableau de bord.
  await page.goto("/sante/dossier#prises-de-sang");
  const labs = page.getByRole("region", { name: /Prises de sang/ });
  const add = async (day: string, text: string) => {
    // Le formulaire est ouvert tant qu'il n'y a aucune prise de sang ; ensuite, il se rouvre d'un clic.
    if (!(await labs.getByLabel("Date de la prise de sang").isVisible())) await labs.getByText("Ajouter une prise de sang").click();
    await labs.getByLabel("Date de la prise de sang").fill(day);
    await labs.getByLabel("Coller le compte rendu (une analyse par ligne)").fill(text);
    await labs.getByRole("button", { name: "Remplir le tableau" }).click();
    await labs.getByRole("button", { name: "Enregistrer la prise de sang" }).click();
    await expect(labs.getByText("Prise de sang enregistrée.")).toBeVisible();
  };
  await add(addDays(today, -200), "Ferritine 60 µg/L 30-400\nGlucose 0,9 g/L 0,7-1,1");
  await expect(labs.getByRole("row", { name: /Ferritine/ }).first()).toBeVisible();
  await add(addDays(today, -10), "BILAN\nFerritine 22 µg/L 30-400\nGlucose 1,0 g/L 0,7-1,1");
  await expect(labs.getByRole("figure").filter({ hasText: "Ferritine" }).getByRole("img")).toHaveAttribute("aria-label", /Ferritine/);
  await expect(labs.getByRole("row", { name: /Ferritine/ }).first()).toContainText("bas");
  await expectNoA11yViolations(page);
  const stored = await pool.query<{ data_enc: string }>(`SELECT data_enc FROM health_lab_results`);
  expect(stored.rows.length).toBe(4);
  expect(stored.rows.every((r) => !r.data_enc.includes("Ferritine"))).toBe(true);
  await page.goto("/sante");
  await expect(page.getByRole("region", { name: "Dernière prise de sang" }).getByText("Ferritine")).toBeVisible();

  // Génome : un petit fichier brut fictif, puis un marqueur suivi.
  await page.goto("/sante/genome");
  await expect(page.getByRole("heading", { name: "Génome", level: 1 })).toBeVisible();
  const lines = ["# This data file generated by 23andMe (fictif)", "# rsid\tchromosome\tposition\tgenotype"];
  for (let i = 1; i <= 150; i++) lines.push(`rs${1000 + i}\t1\t${i * 10}\t${i % 2 ? "AG" : "CC"}`);
  await page.getByLabel("Fichier brut (.txt ou .csv, 40 Mo au plus)").setInputFiles({
    name: "genome-fictif.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(lines.join("\n")),
  });
  await page.getByRole("button", { name: "Envoyer le fichier" }).click();
  await expect(page.getByText("Fichier lu et rangé (chiffré).")).toBeVisible();
  await expect(page.getByRole("region", { name: "Fichier brut" }).getByRole("definition").filter({ hasText: "23andMe" })).toBeVisible();
  await page.getByLabel("Identifiant (rsid)").fill("rs1003");
  await page.getByLabel("Libellé").fill("Marqueur d'essai");
  await page.getByRole("button", { name: "Suivre ce marqueur" }).click();
  await expect(page.getByRole("row", { name: /rs1003/ })).toContainText("AG");
  await expectNoA11yViolations(page);
});

test("documents : un PDF rangé dans le coffre chiffré, ouvert, puis à renouveler", async () => {
  await reconfirm();
  await page.goto("/documents");
  await expect(page.getByRole("heading", { name: "Documents", level: 1 })).toBeVisible();
  const vault = page.locator("form").filter({ has: page.getByRole("button", { name: "Ranger dans le coffre" }) });
  await vault.getByLabel("Fichier (PDF ou photo, 20 Mo au plus)").setInputFiles({
    name: "passeport.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n"),
  });
  await vault.getByLabel("Titre").fill("Passeport");
  await vault.getByLabel("Catégorie").selectOption("identite");
  await vault.getByLabel("Expire le").fill(today);
  await vault.getByRole("button", { name: "Ranger dans le coffre" }).click();
  await expect(page.getByRole("heading", { name: "Passeport", level: 1 })).toBeVisible();
  await expect(page.getByText("expire aujourd'hui").first()).toBeVisible();
  await expectNoA11yViolations(page);

  // Le fichier s'ouvre (session récente), chiffré en base.
  const id = page.url().split("/").at(-1)!;
  const file = await page.request.get(`/api/documents/${id}/fichier`);
  expect(file.status()).toBe(200);
  expect(file.headers()["content-type"]).toBe("application/pdf");
  expect((await file.body()).toString()).toContain("%PDF-1.7");
  const stored = await pool.query<{ content_enc: Buffer }>(`SELECT content_enc FROM document_files WHERE document_item_id = $1`, [id]);
  expect(stored.rows[0]!.content_enc.includes(Buffer.from("%PDF"))).toBe(false);

  // Session trop ancienne : le coffre ne s'ouvre plus sans reconfirmer.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  expect((await page.request.get(`/api/documents/${id}/fichier`)).status()).toBe(403);
  await page.goto("/documents?expire=1");
  await expect(page.getByRole("link", { name: "Passeport" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("cockpit et réglages du lot 3", async () => {
  await page.goto("/");
  await expect(page.getByRole("region", { name: /Anniversaires/ }).getByRole("link", { name: "Marie Exemple" })).toBeVisible();
  await expect(page.getByRole("region", { name: /Prises du jour/ }).getByText("tout est noté")).toBeVisible();
  await expect(page.getByRole("region", { name: /À ne pas oublier/ }).getByRole("link", { name: "Documents à renouveler" })).toBeVisible();
  await expectNoA11yViolations(page);
  // Un élément créé avant son module (données de démonstration) garde sa fiche générique, sans page introuvable.
  const orphan = await pool.query<{ id: string }>(
    `INSERT INTO items (kind, title) VALUES ('organization', 'Organisation sans fiche') RETURNING id`,
  );
  await page.goto(`/elements/${orphan.rows[0]!.id}`);
  await expect(page.getByRole("heading", { name: "Organisation sans fiche", level: 1 })).toBeVisible();
  for (const [path, title] of [
    ["/reglages/contacts", "Contacts"],
    ["/reglages/documents", "Documents"],
    ["/reglages/raccourcis", "Raccourcis iOS"],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expectNoA11yViolations(page);
  }
});
