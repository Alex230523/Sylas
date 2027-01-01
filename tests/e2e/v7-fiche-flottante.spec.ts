import { expect, test, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { createItem } from "../../src/lib/items/items";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 04B : la fiche flottante (M8) ouverte depuis Mails et Messages, la bande des
 * conversations et la fenêtre « Appels avec … » de la fiche (C5). Le contrôle de passage de l'étape 04 :
 * un même identifiant ouvre la bonne personne depuis les trois modules. Données fictives (example.test).
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let personId = "";
let mailId = "";
let unknownMailId = "";
let tokenId = "";
let token = "";
const chat = "Noé Flottant-Essai (e2e)";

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
  personId = (
    (await runAction(pool, { kind: "owner" }, "crm.person.create", {
      inICloud: false,
      givenName: "Noé",
      familyName: "Flottant-Essai",
      organization: "Atelier Essai (e2e)",
      jobTitle: "Régisseur",
      emails: [{ label: "travail", value: "noe.flottant@example.test" }],
      phones: [{ label: "mobile", value: "+32 470 11 22 33" }],
    })) as { id: string }
  ).id;
  await pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-04b', 'gmail', 'Gmail e2e-04b', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
  );
  const mail = async (key: string, name: string, address: string) => {
    const item = await createItem(
      pool,
      { kind: "mail", title: `Essai fiche flottante ${key}`, source: "e2e-04b", externalId: key },
      "connector:e2e-04b",
    );
    await pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, body_text, attachments, received_at)
       VALUES ($1, 'e2e-04b', $2, $2, 'inbox', $3, $4, $5, 'Corps fictif.', '[]', now())`,
      [item.id, key, name, address, `Essai fiche flottante ${key}`],
    );
    await pool.query(
      `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply) VALUES ($1, 'done', 'info', 1, 'ai', false)`,
      [item.id],
    );
    return item.id;
  };
  mailId = await mail("e2e-04b-1", "Noé F.", "noe.flottant@example.test");
  unknownMailId = await mail("e2e-04b-2", "Personne Inconnue", "inconnue-04b@example.test");
  const created = await createCaptureToken(pool, { label: "Relève (e2e-04b)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  token = created.token;
});

test.afterAll(async () => {
  await pool
    ?.query(`DELETE FROM message_accounts WHERE id IN (SELECT account_id FROM message_threads WHERE person_id = $1)`, [personId])
    .catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1)`, [[personId, mailId, unknownMailId].filter(Boolean)]);
  await pool?.end();
  await page?.context().close();
});

const card = () => page.getByRole("dialog", { name: /Noé Flottant-Essai/ });

test("depuis un mail : la fiche s'ouvre à droite, sans quitter la lecture, et se referme par Échap", async () => {
  await page.goto(`/mails/${mailId}`);
  const opener = page.getByRole("button", { name: "Noé F. <noe.flottant@example.test> — ouvrir la fiche" });
  await opener.click();
  await expect(card()).toBeVisible();
  await expect(card()).toContainText("Régisseur · Atelier Essai (e2e)");
  await expect(card()).toContainText("noe.flottant@example.test");
  await expect(card().getByRole("link", { name: "Voir la fiche complète" })).toHaveAttribute("href", `/contacts/${personId}`);
  // L'entrée de la fiche part d'une légère réduction : on mesure une fois le mouvement fini.
  await expect
    .poll(async () => {
      const box = await card().boundingBox();
      return box ? [Math.round(box.width), Math.round(1440 - box.x - box.width)] : null;
    })
    .toEqual([336, 12]);
  await expect(page).toHaveURL(new RegExp(`/mails/${mailId}$`));
  await expectNoA11yViolations(page);
  // Capture de contrôle, seulement sur demande (même dossier que captures.spec.ts).
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-fiche-flottante-mail.png` });
  await page.keyboard.press("Escape");
  await expect(card()).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("un clic à côté ferme la fiche et ne déclenche rien d'autre", async () => {
  await page.goto(`/mails/${mailId}`);
  await page.getByRole("button", { name: "Noé F. <noe.flottant@example.test> — ouvrir la fiche" }).click();
  await expect(card()).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: "Mails", exact: true }).click();
  await expect(card()).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/mails/${mailId}$`));
});

test("un expéditeur inconnu n'est relié à personne : la fiche propose de le créer", async () => {
  await page.goto(`/mails/${unknownMailId}`);
  await page.getByRole("button", { name: /^Personne Inconnue .* — ouvrir la fiche$/ }).click();
  const unknown = page.getByRole("dialog", { name: "Personne Inconnue" });
  await expect(unknown).toContainText("Aucune fiche ne correspond");
  await expect(unknown.getByRole("link", { name: "Voir la fiche complète" })).toHaveCount(0);
});

test("depuis Messages, la même personne ; puis sa fiche montre la conversation et « Appels avec … »", async () => {
  const response = await page.request.post("/api/capture/messages", {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      version: 2,
      platform: "WhatsApp",
      account: "compte-e2e-04b",
      chats: [{ id: "e2e-04b-direct", type: "single", title: chat }],
      items: [
        {
          chat: "e2e-04b-direct",
          id: "e2e-04b-m1",
          outgoing: false,
          sender: chat,
          timestamp: new Date().toISOString(),
          sortKey: "1",
          text: "Message fictif (e2e-04b)",
        },
      ],
    },
  });
  expect(response.ok()).toBe(true);
  // La liaison d'un fil à une fiche a son propre parcours (étape 02) ; ici on la pose pour éprouver la fiche.
  await pool.query(
    // Le seul fil créé par ce lot : le plus récent (son titre et son compte sont chiffrés ou condensés en base).
    `UPDATE message_threads SET person_id = $1 WHERE id = (SELECT id FROM message_threads ORDER BY created_at DESC LIMIT 1)`,
    [personId],
  );

  await page.goto("/messages");
  // Reliée à la fiche, la conversation porte le nom de la fiche, plus celui que donne la source.
  await page
    .getByRole("button", { name: /^Noé Flottant-Essai WhatsApp/ })
    .first()
    .click();
  await page
    .getByRole("region", { name: "Détail du message" })
    .getByRole("button", { name: / — ouvrir la fiche$/ })
    .click();
  await expect(card()).toBeVisible();
  await expect(card().getByRole("link", { name: "Voir la fiche complète" })).toHaveAttribute("href", `/contacts/${personId}`);
  await page.keyboard.press("Escape");

  // Le panneau de la personne (31/12/2026) : un bandeau au-dessus de la conversation, sans rien d'inventé.
  const aside = page.getByRole("complementary", { name: "À propos de Noé Flottant-Essai" });
  await expect(aside).toContainText("Dernière rencontre");
  await expect(aside).toContainText("Aucune notée");
  await expect(aside).not.toContainText("Idée cadeau");
  await expect(aside.getByRole("link", { name: "Fiche complète" })).toHaveAttribute("href", `/contacts/${personId}`);
  const top = async (locator: typeof aside) => Math.round((await locator.boundingBox())!.y);
  expect(await top(aside)).toBeLessThan(await top(page.getByRole("heading", { level: 2, name: /Noé Flottant-Essai/ })));
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/messages-panneau-bandeau.png` });
  // Grand écran, menu replié : la colonne est assez large, le panneau se range à droite avec le nom et la fonction.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.getByRole("button", { name: "Masquer le menu" }).click();
  await expect.poll(async () => Math.round((await aside.boundingBox())!.width)).toBe(240);
  await expect(aside).toContainText("Régisseur, Atelier Essai (e2e)");
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/messages-panneau-personne.png` });
  await page.getByRole("button", { name: "Afficher le menu" }).click();
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto(`/contacts/${personId}`);
  const band = page.getByRole("list", { name: "Conversations avec Noé Flottant-Essai" });
  await expect(band.getByRole("listitem")).toHaveCount(1);
  await expect(band).toContainText("Direct");
  await expect(band).toContainText("WhatsApp");
  if (process.env.SYLAS_E2E_CAPTURES) await band.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-fiche-bande.png` });
  await page.getByRole("button", { name: "Appeler" }).click();
  const calls = page.getByRole("dialog", { name: "Appels avec Noé Flottant-Essai" });
  await expect(calls).toContainText("n'est pas relevé");
  await expect(calls.getByRole("link", { name: "Appeler le +32 470 11 22 33" })).toHaveAttribute("href", "tel:+32470112233");
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-fiche-appels.png` });
  await expectNoA11yViolations(page);
});
