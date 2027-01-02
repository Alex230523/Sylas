import { expect, test, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 07B (seconde partie) : répondre à tous et transférer dans la fenêtre de rédaction, les
 * contrôles avant envoi (pièce promise, prénom, jour / date, montant), et un compte « texte seul » qui montre
 * l'aperçu dégradé et demande l'accord. Un faux compte : rien ne part chez un fournisseur, on lit la boîte d'envoi.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let mailId = "";
const SUBJECT = "Location de la salle (e2e-07c)";
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-mails-reponses-${name}.png` })
    : Promise.resolve();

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
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-07c', 'gmail', 'Gmail e2e-07c', true, '{"address":"alex.e2e07c@example.test","provider":"google","triageFrom":"2026-01-01T00:00:00.000Z"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true, config = EXCLUDED.config`,
  );
  const item = await createItem(
    pool,
    { kind: "mail", title: SUBJECT, summary: "Résumé fictif", source: "e2e-07c", externalId: "e2e-07c-1" },
    "connector:e2e-07c",
  );
  mailId = item.id;
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, message_id_header, folder, from_name, from_address,
                                to_addresses, cc_addresses, subject, snippet, body_text, attachments, received_at, is_read)
     VALUES ($1, 'e2e-07c', 'e2e-07c-1', 'fil-07c', '<e2e-07c-1@example.test>', 'inbox', 'Camille Exemple', 'camille@example.test',
             '[{"name":"Alex","address":"alex.e2e07c@example.test"},{"name":"Bo Essai","address":"bo@example.test"}]',
             '[{"name":null,"address":"lea@example.test"}]', $2, 'Extrait fictif',
             'Bonjour à tous,\nLa location coûte 125,50 €.\nCamille', '[{"id":"a1","filename":"plan.pdf","mimeType":"application/pdf","size":2048,"inline":false}]',
             now() - interval '1 hour', true)`,
    [item.id, SUBJECT],
  );
  await pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary, needs_reply) VALUES ($1, 'done', 'action', 2, 'rules', 'Résumé fictif', true)`,
    [item.id],
  );
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM mail_outbox WHERE connector_id = 'e2e-07c'`).catch(() => {});
  await pool
    ?.query(`DELETE FROM mail_drafts WHERE connector_id = 'e2e-07c' OR mail_item_id = $1 OR forward_of = $1`, [mailId])
    .catch(() => {});
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [mailId]).catch(() => {});
  await pool?.query(`DELETE FROM mail_signatures WHERE connector_id = 'e2e-07c'`).catch(() => {});
  await pool?.query(`DELETE FROM connectors WHERE id = 'e2e-07c'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const composer = () => page.locator(".composer-window").filter({ visible: true });
const drafts = async () =>
  (
    await pool.query<{ kind: string; status: string; forward_of: string | null; reply_all: boolean }>(
      `SELECT kind, status, forward_of, reply_all FROM mail_drafts WHERE mail_item_id = $1 OR forward_of = $1 ORDER BY created_at`,
      [mailId],
    )
  ).rows;

test("répondre à tous : compte figé, copie sans soi, citation protégée ; les contrôles disent leur cause", async () => {
  await page.goto(`/mails/${mailId}`);
  await page.getByRole("button", { name: "Répondre à tous" }).click();
  await expect(composer().getByRole("heading", { name: `Re: ${SUBJECT}` })).toBeVisible();
  await expect(composer().getByText("compte qui a reçu le mail")).toBeVisible();
  await expect(composer().getByLabel("À", { exact: true })).toHaveValue("Camille Exemple <camille@example.test>");
  await expect(composer().getByLabel("Cc", { exact: true })).toHaveValue("Bo Essai <bo@example.test>, lea@example.test");
  await composer().getByText("Message d'origine, cité sous ta réponse (non modifiable)").click();
  await expect(composer().locator(".composer-original-text")).toContainText("Camille Exemple <camille@example.test> a écrit :");
  await expect(composer().locator(".composer-original-text")).toContainText("> La location coûte 125,50 €.");

  const text = composer().getByRole("textbox", { name: "Paragraphe 1", exact: true });
  await text.fill("Bonjour Sophie, je paie les 120 € lundi 23/12/2026. Voir le reçu ci-joint.");
  await composer().getByRole("button", { name: "Envoyer", exact: true }).click();
  const problems = composer().locator(".composer-problems");
  await expect(problems).toContainText("Le texte annonce une pièce jointe, mais aucune n'est jointe.");
  await expect(problems).toContainText("Tu salues « Sophie », mais le destinataire s'appelle Camille Exemple.");
  await expect(problems).toContainText("« lundi 23/12/2026 » : le 23 décembre 2026 est un mercredi.");
  await expect(problems).toContainText("Le montant 120 € n'apparaît pas dans le mail d'origine (125,50 €).");
  await expectNoA11yViolations(page);
  await capture("controles");
  await problems.getByRole("button", { name: "Corriger" }).click();

  await text.fill("Bonjour Camille, je paie les 125,50 € mercredi 23/12/2026.");
  await composer().getByLabel("Suivre la réponse (tâche en attente, relance proposée après 5 jours)").check();
  await composer().getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(page.getByText("Réponse en cours d'envoi : le worker l'envoie dans les secondes qui viennent.")).toBeVisible();
  await expect.poll(async () => (await drafts())[0]).toMatchObject({ kind: "reply", status: "queued", reply_all: true });
  const outbox = await pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE mail_item_id = $1 AND operation = 'send'`, [mailId]);
  expect(outbox.rows[0].n).toBe(1);
});

test("transférer depuis le fil : objet « Fwd: », pièce du mail d'origine reprise, retirée, rappelée avant l'envoi", async () => {
  await page.goto(`/mails?compte=e2e-07c&fil=${mailId}`);
  const reader = page.getByRole("region", { name: "Lecture" });
  // Un fil d'un seul message s'ouvre déplié : les gestes de réponse sont sous le corps.
  await expect(reader.getByRole("button", { name: /replier ce message/ })).toBeVisible();
  await reader.getByRole("group", { name: "Répondre à ce message" }).getByRole("button", { name: "Transférer" }).click();
  await expect(composer().getByRole("heading", { name: `Fwd: ${SUBJECT}` })).toBeVisible();
  // La pièce du mail transféré suit (relue chez le fournisseur à l'envoi) ; Alex la retire, l'écran le rappelle.
  const pieces = composer().getByRole("list", { name: "Pièces jointes" });
  await expect(pieces.getByRole("listitem")).toContainText(["plan.pdf · 2 Ko · du mail transféré"]);
  await pieces.getByRole("button", { name: "Retirer « plan.pdf »" }).click();
  await expect(composer().getByText("« plan.pdf » retiré.")).toBeVisible();
  await composer().getByLabel("À", { exact: true }).fill("staff@example.test");
  await composer().getByRole("textbox", { name: "Paragraphe 1", exact: true }).fill("Pour info.");
  await composer().getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(composer().locator(".composer-problems")).toContainText(
    "Une pièce jointe du mail transféré a été retirée : elle ne partira pas.",
  );
  await composer().getByRole("button", { name: "Poursuivre l'envoi" }).click();
  await expect(page.getByText("Mail placé dans la boîte d'envoi").first()).toBeVisible();
  await expect.poll(async () => (await drafts()).find((d) => d.forward_of)).toMatchObject({ kind: "new", status: "queued" });
});

// Une image de 1 × 1 pixel, fictive.
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("joindre un fichier et insérer une image : texte alternatif, largeur, aperçu avec les pièces identifiées", async () => {
  await page.goto("/mails");
  await page.getByRole("button", { name: "Nouveau mail", exact: true }).click();
  await composer().getByLabel("De").selectOption("e2e-07c");
  await composer().getByLabel("À", { exact: true }).fill("bo@example.test");
  await composer().getByLabel("Objet").fill("Plan et inscription (e2e-07c)");
  await composer().getByRole("textbox", { name: "Paragraphe 1", exact: true }).fill("Voici le plan, et le formulaire ci-joint.");

  const files = page.waitForEvent("filechooser");
  await composer().getByRole("button", { name: "Joindre un fichier" }).click();
  await (
    await files
  ).setFiles({ name: "Inscription été.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 formulaire fictif") });
  await expect(composer().getByRole("list", { name: "Pièces jointes" }).getByRole("listitem")).toContainText([
    "Inscription été.pdf · 1 Ko",
  ]);

  await composer().getByRole("textbox", { name: "Paragraphe 1", exact: true }).click();
  await composer().getByRole("button", { name: "Plus d'outils" }).click();
  const image = page.waitForEvent("filechooser");
  await composer().getByRole("toolbar", { name: "Mise en forme" }).getByRole("button", { name: "Image", exact: true }).click();
  await (await image).setFiles({ name: "plan.png", mimeType: "image/png", buffer: PIXEL });
  const tools = composer().getByRole("group", { name: "Réglages de l'image 2" });
  await expect(tools.getByLabel("Texte alternatif")).toBeFocused();
  await tools.getByLabel("Texte alternatif").fill("Plan d'accès à la salle");
  const width = tools.getByRole("slider");
  await width.focus();
  await width.press("ArrowRight");
  await width.press("ArrowRight");
  await tools.getByRole("button", { name: "Centrée" }).click();
  await expect(composer().getByRole("button", { name: "Image 2 : Plan d'accès à la salle" })).toBeVisible();
  await expectNoA11yViolations(page);
  await capture("pieces");

  const draft = async () =>
    (
      await pool.query<{ id: string; document: { blocks: { type: string; alt?: string; width?: number; align?: string }[] } }>(
        `SELECT id, document FROM mail_drafts WHERE subject = 'Plan et inscription (e2e-07c)'`,
      )
    ).rows[0];
  await expect
    .poll(async () => (await draft())?.document.blocks.find((b) => b.type === "image"))
    .toMatchObject({
      alt: "Plan d'accès à la salle",
      width: 60,
      align: "center",
    });
  const stored = await pool.query(`SELECT inline FROM mail_draft_attachments WHERE draft_id = $1 ORDER BY position`, [(await draft())!.id]);
  expect(stored.rows.map((r) => r.inline)).toEqual([false, true]);

  await composer().getByRole("button", { name: "Aperçu" }).click();
  const preview = page.getByRole("dialog", { name: "Aperçu du mail" });
  await expect(preview.frameLocator("iframe").getByRole("img", { name: "Plan d'accès à la salle" })).toHaveAttribute(
    "src",
    /^data:image\/png;base64,/,
  );
  await expect(preview.locator(".compose-preview-attachments")).toContainText("Inscription été.pdf · 1 Ko");
  await preview.getByText("Version texte (clients sans HTML)").click();
  await expect(preview.locator("pre")).toContainText("[Image : Plan d'accès à la salle]");
  await preview.getByRole("button", { name: "Fermer" }).click();

  // « ci-joint » avec une pièce jointe : rien à signaler, le mail part.
  await composer().getByRole("button", { name: "Envoyer", exact: true }).click();
  await expect(page.getByText("Mail placé dans la boîte d'envoi").first()).toBeVisible();
});

test("signatures : réglées par compte, proposées selon les destinataires, retouchées pour un mail sans être écrasées", async () => {
  await page.goto("/reglages/mails");
  // Les réglages d'une boîte se lisent sur sa ligne et se changent dans une fenêtre (règle 8 des Réglages).
  const boxes = page.getByRole("region", { name: /^Boîtes branchées/ });
  await expect(boxes.getByText(/archive importée : tout/).first()).toBeVisible();
  await boxes.getByRole("button", { name: "Modifier : Gmail e2e-07c" }).click();
  const edit = page.getByRole("dialog", { name: "Modifier « Gmail e2e-07c »" });
  await edit.getByLabel("Archive importée (mois)").fill("12");
  await expectNoA11yViolations(page);
  const shots = process.env.SYLAS_E2E_CAPTURES;
  if (shots) await page.screenshot({ path: `${shots}/reglages-mails-fenetre.png` });
  await edit.getByRole("button", { name: "Enregistrer" }).click();
  await expect(edit).toBeHidden();
  await expect(boxes.getByRole("status").filter({ hasText: "Boîte mise à jour." })).toBeVisible();
  await expect(boxes.getByText(/archive importée : 12 mois/)).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/reglages-mails-boites.png` });
  const panel = page.getByRole("region", { name: "Gmail e2e-07c — alex.e2e07c@example.test" });
  // Une signature tient sur une ligne ; son éditeur s'ouvre dans une fenêtre, qui se ferme une fois enregistrée.
  await expect(panel.getByText("Pas encore écrite")).toHaveCount(2);
  await panel.getByRole("button", { name: "Écrire : Complète (Gmail e2e-07c)" }).click();
  const full = page.getByRole("dialog", { name: "Signature : Complète (Gmail e2e-07c)" });
  await full.getByRole("textbox", { name: "Complète (Gmail e2e-07c)", exact: true }).fill("Alex Essai\nClub fictif");
  await full.getByRole("button", { name: "Enregistrer : Complète (Gmail e2e-07c)" }).click();
  await expect(full).toBeHidden();
  await expect(panel.getByText("Signature enregistrée.").first()).toBeVisible();
  await expect(panel.getByText("Alex Essai · Club fictif")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Modifier : Complète (Gmail e2e-07c)" })).toBeVisible();
  await panel.getByRole("button", { name: "Écrire : Courte (Gmail e2e-07c)" }).click();
  const short = page.getByRole("dialog", { name: "Signature : Courte (Gmail e2e-07c)" });
  await short.getByRole("textbox", { name: "Courte (Gmail e2e-07c)", exact: true }).fill("Alex");
  await short.getByRole("button", { name: "Enregistrer : Courte (Gmail e2e-07c)" }).click();
  await expect(short).toBeHidden();
  if (shots) await page.screenshot({ path: `${shots}/reglages-mails-signatures.png` });
  await expect
    .poll(async () => (await pool.query(`SELECT count(*)::int AS n FROM mail_signatures WHERE connector_id = 'e2e-07c'`)).rows[0].n)
    .toBe(2);
  await expectNoA11yViolations(page);

  await page.goto("/mails");
  await page.getByRole("button", { name: "Nouveau mail", exact: true }).click();
  await composer().getByLabel("De").selectOption("e2e-07c");
  await composer().getByLabel("Objet").fill("Signatures (e2e-07c)");
  const signature = composer().locator(".composer-signature-text");
  // Bo a déjà échangé avec ce compte : la courte ; un nouveau venu en plus : la complète, à vérifier.
  await composer().getByLabel("À", { exact: true }).fill("bo@example.test");
  await expect(signature).toHaveText("-- \nAlex");
  await composer().getByLabel("À", { exact: true }).fill("bo@example.test, nouveau@example.test");
  await expect(signature).toHaveText("-- \nAlex Essai\nClub fictif");
  await expect(composer().getByRole("note").filter({ hasText: "Destinataires mêlés" })).toBeVisible();

  await composer().getByRole("button", { name: "Modifier pour ce mail" }).click();
  await composer().getByLabel("Signature de ce mail (ta signature enregistrée ne change pas)").fill("Alex, pour ce mail");
  await composer().getByRole("button", { name: "Terminer" }).click();
  await composer().getByLabel("À", { exact: true }).fill("bo@example.test");
  await expect(signature).toHaveText("-- \nAlex, pour ce mail");
  await composer().getByLabel("Signature (Gmail e2e-07c)").selectOption({ label: "Courte — compte" });
  const replace = composer().getByRole("alert").filter({ hasText: "Ta signature retouchée pour ce mail sera remplacée." });
  await replace.getByRole("button", { name: "Garder ma retouche" }).click();
  await expect(signature).toHaveText("-- \nAlex, pour ce mail");
  await composer().getByRole("textbox", { name: "Paragraphe 1", exact: true }).fill("Premier jet.");
  await expect
    .poll(
      async () =>
        (await pool.query(`SELECT signature_body FROM mail_drafts WHERE subject = 'Signatures (e2e-07c)'`)).rows[0]?.signature_body,
    )
    .toBe("Alex, pour ce mail");
});

test("versions : comparer deux états, restaurer le premier sans toucher aux destinataires", async () => {
  const id = (await pool.query<{ id: string }>(`SELECT id FROM mail_drafts WHERE subject = 'Signatures (e2e-07c)'`)).rows[0]!.id;
  // Le premier jet a plus de 5 minutes : la suite est une nouvelle version.
  await pool.query(`UPDATE mail_draft_versions SET created_at = now() - interval '10 minutes' WHERE draft_id = $1`, [id]);
  await composer().getByRole("textbox", { name: "Paragraphe 1", exact: true }).fill("Second jet.");
  await expect
    .poll(async () => (await pool.query(`SELECT count(*)::int AS n FROM mail_draft_versions WHERE draft_id = $1`, [id])).rows[0].n)
    .toBe(2);

  await composer().getByRole("button", { name: "Versions" }).click();
  const panel = page.getByRole("dialog", { name: "Versions du brouillon" });
  const list = panel.getByRole("list", { name: "Versions" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("checkbox").nth(0).check();
  await list.getByRole("checkbox").nth(1).check();
  await panel.getByRole("button", { name: "Comparer les deux" }).click();
  await expect(panel.getByRole("list", { name: /^Différences du / })).toContainText("Texte modifié : « Premier jet. » → « Second jet. »");
  await expectNoA11yViolations(page);
  await capture("versions");
  await list.getByRole("checkbox").nth(0).uncheck();
  await panel.getByRole("button", { name: "Restaurer cette version" }).click();
  await expect(composer().getByRole("textbox", { name: "Paragraphe 1", exact: true })).toHaveText("Premier jet.");
  await expect(composer().getByText("Version restaurée.")).toBeVisible();
  await expect(composer().getByLabel("À", { exact: true })).toHaveValue("bo@example.test");
  const origins = await pool.query<{ origin: string }>(
    `SELECT origin FROM mail_draft_versions WHERE draft_id = $1 ORDER BY created_at DESC`,
    [id],
  );
  expect(origins.rows[0]!.origin).toBe("restore");
  await composer().getByRole("button", { name: "Fermer en gardant le brouillon" }).click();
});

test("compte texte seul : aperçu dégradé, accord explicite, rien de perdu en silence", async () => {
  await pool.query(`UPDATE connectors SET config = config || '{"sendFormat":"text"}' WHERE id = 'e2e-07c'`);
  await page.goto("/mails");
  await page.getByRole("button", { name: "Nouveau mail", exact: true }).click();
  await composer().getByLabel("De").selectOption("e2e-07c");
  await composer().getByLabel("À", { exact: true }).fill("bo@example.test");
  await composer().getByLabel("Objet").fill("Texte seul (e2e-07c)");
  // Le choix manuel prime : sans signature, l'aperçu ne montre que le texte.
  await composer().getByLabel("Signature (Gmail e2e-07c)").selectOption("none");
  const text = composer().getByRole("textbox", { name: "Paragraphe 1", exact: true });
  await text.fill("Rendez-vous samedi.");
  await text.press("Shift+Home");
  await text.press("ControlOrMeta+b");
  const notice = composer().getByRole("note").filter({ hasText: "Ce compte n'envoie que du texte." });
  await expect(notice).toContainText("Gras, italique, souligné, barré, tailles et couleurs disparaissent.");
  await composer().getByRole("button", { name: "Envoyer", exact: true }).click();
  const problems = composer().locator(".composer-problems");
  await expect(problems).toContainText("Ce compte n'envoie que du texte");
  await problems.getByRole("button", { name: "Voir l'aperçu en texte seul" }).click();
  const preview = page.getByRole("dialog", { name: "Aperçu du mail" });
  await expect(preview.getByText("Aperçu dégradé : ce compte n'envoie que du texte.")).toBeVisible();
  await expect(preview.locator("pre")).toHaveText("Rendez-vous samedi.");
  await expect(preview.locator("iframe")).toHaveCount(0);
  await capture("texte-seul");
  await preview.getByRole("button", { name: "Fermer" }).click();
  await composer().getByRole("button", { name: "Envoyer", exact: true }).click();
  await problems.getByRole("button", { name: "Envoyer en texte seul" }).click();
  await expect(page.getByText("Mail placé dans la boîte d'envoi").first()).toBeVisible();
  const sent = await pool.query(`SELECT status FROM mail_drafts WHERE subject = 'Texte seul (e2e-07c)'`);
  expect(sent.rows[0].status).toBe("queued");
});
