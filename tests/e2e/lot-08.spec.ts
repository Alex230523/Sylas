import os from "node:os";
import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { addDays, localDate } from "../../src/lib/time";
import { overdueLoanReminders } from "../../src/automations/inventory-reminders";
import { createBook, getBook } from "../../src/domains/inventory/books";
import { storeInVault } from "../../src/domains/documents/documents";
import { attachDocument, createObject } from "../../src/domains/inventory/objects";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_FAKE_AI_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { FAKE_COVER } from "../support/fake-openlibrary";
import { expectNoA11yViolations } from "./a11y";
import { openOnly } from "./fenetres";

/**
 * Parcours du lot 8 (Inventaire) : un livre ajouté par son ISBN (fausse Open
 * Library : fiche et couverture), un ISBN inconnu complété à la main, la
 * lecture (« Je commence », « Fini »), un objet avec sa photo, un prêt avec
 * date de retour (la tâche de rappel apparaît dans Tâches) puis son retour,
 * une envie devenue objet (« Je l'ai »), la page pour l'assurance et la vue
 * d'ensemble. La règle « Prêts en retard » est le travail du worker : le
 * test la joue avec le vrai code. La caméra n'est pas testée ici (pas de
 * caméra dans le navigateur de test) : le décodage est celui de ZXing.
 * Données fictives.
 */
const today = localDate();

test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;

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

test("livres : ajout par l'ISBN (fiche et couverture d'Open Library), ISBN inconnu complété à la main, lecture", async () => {
  // 30/12/2026 : les livres vivent dans Bibliothèque ; l'ancienne adresse y mène, et l'ajout s'ouvre par « + ».
  const openAdd = async () => {
    await page.goto("/inventaire/livres");
    await expect(page).toHaveURL(/\/inventaire\/bibliotheque$/);
    await page.getByRole("button", { name: "Ajouter un livre", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Ajouter un livre" })).toBeVisible();
  };
  await page.goto("/inventaire/bibliotheque");
  await expect(page.getByRole("heading", { name: "Bibliothèque", level: 1 })).toBeVisible();
  // La recherche est en haut, avant le choix de la maison.
  const search = page.getByRole("search", { name: "Chercher un livre" });
  await expect(search.getByLabel("Chercher (titre, auteur, ISBN)")).toBeVisible();
  expect((await search.boundingBox())!.y).toBeLessThan((await page.getByRole("navigation", { name: "Maison" }).boundingBox())!.y);
  await expectNoA11yViolations(page);
  await openAdd();
  await expect(page.getByRole("button", { name: "Scanner le code-barres" })).toBeVisible();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/bibliotheque-ajouter.png` });

  // ISBN-10 tapé avec ses tirets : SYLAS le convertit en ISBN-13.
  await page.getByLabel("ISBN", { exact: true }).fill("2-07-036822-X");
  await page.getByRole("button", { name: "Ajouter par l'ISBN" }).click();
  await page.waitForURL(/\/inventaire\/livres\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Le Jardin fictif", level: 1 })).toBeVisible();
  await expect(page.getByText("Autrice Exemple · Éditions Exemple · 1972")).toBeVisible();
  const cover = page.getByRole("img", { name: "Couverture de « Le Jardin fictif »" });
  await expect(cover).toBeVisible();
  expect(await cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expectNoA11yViolations(page);

  // Le même livre une seconde fois : pas de doublon.
  await openAdd();
  await page.getByLabel("ISBN", { exact: true }).fill("9782070368228");
  await page.getByRole("button", { name: "Ajouter par l'ISBN" }).click();
  await expect(page.getByText("Déjà dans la bibliothèque : « Le Jardin fictif ».")).toBeVisible();

  // Un livre déjà là sans ISBN (importé de Notion) : SYLAS demande si c'est lui, et complète sa fiche.
  const { id: imported } = await createBook(pool, { title: "Livre sans couverture", authors: ["A. Fictif"] }, "owner");
  await page.getByLabel("ISBN", { exact: true }).fill("9781234567897");
  await page.getByRole("button", { name: "Ajouter par l'ISBN" }).click();
  const question = page.getByRole("region", { name: "C'est ce livre-ci ?" });
  await expect(question).toContainText("Tu as scanné « Livre sans couverture », Auteur Fictif.");
  await expectNoA11yViolations(page);
  await question.getByRole("button", { name: "Oui, c'est « Livre sans couverture » (A. Fictif)" }).click();
  await page.waitForURL(new RegExp(`/inventaire/livres/${imported}$`));
  await expect(page.getByRole("heading", { name: "Livre sans couverture", level: 1 })).toBeVisible();
  await expect.poll(async () => (await getBook(pool, imported))?.isbn13).toBe("9781234567897");
  await openAdd();

  // ISBN inconnu d'Open Library : la fiche manuelle s'ouvre, ISBN déjà rempli.
  await page.getByLabel("ISBN", { exact: true }).fill("9780306406157");
  await page.getByRole("button", { name: "Ajouter par l'ISBN" }).click();
  await expect(page.getByText("Open Library ne connaît pas ce livre : complète la fiche.")).toBeVisible();
  await expect(page.getByLabel("ISBN (facultatif)")).toHaveValue("9780306406157");
  await page.getByLabel("Titre", { exact: true }).fill("Carnet e2e fictif");
  await page.getByLabel("Auteurs (séparés par des virgules)").fill("Auteur E2E, Autrice E2E");
  await page.getByRole("button", { name: "Ajouter le livre" }).click();
  await page.waitForURL(/\/inventaire\/livres\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Carnet e2e fictif", level: 1 })).toBeVisible();
  await expect(page.getByText("Auteur E2E, Autrice E2E")).toBeVisible();

  // Lecture : la fiche passe à « En cours », puis « Lu » avec la date du jour.
  await page.getByLabel("État du livre").selectOption("reading");
  await page.getByRole("button", { name: "Enregistrer le livre" }).click();
  await expect(page.getByText("Livre enregistré.")).toBeVisible();
  await expect(page.getByLabel("Commencé le")).toHaveValue(today);
  await page.getByLabel("État du livre").selectOption("read");
  await page.getByLabel("Ma note").selectOption("4");
  await page.getByRole("button", { name: "Enregistrer le livre" }).click();
  await expect(page.getByLabel("Fini le")).toHaveValue(today);

  await page.goto("/inventaire/livres?etat=read");
  await expect(page).toHaveURL(/\/inventaire\/bibliotheque\?etat=read$/);
  await expect(page.getByRole("region", { name: /^Lu/ }).getByRole("link", { name: /Carnet e2e fictif/ })).toBeVisible();
  await expectNoA11yViolations(page);
  // La recherche vaut aussi pour le Homestead, et garde la maison choisie.
  await page.goto("/inventaire/bibliotheque?maison=homestead");
  await search.getByLabel("Chercher (titre, auteur, ISBN)").fill("Carnet e2e");
  await search.getByRole("button", { name: "Filtrer" }).click();
  await expect(page).toHaveURL(/maison=homestead/);
  await expect(
    page.getByRole("region", { name: /^Résultats pour « Carnet e2e »/ }).getByRole("link", { name: /Carnet e2e fictif/ }),
  ).toBeVisible();
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/bibliotheque-recherche.png` });
});

test("objets : fiche, photo, prêt avec rappel dans Tâches, retour", async () => {
  await page.goto("/inventaire/objets");
  await expect(page.getByRole("heading", { name: "Inventaire", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);
  await openOnly(page, "Ajouter un objet");
  await page.getByLabel("Objet", { exact: true }).fill("Perceuse e2e fictive");
  // Un <select> enveloppé dans son <label> porte aussi le texte de ses options : on vise le formulaire d'ajout.
  const add = page.locator("form").filter({ has: page.getByRole("button", { name: "Ajouter l'objet" }) });
  await add.getByLabel("Catégorie").selectOption({ label: "Outil" });
  await page.getByLabel("Pièce (facultatif)").fill("Garage");
  await page.getByLabel("Marque (facultatif)").fill("Marque Exemple");
  await page.getByLabel("Valeur pour l'assurance en euros (facultatif)").fill("150");
  await page.getByRole("button", { name: "Ajouter l'objet" }).click();
  await page.waitForURL(/\/inventaire\/objets\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Perceuse e2e fictive", level: 1 })).toBeVisible();

  // Photo : un fichier au nom ASCII, dans le dossier temporaire.
  const photo = path.join(os.tmpdir(), "sylas-e2e-photo.png");
  await writeFile(photo, FAKE_COVER);
  await page.getByLabel("Prendre ou choisir une photo").setInputFiles(photo);
  await expect(page.getByText("Image enregistrée.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retirer l'image" })).toBeVisible();

  // Prêt à un voisin, retour dans deux semaines : une tâche de rappel est créée.
  await page.getByRole("button", { name: "Noter un prêt" }).click();
  await page.getByLabel(/^(À qui|Ou un nom)$/).fill("Voisin e2e");
  await page.getByLabel("Retour prévu (rappel)").fill(addDays(today, 14));
  await page.getByRole("button", { name: "Noter le prêt" }).click();
  await expect(page.getByText(/Prêté à Voisin e2e le/)).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/taches?vue=a-venir");
  await expect(page.getByText("Récupérer « Perceuse e2e fictive » chez Voisin e2e")).toBeVisible();

  await page.goto("/inventaire/prets");
  await expect(page.getByRole("heading", { name: "Prêts", level: 1 })).toBeVisible();
  // Prêts et « Pour l'assurance » sont des sous-onglets d'Objets.
  const tabs = page.getByRole("navigation", { name: "Objets" });
  await expect(tabs.getByRole("link", { name: "Prêts" })).toHaveAttribute("aria-current", "page");
  await expect(tabs.getByRole("link", { name: "Pour l'assurance" })).toHaveAttribute("href", "/inventaire/assurance");
  await expect(page.getByText("Voisin e2e").first()).toBeVisible();
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "C'est rendu : Perceuse e2e fictive" }).click();
  await expect(page.getByRole("button", { name: "C'est rendu : Perceuse e2e fictive" })).toHaveCount(0);
  // Le prêt passe à l'historique, et la tâche de rappel est faite.
  await expect(page.locator("#historique").getByText("Perceuse e2e fictive")).toBeVisible();
  await page.goto("/taches?vue=faites");
  await expect(page.getByText("Récupérer « Perceuse e2e fictive » chez Voisin e2e")).toBeVisible();
});

test("prêts en retard : la règle prévient une fois, sans nom dans la notification", async () => {
  await page.goto("/inventaire/objets");
  await openOnly(page, "Ajouter un objet");
  await page.getByLabel("Objet", { exact: true }).fill("Tente e2e fictive");
  await page.getByRole("button", { name: "Ajouter l'objet" }).click();
  await page.waitForURL(/\/inventaire\/objets\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Noter un prêt" }).click();
  await page.getByLabel(/^(À qui|Ou un nom)$/).fill("Cousin e2e");
  await page.getByLabel("Le", { exact: true }).fill(addDays(today, -20));
  await page.getByLabel("Retour prévu (rappel)").fill(addDays(today, -2));
  await page.getByRole("button", { name: "Noter le prêt" }).click();
  await expect(page.getByText(/Prêté à Cousin e2e le/)).toBeVisible();

  const first = await overdueLoanReminders(pool, "automation:prets-en-retard", today, false);
  expect(first.notified).toHaveLength(1);
  expect((await overdueLoanReminders(pool, "automation:prets-en-retard", today, false)).notified).toEqual([]);

  const notice = await pool.query<{ title: string; body: string }>(
    `SELECT title, body FROM notifications ORDER BY created_at DESC LIMIT 1`,
  );
  expect(notice.rows[0]!.title).toBe("Un prêt aurait dû revenir");
  expect(`${notice.rows[0]!.title} ${notice.rows[0]!.body}`).not.toMatch(/Tente|Cousin/);
  await page.goto("/");
  // Plan unique 11 : le prêt est nommé et se relance par un message préparé, jamais envoyé.
  const facts = page.getByRole("region", { name: "Aujourd'hui, à savoir" });
  await expect(facts.getByText("Tente e2e fictive prêté à Cousin e2e · retour dépassé de 2 j")).toBeVisible();
  await facts.getByRole("button", { name: "Relancer : Tente e2e fictive prêté à Cousin e2e · retour dépassé de 2 j" }).click();
  const draft = page.getByRole("dialog", { name: "Relancer Cousin e2e" });
  await expect(draft.getByLabel("Message")).toHaveValue(/« Tente e2e fictive »/);
  await expect(draft.getByRole("link", { name: "Ouvrir la fiche" })).toHaveAttribute("href", /^\/inventaire\/objets\/[0-9a-f-]{36}$/);
  await page.keyboard.press("Escape");
});

test("wishlist : une envie devient un objet de l'inventaire", async () => {
  await page.goto("/inventaire/wishlist");
  await expect(page.getByRole("heading", { name: "Wishlist", level: 1 })).toBeVisible();
  // 30/12/2026 : le format de la page Notion — ajout par « + », cinq priorités, plusieurs catégories, des cartes.
  await page.getByRole("button", { name: "Ajouter une envie", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Ajouter une envie" });
  await add.getByLabel("Envie", { exact: true }).fill("Casque e2e fictif");
  await add.getByLabel("Prix en euros (facultatif)").fill("199");
  await add.getByLabel("Priorité").selectOption({ label: "Nécessité pour le travail" });
  await add.getByLabel("Catégories, séparées par des virgules (facultatif)").fill("Tech e2e, Sport e2e");
  await add.getByLabel("Lien (facultatif)").fill("https://boutique.example.test/casque");
  await add.getByRole("button", { name: "Ajouter l'envie" }).click();
  await expect(add.getByText("Envie ajoutée.")).toBeVisible();
  await page.keyboard.press("Escape");
  const work = page.getByRole("region", { name: /^Nécessité pour le travail/ });
  await expect(work.getByRole("link", { name: /Casque e2e fictif/ })).toHaveAttribute("href", "https://boutique.example.test/casque");
  await expect(work).toContainText("Tech e2e");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/wishlist-priorite.png`, fullPage: true });

  // Modifier : la carte change de priorité ; par catégorie, l'envie apparaît sous chacune des siennes.
  await work.getByRole("button", { name: "Modifier : Casque e2e fictif" }).click();
  const edit = page.getByRole("dialog", { name: "Modifier l'envie" });
  await expect(edit.getByLabel("Prix en euros (facultatif)")).toHaveValue("199");
  await edit.getByLabel("Priorité").selectOption({ label: "Alex très heureux" });
  await edit.getByRole("button", { name: "Enregistrer l'envie" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByRole("region", { name: /^Alex très heureux/ }).getByRole("link", { name: /Casque e2e fictif/ })).toBeVisible();
  await page.getByRole("navigation", { name: "Vue de la wishlist" }).getByRole("link", { name: "Par catégorie" }).click();
  await expect(page.getByRole("region", { name: /^Tech e2e/ }).getByRole("link", { name: /Casque e2e fictif/ })).toBeVisible();
  await expect(page.getByRole("region", { name: /^Sport e2e/ }).getByRole("link", { name: /Casque e2e fictif/ })).toBeVisible();
  await expectNoA11yViolations(page);
  await page.goto("/inventaire/wishlist");

  await page.locator("summary", { hasText: "Je l'ai" }).first().click();
  await page.getByRole("button", { name: "Confirmer : Casque e2e fictif" }).click();
  await page.waitForURL(/\/inventaire\/objets\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: "Casque e2e fictif", level: 1 })).toBeVisible();

  await page.goto("/inventaire/wishlist?vue=obtenues");
  await expect(page.getByRole("heading", { name: "Obtenues" })).toBeVisible();
});

test("assurance et vue d'ensemble : la liste par pièce, imprimable", async () => {
  await page.goto("/inventaire/assurance");
  await expect(page.getByRole("heading", { name: "Inventaire pour l'assurance", level: 1 })).toBeVisible();
  const garage = page.getByRole("region", { name: "Garage" });
  await expect(garage.getByText("Perceuse e2e fictive")).toBeVisible();
  await expect(garage.getByText("Marque Exemple")).toBeVisible();
  await expect(page.getByRole("button", { name: "Imprimer ou enregistrer en PDF" })).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/inventaire");
  await expect(page.getByRole("heading", { name: "Inventaire", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Papiers d'identité" })).toBeVisible();
  await expect(page.getByText("Tente e2e fictive").first()).toBeVisible();
  await expectNoA11yViolations(page);
});

test("ticket d'achat : la facture reliée à un objet remplit les champs vides de sa fiche, pas ceux d'Alex", async () => {
  const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);
  const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
  const objectId = await createObject(pool, { name: "Montre e2e fictive", brand: "Marque d'Alex" }, "owner");
  const documentId = await storeInVault(
    pool,
    keyring,
    { title: "Facture montre e2e", category: "facture" },
    { name: "facture.pdf", bytes: await readFile("tests/fixtures/contrat-fictif.pdf") },
    "owner",
  );
  await attachDocument(pool, objectId, documentId, "owner");
  // La lecture par Claude demande une connexion récente, comme celle d'un document.
  await pool.query(`UPDATE "session" SET "createdAt" = now()`);
  try {
    await ai.reset();
    await ai.queue(
      reply.json({
        found: true,
        merchant: "Boutique Exemple",
        purchasedOn: "2026-11-15",
        price: 219.99,
        brand: "Autre Marque",
        model: "FR-70",
        serial: "",
        warrantyMonths: null,
      }),
    );
    await page.goto(`/inventaire/objets/${objectId}`);
    const docs = page.getByRole("region", { name: /^Facture et garantie/ });
    await docs.getByRole("button", { name: "Remplir la fiche depuis Facture montre e2e" }).click();
    await expect(docs.getByRole("status")).toContainText(
      "Rempli : date d'achat, prix, modèle, fin de garantie (Boutique Exemple). Garantie : deux ans à partir de l'achat, la garantie légale. Laissé tel quel : marque. Vérifie la fiche.",
    );
    // La fiche montre les valeurs lues en clair, et garde la marque écrite par Alex ; le formulaire aussi.
    const card = page.locator("#fiche");
    await expect(card).toContainText("FR-70");
    await expect(card).toContainText("Marque d'Alex");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Modifier la fiche" }).click();
    await expect(page.getByLabel("Acheté le (facultatif)")).toHaveValue("2026-11-15");
    await expect(page.getByLabel("Marque (facultatif)")).toHaveValue("Marque d'Alex");
    await expect(page.getByLabel("Garantie jusqu'au (facultatif)")).toHaveValue("2028-11-15");
    await expectNoA11yViolations(page);
    if (process.env.SYLAS_E2E_CAPTURES)
      await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/objet-ticket.png`, fullPage: true });
  } finally {
    await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`).catch(() => {});
    await pool.query(`DELETE FROM items WHERE id = ANY($1::uuid[])`, [[objectId, documentId]]).catch(() => {});
  }
});
