import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createPerson } from "../../src/domains/crm/people";
import { listProperties, removeProperty } from "../../src/domains/finances/properties";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { openAdd, openOnly } from "./fenetres";

/**
 * Finances › Biens immobiliers (ADR 0068) : un bien ajouté depuis la liste, sa
 * fiche complétée (prix, « j'utilise ce logement »), un bail avec un locataire
 * des Contacts, une charge, les montants d'une année, le lien vu depuis la
 * fiche du contact, puis le retrait. Adresse, nom et montants fictifs ; le
 * bien créé ici est retiré à la fin.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const folder = process.env.SYLAS_E2E_CAPTURES;
const NAME = "Appartement fictif (e2e)";
const PROJECT = "Projet fictif (e2e)";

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
  for (const p of await listProperties(pool))
    if (p.name.includes("(e2e)")) await removeProperty(pool, p.id, "owner").catch(() => undefined);
  await pool?.end();
  await page?.context().close();
});

test("un bien : ajout, fiche, bail avec un contact, charge, montants de l'année", async () => {
  const tenant = await createPerson(pool, { givenName: "Camille", familyName: "Locataire (e2e)", inICloud: false }, "owner");

  await page.goto("/finances/biens");
  await expect(page.getByRole("heading", { name: "Biens immobiliers", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation").getByRole("link", { name: "Biens immobiliers" }).first()).toBeVisible();
  await expectNoA11yViolations(page);

  await openOnly(page, "Ajouter un bien");
  const add = page.getByRole("form", { name: "Ajouter un bien" });
  await add.getByLabel("Nom du bien").fill(NAME);
  await add.getByLabel("Où en est-il ?").selectOption("actif");
  await add.getByLabel("Commune").fill("Bruxelles");
  await add.getByLabel("Code postal").fill("1000");
  await add.getByLabel("Région (en Belgique)").selectOption("bruxelles");
  await add.getByRole("button", { name: "Ajouter le bien" }).click();
  await page.waitForURL(/\/finances\/biens\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: NAME, level: 1 })).toBeVisible();
  // Un bien en cours, sans bail et que je n'utilise pas : le logement est vide.
  await expect(page.getByText("Aucun bail en cours : le logement est vide.")).toBeVisible();
  await expect(page.getByText("note le prix d'achat pour le calculer")).toBeVisible();

  await page.getByRole("button", { name: "Modifier la fiche" }).click();
  const fiche = page.getByRole("form", { name: "Fiche du bien" });
  await fiche.getByLabel("Prix d'achat ou prix demandé (€)").fill("200000");
  await fiche.getByLabel("Frais d'achat : notaire, droits (€)").fill("25000");
  await fiche.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(page.getByText("Fiche enregistrée.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await openAdd(page, "Un bail");
  const lease = page.getByRole("form", { name: "Ajouter un bail" });
  await lease.getByLabel("Locataire (fiche des Contacts)").selectOption(tenant.id);
  await lease.getByLabel("Début").fill("2026-01-01");
  await lease.getByLabel("Loyer par mois (€)").fill("900");
  await lease.getByLabel("Charges par mois (€)").fill("50");
  await lease.getByRole("button", { name: "Ajouter le bail" }).click();
  const leases = page.locator("#baux");
  await expect(leases.getByRole("link", { name: "Camille Locataire (e2e)" })).toBeVisible();
  await expect(leases.getByText("En cours", { exact: true })).toBeVisible();
  await expect(page.getByText("Aucun bail en cours : le logement est vide.")).toHaveCount(0);

  await openAdd(page, "Une charge");
  const charge = page.getByRole("form", { name: "Ajouter une charge" });
  await charge.getByLabel("Charge", { exact: true }).fill("Assurance incendie");
  await charge.getByLabel("Sorte").selectOption("assurance");
  await charge.getByLabel("Montant (€)").fill("600");
  await charge.getByRole("button", { name: "Ajouter la charge" }).click();
  await expect(page.locator("#charges").getByText("Assurance incendie").first()).toBeVisible();

  // 12 × 900 de loyers, 600 de charges, 10 200 net, 4,5 % net sur 225 000.
  const year = page.getByLabel("Sur une année");
  await expect(year).toContainText("10 800,00 €");
  await expect(year).toContainText("600,00 €");
  await expect(year).toContainText("10 200,00 €");
  await expect(year).toContainText("4,5 %");
  await expect(year).toContainText("4,8 % brut");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: path.join(folder, "finances-bien.png"), fullPage: true });

  // La fiche du contact montre le bien ; la liste montre le total.
  await page.goto(`/contacts/${tenant.id}?onglet=taches`);
  await expect(page.getByRole("link", { name: NAME })).toBeVisible();
  await page.goto("/finances/biens");
  await expect(page.getByLabel("Total des biens en cours")).toContainText("10 200,00 €");
  await expect(page.getByRole("link", { name: NAME })).toBeVisible();
  if (folder) await page.screenshot({ path: path.join(folder, "finances-biens.png"), fullPage: true });
});

test("un projet : le simulateur calcule sans rien écrire, puis garde le prêt ; la liste compare les projets", async () => {
  await page.goto("/finances/biens");
  await openOnly(page, "Ajouter un bien");
  const add = page.getByRole("form", { name: "Ajouter un bien" });
  await add.getByLabel("Nom du bien").fill(PROJECT);
  await add.getByRole("button", { name: "Ajouter le bien" }).click();
  await page.waitForURL(/\/finances\/biens\/[0-9a-f-]{36}$/);
  await expect(page.locator("#pret").getByText("Aucun prêt noté.")).toBeVisible();

  // 250 000 + 0 de frais, 0 d'apport, 3,5 % sur 25 ans : 1 244,21 € par mois.
  const sim = page.getByRole("group", { name: "Simulateur d'achat" });
  await expect(page.getByText("Note au moins un prix, un taux et une durée")).toBeVisible();
  await sim.getByLabel("Prix (€)").fill("250000");
  await sim.getByLabel("Taux annuel (%)").fill("3,5");
  await sim.getByLabel("Durée (années)").fill("25");
  const result = page.getByLabel("Résultat de la simulation");
  await expect(result).toContainText("250 000,00 €");
  await expect(result).toContainText("1 244,21 €");
  await expect(result).toContainText("Coût par mois");
  // Avec un apport et un loyer : l'emprunt baisse, un reste par mois et un rendement apparaissent.
  await sim.getByLabel("Apport (€)").fill("70000");
  await sim.getByLabel("Loyer par mois (€)").fill("900");
  await expect(result).toContainText("180 000,00 €");
  await expect(result).toContainText("Reste par mois");
  await expect(result).toContainText("4,3 % brut");
  // Rien n'a été écrit jusqu'ici.
  await expect(page.locator("#pret").getByText("Aucun prêt noté.")).toBeVisible();
  await expectNoA11yViolations(page);

  await page.getByRole("button", { name: "Garder ces chiffres sur le projet" }).click();
  const loans = page.locator("#pret");
  await expect(loans.getByText("180 000,00 € à 3,5 % sur 25 ans")).toBeVisible();
  await expect(loans.getByText("pas commencé").first()).toBeVisible();
  // Le simulateur repart des chiffres gardés : mêmes résultats.
  await expect(result).toContainText("895,83 €");
  if (folder) await page.screenshot({ path: path.join(folder, "finances-bien-simulateur.png"), fullPage: true });

  // La comparaison des projets part des chiffres gardés : prix, apport, mensualité, loyer attendu, rendement.
  await page.goto("/finances/biens");
  const row = page.locator("#projets").getByRole("row", { name: /Projet fictif/ });
  await expect(row).toContainText("250 000,00 €");
  await expect(row).toContainText("70 000,00 €");
  await expect(row).toContainText("895,83 €");
  await expect(row).toContainText("900,00 €");
  await expect(row).toContainText("4,3 %");
  await expectNoA11yViolations(page);
});

test("un problème : noté avec sa tâche et son artisan, photo déposée, coût et qui paie, puis réglé", async () => {
  const plumber = await createPerson(pool, { givenName: "Sacha", familyName: "Plombier (e2e)", inICloud: false }, "owner");
  await page.goto("/finances/biens");
  await page.getByRole("link", { name: NAME }).click();
  await page.waitForURL(/\/finances\/biens\/[0-9a-f-]{36}$/);

  await openAdd(page, "Un problème ou des travaux");
  const note = page.getByRole("form", { name: "Noter un problème" });
  await note.getByLabel("Problème ou travaux").fill("Fuite fictive sous l'évier");
  await note.getByLabel("Sorte").selectOption("degat");
  await note.getByLabel("Artisan, syndic, assureur (Contacts)").selectOption(plumber.id);
  await note.getByRole("button", { name: "Noter le problème" }).click();
  await page.waitForURL(/\/problemes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Fuite fictive sous l'évier", level: 1 })).toBeVisible();

  // La tâche est créée d'office ; l'artisan est relié.
  const follow = page.getByLabel("Coût et suivi");
  await expect(follow.getByRole("link", { name: "À faire" })).toBeVisible();
  await expect(follow.getByRole("link", { name: "Sacha Plombier (e2e)" })).toBeVisible();
  await expect(follow).toContainText("aucun montant noté");

  // Une pièce déposée va dans Documents et se relie au problème.
  const drop = page.getByRole("form", { name: "Déposer une photo ou un document" });
  await drop.getByLabel("Fichier (photo ou PDF, 20 Mo au plus)").setInputFiles({
    name: "devis-fictif.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n% devis fictif\n"),
  });
  await drop.getByLabel("Rangé comme").selectOption("facture");
  await drop.getByRole("button", { name: "Déposer" }).click();
  await expect(page.locator("#documents").getByRole("link", { name: "devis-fictif" })).toBeVisible();

  const form = page.getByRole("form", { name: "Modifier le problème" });
  await form.getByLabel("Devis (€)").fill("400");
  await form.getByLabel("Coût final (€)").fill("452,50");
  await form.getByLabel("Qui paie").selectOption("assurance");
  await form.getByRole("button", { name: "Enregistrer le problème" }).click();
  await expect(form.getByText("Problème enregistré.")).toBeVisible();
  await expect(follow).toContainText("452,50 €");
  await expect(follow).toContainText("L'assurance");
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: path.join(folder, "finances-bien-probleme.png"), fullPage: true });

  await page.getByRole("button", { name: "Marquer comme réglé" }).click();
  await expect(follow.getByRole("link", { name: "Terminée" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rouvrir ce problème" })).toBeVisible();

  // Le bien montre le problème réglé et son montant ; la tâche est terminée dans Tâches.
  await page.getByRole("link", { name: NAME }).click();
  const issues = page.locator("#problemes");
  await expect(issues.getByRole("link", { name: "Fuite fictive sous l'évier" })).toBeVisible();
  await expect(issues.getByText("Réglé", { exact: true })).toBeVisible();
  await expect(issues).toContainText("452,50 €");
  await expect(issues).toContainText("pour le locataire, l'assurance ou la copropriété");
  await expectNoA11yViolations(page);
});

test("repères de la région : enregistrement du bail et indexation du loyer à Bruxelles", async () => {
  await page.goto("/finances/biens");
  await page.getByRole("link", { name: NAME }).click();
  await page.waitForURL(/\/finances\/biens\/[0-9a-f-]{36}$/);
  const leases = page.locator("#baux");
  await expect(leases.getByText(/s'enregistre dans les deux mois de sa signature/)).toBeVisible();
  await expect(leases.getByText(/auprès du SPF Finances et auprès de la Région/)).toBeVisible();

  await leases.getByText("Indexation du loyer").click();
  // Rien n'est noté : le bail n'est pas enregistré, le PEB n'est pas sur la fiche.
  await expect(leases.getByText(/À faire — Le bail doit être enregistré/)).toBeVisible();
  await expect(leases.getByText(/À faire — Un certificat PEB valide .* PEB non noté/)).toBeVisible();
  await expect(leases.getByText(/note la date de signature pour connaître le mois/)).toBeVisible();
  const index = page.getByRole("group", { name: "Indexation du loyer" });
  await index.getByLabel(/Indice santé de départ/).fill("110");
  await index.getByLabel(/Nouvel indice santé/).fill("121");
  // 900 × 121 ÷ 110 = 990.
  await expect(leases.getByText(/= 990,00\s€ par mois/)).toBeVisible();
  await expect(leases.getByRole("link", { name: "règles d'indexation (Bruxelles)" })).toHaveAttribute("href", /be\.brussels/);

  // Le PEB et la signature se notent sur la fiche et sur le bail.
  await page.getByRole("button", { name: "Modifier la fiche" }).click();
  const fiche = page.getByRole("form", { name: "Fiche du bien" });
  await fiche.getByLabel("Certificat PEB").selectOption("C");
  await fiche.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(page.getByText("Fiche enregistrée.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("PEB C", { exact: true })).toBeVisible();
  await leases.getByText("Modifier ou retirer ce bail").click();
  const edit = page.getByRole("form", { name: "Modifier le bail" });
  await edit.getByLabel("Signé le").fill("2025-12-10");
  await edit.getByLabel("Bail enregistré le").fill("2025-12-20");
  await edit.getByRole("button", { name: "Enregistrer le bail" }).click();
  await expect(edit.getByText("Bail enregistré.")).toBeVisible();
  await expect(leases.getByText(/Oui — Le bail est enregistré/)).toBeVisible();
  await expect(leases.getByText(/Indice de départ : novembre 2025/)).toBeVisible();
  await expectNoA11yViolations(page);
});

test("montants réels : un loyer saisi à la main, une règle, et les loyers qui ne se voient pas", async () => {
  await page.goto("/finances/biens");
  await page.getByRole("link", { name: NAME }).click();
  await page.waitForURL(/\/finances\/biens\/[0-9a-f-]{36}$/);
  const real = page.locator("#reel");
  await expect(real.getByText("Aucun montant réel cette année.")).toBeVisible();
  // Tant que rien n'est suivi, SYLAS ne pose pas la question du loyer.
  await expect(page.getByText(/vus sur 900,00\s€\./)).toHaveCount(0);

  await openAdd(page, "Un mouvement à la main");
  const move = page.getByRole("form", { name: "Saisir un mouvement" });
  await move.getByLabel("Montant (€)").fill("900");
  await move.getByLabel("Libellé").fill("Loyer fictif en liquide");
  await move.getByRole("button", { name: "Saisir le mouvement" }).click();
  await expect(real.getByText("Loyer fictif en liquide")).toBeVisible();
  await expect(page.getByLabel(/Montants réels de/)).toContainText("900,00 €");
  // Le bien est suivi : le mois en cours est couvert, les deux précédents ne se voient pas (bail depuis 2026).
  await expect(page.getByText(/vus sur 900,00\s€\./)).toHaveCount(2);

  await real.getByText("Rattacher une transaction d'Actual").click();
  const rule = page.getByRole("form", { name: "Ajouter une règle" });
  await rule.getByLabel("Le libellé contient").fill("Locataire Fictif");
  await rule.getByRole("button", { name: "Ajouter la règle" }).click();
  await expect(real.getByText("Le libellé contient « locataire fictif »")).toBeVisible();
  await expectNoA11yViolations(page);
  if (folder) await page.screenshot({ path: path.join(folder, "finances-bien-reel.png"), fullPage: true });

  // La liste des biens le dit aussi.
  await page.goto("/finances/biens");
  await expect(page.getByRole("link", { name: /Loyer d.* pas vu en entier/ })).toHaveCount(2);

  // La page Aujourd'hui le rappelle dans « À savoir », sans montant (ADR 0073).
  await page.goto("/");
  await expect(page.getByText(/Appartement fictif \(e2e\) : loyer d.* pas vu en entier/)).toBeVisible();
  await page.goto("/finances/biens");

  // Retirer la saisie et la règle : plus de suivi, plus de question.
  await page.getByRole("link", { name: NAME }).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.locator("#reel").getByRole("button", { name: "Retirer la règle" }).click();
  await expect(page.locator("#reel").getByText("Le libellé contient « locataire fictif »")).toHaveCount(0);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.locator("#reel").getByRole("button", { name: "Retirer", exact: true }).click();
  await expect(page.getByText(/vus sur 900,00\s€\./)).toHaveCount(0);
});

test("« j'utilise ce logement » : plus de rendement ni de logement vide, puis retrait du bien", async () => {
  await page.goto("/finances/biens");
  await page.getByRole("link", { name: NAME }).click();
  await page.waitForURL(/\/finances\/biens\/[0-9a-f-]{36}$/);
  const leases = page.locator("#baux");
  page.once("dialog", (dialog) => void dialog.accept());
  await leases.getByText("Modifier ou retirer ce bail").click();
  await leases.getByRole("button", { name: "Retirer ce bail" }).click();
  await expect(page.getByText("Aucun bail en cours : le logement est vide.")).toBeVisible();

  await page.getByRole("button", { name: "Modifier la fiche" }).click();
  const fiche = page.getByRole("form", { name: "Fiche du bien" });
  await fiche.getByLabel("J'utilise ce logement").check();
  await fiche.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(page.getByText("Fiche enregistrée.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("Aucun bail en cours : le logement est vide.")).toHaveCount(0);
  await expect(page.getByText("un logement que tu utilises ne se juge pas à son rendement")).toBeVisible();
  await expect(page.getByRole("link", { name: "Maison", exact: true }).last()).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Retirer ce bien" }).click();
  await page.waitForURL(/\/finances\/biens$/);
  await expect(page.getByRole("link", { name: NAME })).toHaveCount(0);
});
