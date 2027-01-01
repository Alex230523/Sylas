import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { addDays, localDate } from "../../src/lib/time";
import { handleLowStock } from "../../src/automations/health-reminders";
import { getHealthProfile } from "../../src/domains/health/dossier";
import { runAction } from "../../src/actions/run";
import { deleteVaultDocument, getDocument, storeInVault } from "../../src/domains/documents/documents";
import { FICTIVE_AMENDMENT, FICTIVE_ANNEX, FICTIVE_CONTRACT, FICTIVE_EMPLOYMENT, scannedPdf, textPdf } from "../support/fictive-pdf";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_FAKE_AI_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FakeAnthropicRemote, reply } from "../support/fake-anthropic";
import { expectNoA11yViolations } from "./a11y";
import { openAdd, openFrom } from "./fenetres";

/**
 * Parcours du lot 3, dans l'ordre où Alex le vivra : une personne dans le CRM
 * (sans iCloud pendant les tests), son échange noté et son anniversaire ;
 * la zone santé (un complément, la prise du jour confirmée d'un geste, le
 * stock bas qui remplit la liste de courses) ; le coffre chiffré (un PDF
 * déposé, ouvert, avec sa date d'expiration) ; puis le cockpit ; enfin la
 * zone « Déposer » (un texte trié et un contrat lu par un faux Claude).
 *
 * Il reprend la session ouverte par tests/e2e/socle.spec.ts. Les zones
 * protégées (santé, coffre) demandent une connexion de moins de 10 minutes :
 * le test la « reconfirme » en rajeunissant la session en base, comme le
 * ferait Face ID (le geste lui-même est testé par le socle).
 */
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
const today = localDate();
const ai = new FakeAnthropicRemote(E2E_FAKE_AI_URL);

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
  await form.getByRole("button", { name: "Ajouter une adresse", exact: true }).click();
  await form.getByLabel("Adresses mail 1").fill("marie@example.test");
  // Anniversaire aujourd'hui (jour et mois) ; un <select> porte ses options dans son nom : viser par le champ.
  const [, month, day] = today.split("-");
  await form.locator('input[name="birthDay"]').fill(String(Number(day)));
  await form.locator('select[name="birthMonth"]').selectOption(String(Number(month)));
  await form.getByRole("button", { name: "Créer la personne" }).click();
  await expect(page.getByRole("heading", { name: "Marie Exemple", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  await openAdd(page, "Un échange");
  await page.getByLabel("Ce qui s'est dit").fill("Appel pour le tournoi de mars");
  await page.getByRole("button", { name: "Noter l'échange" }).click();
  await expect(page.getByText("Appel pour le tournoi de mars")).toBeVisible();

  await page.goto("/contacts?vue=anniversaires");
  await expect(page.getByRole("link", { name: "Marie Exemple" })).toBeVisible();
  // Communication V7 (C7) : l'annuaire des organisations montre d'abord celles qui sont reliées à un projet ;
  // un employeur lu sur une fiche reste dans « Toutes ».
  await page.goto("/contacts/organisations");
  await expect(page.getByRole("link", { name: "Club Exemple" })).toHaveCount(0);
  await page.getByRole("link", { name: /^Toutes/ }).click();
  await expect(page.getByRole("link", { name: "Club Exemple" })).toBeVisible();
  await expectNoA11yViolations(page);
});

test("santé : zone protégée, complément ajouté, prise confirmée sans nom, stock bas sur la liste de courses", async () => {
  // Session trop ancienne : la zone santé ne montre rien.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sante");
  await expect(page.getByRole("heading", { name: "Santé", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Reconfirmer/ })).toBeVisible();
  // Zone fermée : ni le bloc des mesures ni ses tuiles ne sont dans la page.
  expect(await (await page.request.get("/sante")).text()).not.toContain("Mesures de la semaine");
  await expectNoA11yViolations(page);

  await reconfirm();
  // Zone ouverte : les six mesures et leur courbe ouvrent la page (maquette validée le 24/12).
  await page.goto("/sante");
  const measures = page.getByRole("region", { name: /^Mesures de la semaine/ });
  // À ce moment du parcours aucune mesure n'est encore arrivée : le bloc le dit (les six tuiles sont vérifiées au plan 12).
  await expect(measures.getByText("Aucune mesure sur cette période.")).toBeVisible();
  await expect(measures.getByRole("link", { name: "Toutes les mesures", exact: true })).toHaveAttribute("href", "/sante/mesures");
  await expectNoA11yViolations(page);
  await page.goto("/sante/dossier");
  // Le formulaire n'est plus dans la page : il s'ouvre depuis « + Ajouter » et se referme une fois le traitement ajouté.
  const form = await openAdd(page, "Un complément ou un médicament");
  await form.getByLabel("Nom", { exact: true }).fill("Vitamine D");
  await form.getByLabel("Stock (dans l'unité)").fill("8");
  await form.getByLabel("Prévenir sous").fill("10");
  await form.getByRole("button", { name: "Ajouter le traitement" }).click();
  await expect(page.getByText("Traitement ajouté.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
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
  const profile = await openFrom(page, card.getByRole("button", { name: "Modifier la fiche" }));
  await profile.getByLabel("Groupe sanguin").selectOption("O+");
  await profile.getByLabel("Allergies et intolérances").fill("Pollen (fictif)");
  await profile.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(card.getByText("Fiche enregistrée.")).toBeVisible();
  await expect(card.getByRole("definition").filter({ hasText: "Pollen (fictif)" })).toBeVisible();
  await expectNoA11yViolations(page);

  // Deux prises de sang, la seconde collée : la ferritine fait une courbe, la valeur basse se voit au tableau de bord.
  await page.goto("/sante/dossier#prises-de-sang");
  const labs = page.getByRole("region", { name: /Prises de sang/ });
  const add = async (day: string, text: string) => {
    const lab = await openAdd(page, "Une prise de sang");
    await lab.getByLabel("Date de la prise de sang").fill(day);
    await lab.getByLabel("Coller le compte rendu (une analyse par ligne)").fill(text);
    await lab.getByRole("button", { name: "Remplir le tableau" }).click();
    await lab.getByRole("button", { name: "Enregistrer la prise de sang" }).click();
    await expect(page.getByText("Prise de sang enregistrée.")).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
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
  const upload = await openAdd(page, "Le fichier brut");
  await upload.getByLabel("Fichier brut (.txt ou .csv, 40 Mo au plus)").setInputFiles({
    name: "genome-fictif.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(lines.join("\n")),
  });
  await page.getByRole("button", { name: "Envoyer le fichier" }).click();
  await expect(page.getByText("Fichier lu et rangé (chiffré).")).toBeVisible();
  await expect(page.getByRole("region", { name: "Fichier brut" }).getByRole("definition").filter({ hasText: "23andMe" })).toBeVisible();
  const marker = await openAdd(page, "Un marqueur à suivre");
  await marker.getByLabel("Identifiant (rsid)").fill("rs1003");
  await marker.getByLabel("Libellé").fill("Marqueur d'essai");
  await marker.getByRole("button", { name: "Suivre ce marqueur" }).click();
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

test("Aujourd'hui et réglages du lot 3", async () => {
  await page.goto("/");
  const facts = page.getByRole("region", { name: "Aujourd'hui, à savoir" });
  // Plan unique 19 : l'anniversaire ouvre sa fenêtre, qui mène à la fiche du contact.
  await facts.getByRole("button", { name: /^Ouvrir : Marie Exemple/ }).click();
  await expect(page.getByRole("dialog").getByRole("link", { name: /Fiche de Marie/ })).toHaveAttribute("href", /^\/contacts\//);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  // Plan unique 09 : les prises se replient ; fermées quand tout est noté, elles se rouvrent d'un clic.
  const intakes = page.getByRole("region", { name: /Prises du jour/ });
  await intakes.getByText("Prises du jour").click();
  await expect(intakes.getByText("tout est noté")).toBeVisible();
  // Plan unique 11 : un document à renouveler mène à SA fiche, pas à la liste.
  const renew = facts.getByRole("link", { name: /^Voir : .* · (expire|expiré)/ }).first();
  await expect(renew).toBeVisible();
  await expect(renew).toHaveAttribute("href", /^\/documents\/[0-9a-f-]{36}$/);
  // Le ruban du haut reste collé en défilant (plan unique 08) : axe compterait comme masqué ce qui passe dessous.
  await page.evaluate(() => window.scrollTo(0, 0));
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

test("déposer : un texte en vrac trié en propositions, un contrat lu par Claude et ses faits sur sa fiche", async () => {
  await reconfirm();
  await page.goto("/deposer");
  await expect(page.getByRole("heading", { name: "Déposer", level: 1 })).toBeVisible();
  await expectNoA11yViolations(page);

  await ai.queue(
    reply.json({
      items: [
        { kind: "task", title: "Rappeler le garagiste (e2e)", text: "", date: "", time: "", countryCode: "", context: "" },
        { kind: "bucket", title: "Voir les aurores boréales (e2e)", text: "", date: "", time: "", countryCode: "", context: "" },
      ],
    }),
  );
  await page.getByLabel("Texte en vrac").fill("Rappeler le garagiste\nUn jour : les aurores boréales");
  await page.getByRole("button", { name: "Trier avec Claude" }).click();
  const sorted = page.getByRole("status").filter({ hasText: "2 propositions" });
  await expect(sorted).toContainText("Ajouter « Voir les aurores boréales (e2e) » à la bucket list");
  await expect(sorted.getByRole("link", { name: "Valider dans « À valider »" })).toBeVisible();

  await ai.queue(
    reply.json({
      title: "Contrat de travail — Exemple SA",
      category: "contrat",
      summary: "Contrat de travail fictif chez Exemple SA (e2e).",
      facts: [{ label: "Préavis", value: "3 mois" }],
      documentDate: "2027-02-01",
      expiresOn: "",
      tasks: [{ title: "Renvoyer le contrat signé (e2e)", dueOn: "" }],
      // Lecture v2 (29/12/2026) : rangement proposé et personnes citées.
      project: "perso",
      folder: "Emploi (e2e)",
      people: [
        {
          name: "Dominique Rangement",
          organization: "Exemple SA",
          email: "dominique.rangement@example.test",
          phone: "",
          role: "Gestionnaire RH",
        },
      ],
    }),
  );
  await page.locator('input[type="file"]').setInputFiles({
    name: "contrat.pdf",
    mimeType: "application/pdf",
    buffer: await readFile("tests/fixtures/contrat-fictif.pdf"),
  });
  await expect(page.getByText("« contrat.pdf » prêt à déposer")).toBeVisible();
  await page.getByRole("button", { name: "Déposer", exact: true }).click();
  const read = page.getByRole("status").filter({ hasText: "Contrat de travail — Exemple SA" });
  await expect(read).toContainText("1 tâche proposée");
  await expectNoA11yViolations(page);

  await read.getByRole("link", { name: "Ouvrir la fiche du document" }).click();
  // Sans titre choisi, le document prend celui que Claude a lu.
  await expect(page.getByRole("heading", { name: "Contrat de travail — Exemple SA", level: 1 })).toBeVisible();
  const panel = page.getByRole("region", { name: "Lu par SYLAS" });
  await expect(panel.getByRole("definition").filter({ hasText: "3 mois" })).toBeVisible();
  await panel.getByRole("button", { name: "Appliquer la date du document" }).click();
  await expect(page.getByText("Date du document appliquée.")).toBeVisible();
  await expectNoA11yViolations(page);

  // Rangement proposé par Claude : rien n'est rangé avant le clic d'Alex.
  await expect(page.getByText("Dossier : Emploi (e2e)")).toHaveCount(0);
  await expect(panel.locator("[data-rangement-propose]")).toContainText("Emploi (e2e)");
  await panel.getByRole("button", { name: "Ranger ici" }).click();
  await expect(page.getByText("Document rangé.")).toBeVisible();
  await expect(page.getByText("Dossier : Emploi (e2e)")).toBeVisible();
  await expect(panel.locator("[data-rangement-propose]")).toHaveCount(0);
  await expect(page.getByLabel("Sous-dossier")).toHaveValue("Emploi (e2e)");
  // Le formulaire suit : « Enregistrer » ne doit pas défaire le rangement qu'on vient d'appliquer.
  await expect(page.getByRole("region", { name: "Fiche" }).getByLabel("Contexte")).toHaveValue("perso");

  // Personne citée : ajoutée aux contacts sur demande (iCloud décoché d'office), puis reliée au document.
  await expect(panel.getByText("Dominique Rangement", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "Ajouter aux contacts : Dominique Rangement" }).click();
  await expect(page.getByText("Fiche de Dominique Rangement créée et reliée au document.")).toBeVisible();
  await expect(panel.getByRole("link", { name: "Voir la fiche" })).toBeVisible();
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/documents-fiche-rangee.png`, fullPage: true });
  const made = await pool.query<{ title: string; sync_state: string }>(
    `SELECT i.title, p.sync_state FROM crm_emails e JOIN crm_people p ON p.item_id = e.person_item_id JOIN items i ON i.id = p.item_id
      WHERE e.email = 'dominique.rangement@example.test'`,
  );
  expect(made.rows).toEqual([{ title: "Dominique Rangement", sync_state: "local" }]);
  await expectNoA11yViolations(page);

  // La liste montre l'arborescence : le projet, puis le sous-dossier.
  await page.goto("/documents");
  const tree = page.getByRole("navigation", { name: "Dossiers" });
  await tree.getByRole("link", { name: "Emploi (e2e)" }).click();
  await expect(page).toHaveURL(/dossier=Emploi/);
  await expect(page.getByRole("link", { name: "Contrat de travail — Exemple SA" })).toBeVisible();
  await expect(tree.getByRole("link", { name: "Emploi (e2e)" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("search", { name: "Filtrer les documents" }).getByLabel("Contexte")).toHaveValue("perso");
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/documents-arborescence.png`, fullPage: true });
  await expectNoA11yViolations(page);
});

test("LinkedIn (lot 20) : l'export relie les contacts existants à leur profil, et rien d'autre", async () => {
  const { id } = await runAction(pool, { kind: "owner" }, "crm.person.create", {
    inICloud: false,
    givenName: "Prunelle",
    familyName: "Témoin-Linkedin",
  });
  // Un nom ASCII dans le dossier temporaire : setInputFiles ne fait rien, sans erreur, d'un chemin accentué.
  const file = join(tmpdir(), "sylas-e2e-connections.csv");
  await writeFile(
    file,
    [
      "Notes:",
      "",
      "First Name,Last Name,URL,Email Address,Company,Position,Connected On",
      "Prunelle,Témoin-Linkedin,https://www.linkedin.com/in/prunelle-e2e,,,,01 Jan 2024",
      "Personne,Hors-Contacts,https://www.linkedin.com/in/hors-contacts-e2e,,,,01 Jan 2024",
    ].join("\n"),
  );
  await page.goto("/reglages/contacts");
  const panel = page.getByRole("region", { name: "LinkedIn" });
  await panel.getByLabel("Fichier Connections.csv").setInputFiles(file);
  await panel.getByRole("button", { name: "Relier les profils" }).click();
  await expect(panel.getByRole("status")).toContainText("1 contact relié à leur profil");
  await expect(panel.getByRole("status")).toContainText("1 relation hors de tes contacts");
  await expectNoA11yViolations(page);

  await page.goto(`/contacts/${id}`);
  await expect(page.getByRole("link", { name: "Profil LinkedIn" })).toHaveAttribute("href", "https://www.linkedin.com/in/prunelle-e2e");
  const field = page.locator("form", { has: page.getByLabel("Profil LinkedIn") });
  await field.getByLabel("Profil LinkedIn").fill("");
  await field.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.getByRole("link", { name: "Profil LinkedIn" })).toHaveCount(0);
  expect(
    (await pool.query(`SELECT count(*)::int AS n FROM crm_people p JOIN items i ON i.id = p.item_id WHERE i.title LIKE '%Hors-Contacts%'`))
      .rows[0].n,
  ).toBe(0);
});

test("plan 35 : doublons — indices, comparatif champ par champ, fusionner, ignorer ; numéro partagé ; annuler ; cercles et historique de la fiche", async () => {
  const create = async (input: Record<string, unknown>) =>
    (await runAction(pool, { kind: "owner" }, "crm.person.create", { inICloud: false, ...input })) as { id: string };
  const zoe = await create({
    givenName: "Zoé",
    familyName: "Doublon-Essai",
    emails: [{ label: "perso", value: "zoe.doublon@example.test" }],
    phones: [{ label: "mobile", value: "0470 98 76 54" }],
    notes: "Rencontrée au tournoi (fictif)",
  });
  const zoe2 = await create({
    givenName: "Zoe",
    familyName: "Doublon-Essai",
    organization: "Club Essai",
    emails: [{ label: null, value: "Zoe.Doublon+club@example.test" }],
    phones: [{ label: null, value: "+32 470 98 76 54" }],
    notes: "Préfère les messages (fictif)",
  });
  const tom = await create({ givenName: "Tom", familyName: "Foyer-Essai", phones: [{ label: "domicile", value: "02 555 77 66" }] });
  const ana = await create({ givenName: "Ana", familyName: "Foyer-Essai", phones: [{ label: "domicile", value: "+32 2 555 77 66" }] });
  // Une tâche reliée à la fiche en double : elle doit suivre la fusion.
  const task = (await runAction(pool, { kind: "owner" }, "tasks.create", { title: "Rappeler Zoé (essai)" })) as { id: string };
  await pool.query(`INSERT INTO item_links (from_item_id, to_item_id, relation, created_by) VALUES ($1, $2, 'involves', 'owner')`, [
    task.id,
    zoe2.id,
  ]);

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/contacts");
  await page.getByRole("link", { name: /^Doublons\s*\d+ à traiter$/ }).click();
  await expect(page.getByRole("heading", { name: "Doublons possibles", level: 1 })).toBeVisible();
  const list = page.getByRole("region", { name: /À examiner/ });
  const item = (name: string) => list.locator(".dup-item").filter({ hasText: name });
  await expect(item("Zoé Doublon-Essai").getByRole("list", { name: /^Indices/ })).toContainText("Même adresse : zoe.doublon@example.test");
  await expect(item("Zoé Doublon-Essai")).toContainText("Probable");
  // Deux personnes d'un même foyer : un indice, pas une fusion.
  await expect(item("Tom Foyer-Essai")).toContainText("Numéro partagé +3225557766 : peut-être deux personnes d'un même foyer");
  await expect(item("Tom Foyer-Essai")).toContainText("À vérifier");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan35-doublons-1440.png`, fullPage: true });
  await item("Tom Foyer-Essai")
    .getByRole("button", { name: /^Ignorer/ })
    .click();
  await expect(item("Tom Foyer-Essai")).toHaveCount(0);

  // Comparatif champ par champ, puis fusion avec choix.
  await item("Zoé Doublon-Essai")
    .getByRole("link", { name: /^Comparer et fusionner/ })
    .click();
  const compare = page.getByRole("region", { name: /^Comparer « / });
  const table = compare.getByRole("region", { name: "Comparatif champ par champ" });
  await expect(table.getByRole("row", { name: /Organisation/ })).toContainText("d'un seul côté : gardé");
  await expect(table.getByRole("row", { name: /Prénom/ })).toContainText("différent");
  const form = compare.getByRole("form", { name: "Fusionner les deux fiches" });
  // Fiches propres à SYLAS : pas de case « supprimer d'iCloud ».
  await expect(form.getByText(/des contacts iCloud/)).toHaveCount(0);
  await form
    .getByRole("radio", { name: /Zoé Doublon-Essai/ })
    .first()
    .check();
  await form.getByRole("group", { name: "Prénom" }).getByRole("radio", { name: "Zoé" }).check();
  await expect(form.getByRole("group", { name: "Notes" }).getByRole("radio", { name: "Garder les deux, l'un sous l'autre" })).toBeChecked();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan35-comparer-1440.png`, fullPage: true });
  page.once("dialog", (dialog) => void dialog.accept());
  await form.getByRole("button", { name: "Fusionner" }).click();
  await expect(page).toHaveURL(new RegExp(`/contacts/${zoe.id}$`));
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Zoé Doublon-Essai");
  await expect(page.getByText("Club Essai").first()).toBeVisible();
  await expect(page.getByText("Rappeler Zoé (essai)").first()).toBeVisible();
  // Communication V7 (C4) : historique et cercles vivent dans l'onglet Détails de la fiche.
  await page.getByRole("navigation", { name: "Onglets de la fiche" }).getByRole("link", { name: "Détails" }).click();
  const history = page.getByRole("region", { name: /Historique de la fiche/ });
  await expect(history.getByRole("list", { name: "Fusions" })).toContainText("« Zoe Doublon-Essai » fusionnée ici");
  await expect(history).toContainText("Contacts : fiches fusionnées");
  expect((await page.request.get(`/contacts/${zoe2.id}`)).status()).toBe(404);

  // Cercles : la fiche range ses rendez-vous dans Famille.
  const circles = page.getByRole("region", { name: /Cercles et projets/ });
  await circles.getByRole("checkbox", { name: "Famille" }).check();
  await expect(circles.getByText("Cercles enregistrés.")).toBeVisible();
  expect((await pool.query<{ tags: string[] }>(`SELECT tags FROM crm_people WHERE item_id = $1`, [zoe.id])).rows[0]!.tags).toContain(
    "famille",
  );
  await circles.getByRole("checkbox", { name: "Famille" }).uncheck();
  await expect(circles.getByRole("checkbox", { name: "Famille" })).not.toBeChecked();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan35-fiche-1440.png`, fullPage: true });

  // Annuler : les deux fiches redeviennent distinctes, la tâche revient à la fiche d'origine.
  await page.goto(`/contacts/${zoe.id}?onglet=details`);
  page.once("dialog", (dialog) => void dialog.accept());
  await history.getByRole("button", { name: /^Annuler la fusion/ }).click();
  await expect(history.getByText("annulée", { exact: true })).toBeVisible();
  await page.goto(`/contacts/${zoe2.id}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Zoe Doublon-Essai");
  await expect(page.getByText("Rappeler Zoé (essai)").first()).toBeVisible();

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/contacts/doublons?a=${zoe.id}&b=${zoe2.id}`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan35-comparer-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  for (const id of [zoe.id, zoe2.id, tom.id, ana.id, task.id]) await pool.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [id]);
});

test("plan 36 : contacts d'urgence — zone verrouillée, association du texte libre, ajout, ordre, numéro préféré, rien côté CRM", async () => {
  await pool.query(`DELETE FROM health_emergency_contacts`);
  // La fiche de base d'avant, remise telle quelle à la fin.
  const profileBefore = await getHealthProfile(pool, keyring);
  const create = async (input: Record<string, unknown>) =>
    (await runAction(pool, { kind: "owner" }, "crm.person.create", { inICloud: false, ...input })) as { id: string };
  const lina = await create({ givenName: "Lina", familyName: "Repère-Essai", phones: [{ label: "mobile", value: "0471 11 22 33" }] });
  const omar = await create({
    givenName: "Omar",
    familyName: "Repère-Essai",
    phones: [
      { label: "mobile", value: "0472 99 88 77" },
      { label: "fixe", value: "02 555 44 33" },
    ],
  });

  // Verrouillé : rien ne s'affiche, et l'écriture est refusée sans reconfirmer.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto("/sante");
  await expect(page.getByRole("button", { name: /Reconfirmer/ })).toBeVisible();
  await expect(page.getByRole("region", { name: /Contacts d'urgence/ })).toHaveCount(0);
  const refused = await page.request.post("/api/medical/emergency-contacts", {
    data: { personId: lina.id },
    headers: { origin: E2E_BASE_URL },
  });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).error).toBe("RECENT_AUTH_REQUIRED");
  expect((await pool.query(`SELECT 1 FROM health_emergency_contacts`)).rowCount).toBe(0);

  // Reconfirmé : le texte libre est gardé, et SYLAS propose de le relier à la fiche, sans rien faire seul.
  await reconfirm();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/sante");
  await page.getByRole("button", { name: "Modifier la fiche" }).click();
  await page.getByLabel("Contacts d'urgence (texte libre)").fill("Lina Repère-Essai, 0471 11 22 33");
  await page.getByRole("button", { name: "Enregistrer la fiche" }).click();
  await expect(page.getByText("Fiche enregistrée.")).toBeVisible();
  const panel = page.getByRole("region", { name: /Contacts d'urgence/ });
  await expect(panel.getByText("Lina Repère-Essai, 0471 11 22 33")).toBeVisible();
  expect((await pool.query(`SELECT 1 FROM health_emergency_contacts`)).rowCount).toBe(0);
  const proposals = panel.getByRole("list", { name: "Fiches qui semblent nommées dans ce texte" });
  await expect(proposals).toContainText("même numéro");
  await proposals.getByRole("button", { name: "Associer Lina Repère-Essai" }).click();
  const list = panel.getByRole("list", { name: "Contacts d'urgence, dans l'ordre d'appel" });
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("link", { name: "0471 11 22 33 · mobile" })).toHaveAttribute("href", "tel:+32471112233");
  await expect(proposals).toHaveCount(0);

  // Ajout : la fiche, puis son numéro fixe et le lien.
  await panel.getByText("Ajouter un contact d'urgence").click();
  const add = panel.locator("form").filter({ has: page.getByRole("button", { name: "Ajouter", exact: true }) });
  await add.getByLabel("Personne (dans les contacts)").fill("omar rep");
  await add.getByRole("button", { name: "Omar Repère-Essai" }).click();
  await add.locator('select[name="phone"]').selectOption("02 555 44 33");
  await add.locator('select[name="relation"]').selectOption("parent");
  await add.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("listitem").nth(1)).toContainText("2. Omar Repère-Essai");
  await expect(list.getByRole("listitem").nth(1)).toContainText("parent");

  // L'ordre d'appel : Omar passe en premier, la fiche de base le suit.
  await list.getByRole("button", { name: "Monter Omar Repère-Essai" }).click();
  await expect(list.getByRole("listitem").first()).toContainText("1. Omar Repère-Essai");
  await expect(page.getByRole("region", { name: "Fiche" })).toContainText("1. Omar Repère-Essai (parent) — 02 555 44 33");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan36-sante-1440.png`, fullPage: true });

  // Modifier : numéro préféré et lien.
  const omarItem = list.getByRole("listitem").first();
  await omarItem.getByText("Modifier").click();
  await omarItem.locator('select[name="phone"]').selectOption("0472 99 88 77");
  await omarItem.locator('select[name="relation"]').selectOption("sibling");
  await omarItem.getByRole("button", { name: "Enregistrer Omar Repère-Essai" }).click();
  await expect(list.getByRole("listitem").first()).toContainText("frère ou sœur");
  await expect(list.getByRole("listitem").first().getByRole("link", { name: "0472 99 88 77 · mobile" })).toBeVisible();

  // La fiche du CRM n'en montre rien, son historique non plus ; aucune notification.
  await page.goto(`/contacts/${omar.id}`);
  await expect(page.getByRole("heading", { name: "Omar Repère-Essai", level: 1 })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/urgence/i);
  expect((await pool.query(`SELECT 1 FROM item_links WHERE from_item_id = $1 OR to_item_id = $1`, [omar.id])).rowCount).toBe(0);
  expect(JSON.stringify((await pool.query(`SELECT payload FROM events WHERE type = 'health.record_changed'`)).rows)).not.toContain(omar.id);

  // Retirer : la fiche reste dans Contacts ; Lina remonte en premier.
  await page.goto("/sante");
  page.once("dialog", (dialog) => void dialog.accept());
  await list.getByRole("button", { name: "Retirer Omar Repère-Essai" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list.getByRole("listitem").first()).toContainText("1. Lina Repère-Essai");

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sante#urgence");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan36-sante-390.png`, fullPage: true });

  // Session trop ancienne entre-temps : modifier est refusé, la page se referme.
  const remaining = (await pool.query<{ id: string }>(`SELECT id FROM health_emergency_contacts`)).rows[0]!.id;
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  expect(
    (
      await page.request.patch(`/api/medical/emergency-contacts/${remaining}`, {
        data: { relation: "friend" },
        headers: { origin: E2E_BASE_URL },
      })
    ).status(),
  ).toBe(403);
  await page.reload();
  await expect(page.getByRole("button", { name: /Reconfirmer/ })).toBeVisible();
  await reconfirm();
  await page.setViewportSize({ width: 1280, height: 720 });

  await pool.query(`DELETE FROM health_emergency_contacts`);
  await runAction(pool, { kind: "owner" }, "health.profile.save", profileBefore, {}, { keyring: () => keyring });
  for (const id of [lina.id, omar.id]) await pool.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [id]);
});

test("plan 37 : mutuelle — contrat lu sur place, valeurs sourcées, page relue, échéance vérifiée, scan, avenant, doublon, zone verrouillée", async () => {
  const store = (title: string, bytes: Buffer) =>
    storeInVault(pool, keyring, { title, category: "sante" }, { name: "mutuelle-fictive.pdf", bytes }, "owner");
  const contract = await store("Mutuelle fictive (e2e-37)", textPdf(FICTIVE_CONTRACT));
  const aiBefore = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_calls`)).rows[0]!.n;
  await reconfirm();
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Depuis le document : lire sur place, sans IA.
  await page.goto(`/documents/${contract}`);
  const panel = page.getByRole("region", { name: "Couverture" });
  await expect(panel).toContainText("sans IA et sans rien envoyer");
  await panel.getByRole("button", { name: "Lire le contrat sur place" }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${contract}/couverture$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Couverture — Mutuelle fictive (e2e-37)");
  // Lu n'est pas vérifié : rien ne passe pour relu.
  await expect(page.getByText("9 proposées, à relire")).toBeVisible();
  const values = page.getByRole("region", { name: "Ce que dit le document" });
  await expect(values).toContainText("Mutualité Exemple");
  await expect(values.getByRole("list", { name: "Sources dans le document" }).first()).toContainText(
    "p. 1 · « Organisme : Mutualité Exemple »",
  );
  await expect(values.getByRole("link", { name: "ouvrir le PDF à cette page" }).first()).toHaveAttribute(
    "href",
    `/api/documents/${contract}/fichier#page=1`,
  );
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan37-couverture-1440.png`, fullPage: true });

  // L'extrait se relit dans sa page.
  await values.getByRole("list", { name: "Garanties" }).getByRole("link", { name: "p. 2" }).first().click();
  await expect(page.getByRole("heading", { name: "Page 2 sur 3", level: 1 })).toBeVisible();
  await expect(page.locator("mark").first()).toContainText("Hospitalisation en chambre commune");
  await expectNoA11yViolations(page);
  await page.goBack();

  // L'échéance attend la vérification ; ensuite seulement, elle se pose sur le document.
  const deadline = page.getByRole("region", { name: "Échéance" });
  await expect(deadline).toContainText("jamais sur une supposition");
  await values.getByRole("button", { name: "C'est bien ça : Fin de la couverture" }).click();
  await deadline.getByRole("button", { name: /Mettre l'échéance du .* sur le document/ }).click();
  await expect(deadline.getByText("Échéance posée sur le document.")).toBeVisible();
  expect((await getDocument(pool, contract, keyring))!.expiresOn).toBe("2027-12-31");
  expect((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_calls`)).rows[0]!.n).toBe(aiBefore);

  // Un scan : rien n'est proposé, tout se saisit.
  const scan = await store("Mutuelle scannée (e2e-37)", scannedPdf());
  await page.goto(`/documents/${scan}`);
  await page.getByRole("region", { name: "Couverture" }).getByRole("button", { name: "Lire le contrat sur place" }).click();
  await expect(page.getByText("Saisie à la main : aucun texte lisible dans ce PDF (un scan ?).")).toBeVisible();
  await expect(page.getByText("9 à vérifier", { exact: true })).toBeVisible();
  const scanValues = page.getByRole("region", { name: "Ce que dit le document" });
  await scanValues.getByText("Saisir").nth(0).click();
  await scanValues.getByLabel("Organisme", { exact: true }).fill("Mutualité Exemple");
  await scanValues.getByRole("button", { name: "Enregistrer : Organisme" }).click();
  await expect(page.getByText("8 à vérifier", { exact: true })).toBeVisible();

  // L'avenant : reconnu, rattaché d'un geste, il remplace la garantie du contrat.
  const amendment = await store("Avenant mutuelle (e2e-37)", textPdf(FICTIVE_AMENDMENT));
  await page.goto(`/documents/${amendment}`);
  await page.getByRole("region", { name: "Couverture" }).getByRole("button", { name: "Lire le contrat sur place" }).click();
  await expect(page.locator(".chip").filter({ hasText: "Avenant" })).toBeVisible();
  const link = page.getByRole("region", { name: "Contrat de cet avenant" });
  await link.getByRole("button", { name: "Rattacher à ce contrat" }).click();
  await expect(link.getByText("Avenant rattaché.")).toBeVisible();
  await page.goto(`/documents/${contract}/couverture`);
  const withAmendments = page.getByRole("region", { name: "Avec les avenants" });
  await expect(withAmendments.getByRole("listitem").filter({ hasText: "plafond 4 000 €" })).toContainText("modifié par avenant");

  // Le même fichier déposé deux fois : signalé, rien de supprimé.
  const twice = await store("Mutuelle fictive, deuxième dépôt (e2e-37)", textPdf(FICTIVE_CONTRACT));
  await page.goto(`/documents/${twice}`);
  await page.getByRole("region", { name: "Couverture" }).getByRole("button", { name: "Lire le contrat sur place" }).click();
  await expect(page.getByText(/Même fichier que « Mutuelle fictive \(e2e-37\) » : garde une seule fiche\./)).toBeVisible();

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/documents/${contract}/couverture`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan37-couverture-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Zone verrouillée : la fiche et sa page ne s'affichent plus, la lecture est refusée.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  await page.goto(`/documents/${contract}/couverture`);
  await expect(page.getByRole("button", { name: /Reconfirmer/ })).toBeVisible();
  await expect(page.getByText("Mutualité Exemple")).toHaveCount(0);
  await page.goto(`/documents/${contract}/couverture/page/1`);
  await expect(page.getByText("Mutualité Exemple")).toHaveCount(0);
  const refused = await page.request.post(`/api/documents/${contract}/couverture/lire`, { data: {}, headers: { origin: E2E_BASE_URL } });
  expect(refused.status()).toBe(403);
  expect((await refused.json()).error).toBe("RECENT_AUTH_REQUIRED");
  await reconfirm();

  for (const id of [contract, scan, amendment, twice]) await deleteVaultDocument(pool, id, "owner");
});

test("plan 38 : assurance de l'employeur — relevée au dépôt, annexe demandée, activée seulement une fois vérifiée, remboursement suivi, rappel neutre annulé, doublon", async () => {
  // Le dépôt passe par la vraie route du coffre : c'est là que le contrat de travail est relevé.
  const deposit = async (title: string, pages: string[][], category: string) => {
    const response = await page.request.post("/api/documents/coffre", {
      headers: { origin: E2E_BASE_URL },
      multipart: {
        fichier: { name: "document-fictif.pdf", mimeType: "application/pdf", buffer: textPdf(pages) },
        titre: title,
        categorie: category,
      },
    });
    expect(response.status()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  };
  const outboxBefore = (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM mail_outbox`)).rows[0]!.n;
  await reconfirm();
  await page.setViewportSize({ width: 1440, height: 1000 });
  const employment = await deposit("Contrat de travail (e2e-38)", FICTIVE_EMPLOYMENT, "contrat");

  // La proposition : la mention avec sa page, l'annexe à demander ; rien d'activé.
  await page.goto(`/documents/${employment}`);
  const panel = page.getByRole("region", { name: "Couverture" });
  await expect(panel).toContainText("mentionne une assurance collective");
  await expect(panel.getByRole("list", { name: "Où le contrat parle d'assurance" })).toContainText(
    "p. 2 · « Le travailleur bénéficie de l'assurance hospitalisation collective",
  );
  await panel.getByRole("button", { name: "Ajouter la demande à mes tâches : annexe 3" }).click();
  await expect(panel.getByText("Tâche ajoutée : rien n'a été envoyé.")).toBeVisible();
  await expectNoA11yViolations(page);
  await panel.getByRole("button", { name: "Proposer une couverture à confirmer" }).click();
  await expect(page).toHaveURL(new RegExp(`/documents/${employment}/couverture$`));
  await expect(page.locator(".chip").filter({ hasText: "À confirmer" })).toBeVisible();
  const employer = page.getByRole("region", { name: "Assurance de l'employeur" });
  await employer.getByRole("button", { name: "Activer la couverture" }).click();
  await expect(employer.getByText(/la mention de l'employeur ne suffit pas/)).toBeVisible();
  await expect(page.getByRole("region", { name: /Demandes de remboursement/ })).toContainText("Couverture à confirmer");

  // L'annexe : déposée, lue sur place, ses garanties, justificatifs et délais vérifiés.
  const annex = await deposit("Annexe 3 assurance groupe (e2e-38)", FICTIVE_ANNEX, "sante");
  await page.goto(`/documents/${annex}`);
  await page.getByRole("region", { name: "Couverture" }).getByRole("button", { name: "Lire le contrat sur place" }).click();
  const values = page.getByRole("region", { name: "Ce que dit le document" });
  for (const label of ["Garanties", "Justificatifs", "Délais"]) {
    await values.getByRole("button", { name: `C'est bien ça : ${label}` }).click();
    await expect(values.getByRole("button", { name: `C'est bien ça : ${label}` })).toHaveCount(0);
  }

  // Reliée, l'annexe permet d'activer.
  await page.goto(`/documents/${employment}/couverture`);
  await employer.getByLabel("Annexe qui décrit l'assurance").selectOption({ label: "Annexe 3 assurance groupe (e2e-38)" });
  await employer.getByRole("button", { name: "Relier l'annexe" }).click();
  await expect(employer.getByText("Annexe reliée.")).toBeVisible();
  await expect(employer).toContainText("2 vérifiées");
  await employer.getByRole("button", { name: "Activer la couverture" }).click();
  await expect(page.locator(".chip").filter({ hasText: "Active" })).toBeVisible();

  // Une demande : la limite part du fait et de la clause vérifiée ; le rappel est une tâche neutre.
  const claims = page.getByRole("region", { name: /Demandes de remboursement/ });
  await claims.getByText("Nouvelle demande").click();
  // Le fait il y a 20 jours : limite dans 10 jours, rappel dans 3 (dans la vue « À venir » de 14 jours).
  const fact = addDays(today, -20);
  await claims.getByLabel("Date du fait").fill(fact);
  await claims.getByLabel("Délai à respecter (vérifié)").selectOption("Déclarer le sinistre dans les 30 jours");
  await claims.getByRole("button", { name: "Ouvrir la demande" }).click();
  await expect(claims.getByText("Demande ouverte : rien n'a été envoyé.")).toBeVisible();
  const card = claims.getByRole("list", { name: "Demandes de remboursement" }).getByRole("listitem").first();
  await expect(card).toContainText("À préparer");
  await expect(card).toContainText("À envoyer avant le");
  await expect(card).toContainText("Rappel le");
  const reminder = (
    await pool.query<{ title: string; summary: string | null }>(
      `SELECT i.title, i.summary FROM coverage_claims c JOIN items i ON i.id = c.reminder_task_id WHERE c.coverage_document_id = $1`,
      [employment],
    )
  ).rows[0]!;
  expect(reminder).toEqual({ title: "Demande de remboursement à envoyer", summary: null });
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan38-employeur-1440.png`, fullPage: true });

  // Les tâches à venir (et l'agenda) ne montrent que le titre neutre.
  await page.goto("/taches?vue=a-venir");
  await expect(page.getByText("Demande de remboursement à envoyer").first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/plafond|Hospitalisation :/);

  // Rappel annulé, puis « J'ai envoyé » : SYLAS n'envoie rien.
  await page.goto(`/documents/${employment}/couverture`);
  await card.getByRole("button", { name: /^Annuler le rappel/ }).click();
  await expect(card.getByText("Rappel annulé.").first()).toBeVisible();
  await card.getByRole("button", { name: /^J'ai envoyé/ }).click();
  await card.getByRole("button", { name: "Confirmer : Envoyé" }).click();
  await expect(card.locator(".chip").filter({ hasText: "Envoyé" })).toBeVisible();
  expect((await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM mail_outbox`)).rows[0]!.n).toBe(outboxBefore);

  // Doublon de dépôt : le même contrat n'est pas reproposé.
  const twice = await deposit("Contrat de travail, copie (e2e-38)", FICTIVE_EMPLOYMENT, "contrat");
  await page.goto(`/documents/${twice}`);
  await expect(page.getByRole("region", { name: "Couverture" })).toContainText("Même fichier qu'un contrat déjà déposé");

  // Téléphone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/documents/${employment}/couverture`);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/plan38-employeur-390.png`, fullPage: true });
  await page.setViewportSize({ width: 1280, height: 720 });

  // Zone verrouillée : ouvrir une demande est refusé.
  await pool.query(`UPDATE "session" SET "createdAt" = now() - interval '1 hour'`);
  const refused = await page.request.post(`/api/documents/${employment}/couverture/demandes`, {
    data: { triggerKind: "autre", triggerOn: today, guarantee: "x" },
    headers: { origin: E2E_BASE_URL },
  });
  expect(refused.status()).toBe(403);
  await reconfirm();

  await pool.query(
    `UPDATE items SET archived_at = now() WHERE kind = 'task' AND archived_at IS NULL
        AND title IN ('Demande de remboursement à envoyer', 'Demander « annexe 3 » de l''assurance à l''employeur')`,
  );
  for (const id of [employment, annex, twice]) await deleteVaultDocument(pool, id, "owner");
});
