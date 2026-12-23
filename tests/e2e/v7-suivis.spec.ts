import { expect, test, type Page } from "@playwright/test";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { createPerson } from "../../src/domains/crm/people";
import { receiveThreads } from "../../src/domains/messages/bridge";
import { relayBatchInput } from "../../src/domains/messages/threads";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 10A : « En attente de réponse ». Suivre un fil déjà envoyé, régler son délai, trancher une
 * réponse vue sur WhatsApp, préparer une relance, clore et rouvrir. Compte et messages fictifs ; rien ne part.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let maillots = "";
let salle = "";
let person = "";
const ACCOUNT = "e2e-10a";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-suivis-${name}.png` });
};

async function sentMail(key: string, subject: string, to: { name: string; address: string }[], days: number) {
  const item = await createItem(pool, { kind: "mail", title: subject, source: ACCOUNT, externalId: key }, `connector:${ACCOUNT}`);
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, to_addresses, subject, snippet,
                                body_text, sent_at, received_at, is_read)
     VALUES ($1, $2, $3, $3, 'sent', 'Alex', 'alex.e2e10a@example.test', $4, $5, 'Extrait fictif', 'Bonjour, peux-tu confirmer ? Alex',
             now() - make_interval(days => $6), now() - make_interval(days => $6), true)`,
    [item.id, ACCOUNT, key, JSON.stringify(to), subject, days],
  );
  await pool.query(`INSERT INTO mail_triage (item_id, status, skip_reason) VALUES ($1, 'skipped', 'mail envoyé')`, [item.id]);
  return item.id;
}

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-10a', true, '{"address":"alex.e2e10a@example.test","provider":"google"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true, config = EXCLUDED.config`,
    [ACCOUNT],
  );
  maillots = await sentMail(
    "e2e-10a-1",
    "Commande des maillots (e2e-10a)",
    [
      { name: "Noa Suivi", address: "noa.suivi@example.test" },
      { name: "Bo Essai", address: "bo.suivi@example.test" },
    ],
    6,
  );
  salle = await sentMail("e2e-10a-2", "Location de la salle (e2e-10a)", [{ name: "Centre sportif", address: "salle@example.test" }], 2);
  person = (
    await createPerson(
      pool,
      { givenName: "Noa", familyName: "Suivi", emails: [{ label: "travail", value: "noa.suivi@example.test" }], inICloud: false },
      "owner",
    )
  ).id;
  await receiveThreads(
    pool,
    parseKeyring(E2E_ENCRYPTION_KEYS),
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "e2e-10a",
      backfill: false,
      chats: [{ id: "noa-10a", type: "single", title: "Noa Suivi" }],
      items: [
        {
          chat: "noa-10a",
          id: "w-10a-1",
          outgoing: false,
          sender: "Noa Suivi",
          timestamp: new Date(Date.now() - 3_600_000).toISOString(),
          sortKey: "1",
          text: "Pour les maillots c'est bon, je te confirme les tailles ce soir",
        },
      ],
    }),
    "connector:e2e-10a",
  );
  await pool.query(
    `UPDATE message_threads SET person_id = $1 WHERE id = (SELECT id FROM message_threads ORDER BY created_at DESC LIMIT 1)`,
    [person],
  );
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM message_threads WHERE person_id = $1`, [person]).catch(() => {});
  await pool
    ?.query(`UPDATE items SET archived_at = now() WHERE id IN (SELECT task_item_id FROM mail_followups WHERE connector_id = $1)`, [ACCOUNT])
    .catch(() => {});
  await pool?.query(`DELETE FROM mail_drafts WHERE connector_id = $1`, [ACCOUNT]).catch(() => {});
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1)`, [[maillots, salle, person]]).catch(() => {});
  await pool?.query(`DELETE FROM connectors WHERE id = $1`, [ACCOUNT]).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const list = () => page.getByRole("list", { name: "Réponses attendues" });
const item = (text: string) => list().locator(":scope > li").filter({ hasText: text });

test("suivre un fil déjà envoyé : destinataires, délai, une seule tâche", async () => {
  for (const id of [salle, maillots]) {
    await page.goto(`/mails?compte=${ACCOUNT}&vue=envoyes&fil=${id}`);
    await page.getByRole("button", { name: "Suivre la réponse" }).click();
    await expect(page.getByRole("link", { name: /^Réponse attendue, relance le/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Suivre la réponse" })).toHaveCount(0);
  }
  await page.getByRole("navigation", { name: "Vues des mails" }).getByRole("link", { name: "En attente de réponse" }).click();
  await expect(page.getByRole("heading", { name: /En attente de réponse/ })).toBeVisible();
  await expect(item("maillots").getByRole("list", { name: /Destinataires/ })).toContainText("Noa Suivi");
  await expect(item("maillots")).toContainText("il y a 6 jours");
  const tasks = await pool.query(`SELECT count(*)::int AS n FROM mail_followups WHERE connector_id = $1`, [ACCOUNT]);
  expect(tasks.rows[0].n).toBe(2);

  await item("Location").getByText("Délai et reste à obtenir").click();
  await item("Location").getByLabel("Relancer après (jours)").fill("9");
  await item("Location").getByLabel("Ce qui manque encore").fill("le contrat signé");
  await item("Location").getByRole("button", { name: "Enregistrer" }).click();
  await expect(item("Location")).toContainText("Il manque encore : le contrat signé");
});

test("réponse possible sur WhatsApp : proposée avec son motif, tranchée depuis Aujourd'hui pour cette personne seulement", async () => {
  const card = item("maillots").getByRole("region", { name: /Réponse possible sur WhatsApp/ });
  await expect(card).toContainText("reprend « maillots »");
  await expect(card).toContainText("Pour les maillots c'est bon");
  await expectNoA11yViolations(page);
  await capture("jour");
  // Mouvement réduit d'abord : sans fondu, l'analyse ne lit pas une couleur en cours de changement.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expectNoA11yViolations(page);
  await capture("nuit");
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await card.scrollIntoViewIfNeeded();
  await capture("iphone");
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.goto("/");
  const today = page.getByRole("region", { name: /^À traiter/ });
  const proposal = today.getByRole("region", { name: /Réponse possible sur WhatsApp : Commande des maillots/ });
  await expect(proposal).toBeVisible();
  await proposal.scrollIntoViewIfNeeded();
  await capture("aujourdhui");
  await proposal.getByRole("button", { name: "Clôturer la relance" }).click();
  await expect(proposal).toHaveCount(0);

  await page.goto(`/mails?compte=${ACCOUNT}&vue=suivis`);
  await expect(item("maillots")).toContainText("Réponse partielle");
  await expect(item("maillots").getByRole("listitem").filter({ hasText: "Noa Suivi" })).toContainText("a répondu");
  await expect(item("maillots").getByRole("region")).toHaveCount(0);
});

test("la relance est un brouillon pour ceux qui manquent ; clore et rouvrir", async () => {
  await item("maillots")
    .getByRole("button", { name: /^Préparer la relance/ })
    .click();
  const composer = page.locator(".composer-window").filter({ visible: true });
  await expect(composer.getByLabel("À", { exact: true })).toHaveValue("Bo Essai <bo.suivi@example.test>");
  await expect(composer.getByRole("textbox", { name: "Paragraphe 2", exact: true })).toContainText("Je reviens vers vous au sujet de");
  await expect(composer.getByLabel(/^Suivre la réponse/)).toBeChecked();
  await capture("relance");
  expect((await pool.query(`SELECT count(*)::int AS n FROM mail_outbox WHERE connector_id = $1`, [ACCOUNT])).rows[0].n).toBe(0);
  await page.goto(`/mails?compte=${ACCOUNT}&vue=suivis`);
  await expect(item("maillots")).toContainText("Relance prête");

  await item("Location")
    .getByRole("button", { name: /^Clore le suivi/ })
    .click();
  await expect(item("Location")).toHaveCount(0);
  await page.getByText(/^Clos ces 30 derniers jours/).click();
  await page
    .getByRole("list", { name: "Suivis clos" })
    .getByRole("button", { name: /^Rouvrir le suivi : Location/ })
    .click();
  await expect(item("Location")).toBeVisible();
});

test("un nouveau mail qui pose une question propose le suivi, sans le cocher", async () => {
  await page.goto("/mails");
  await page.getByRole("button", { name: "Nouveau mail", exact: true }).click();
  const composer = page.locator(".composer-window").filter({ visible: true }).last();
  const text = composer.getByRole("textbox", { name: "Paragraphe 1", exact: true });
  await text.fill("Voici le document.");
  await expect(composer.getByText("Ton mail attend une réponse")).toHaveCount(0);
  await text.fill("Peux-tu me confirmer la date ?");
  await expect(composer.getByText("Ton mail attend une réponse : tu peux la suivre.")).toBeVisible();
  await expect(composer.getByLabel(/^Suivre la réponse/)).not.toBeChecked();
});
