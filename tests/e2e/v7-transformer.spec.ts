import { expect, test, type Page } from "@playwright/test";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { receiveThreads } from "../../src/domains/messages/bridge";
import { relayBatchInput } from "../../src/domains/messages/threads";
import { localDate } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 10B : « Transformer en… » depuis un mail et depuis un message (correction, confirmation
 * unique, lien retour, pas de doublon), puis « À traiter » d'Aujourd'hui. Compte et messages fictifs ; rien ne part.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let mailId = "";
const SUBJECT = "Matériel à commander (e2e-10b)";
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-transformer-${name}.png` });
};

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('e2e-10b', 'gmail', 'Gmail e2e-10b', true, '{"address":"alex.e2e10b@example.test","provider":"google"}')
     ON CONFLICT (id) DO UPDATE SET enabled = true`,
  );
  const item = await createItem(pool, { kind: "mail", title: SUBJECT, source: "e2e-10b", externalId: "e2e-10b-1" }, "connector:e2e-10b");
  mailId = item.id;
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, snippet, body_text, received_at, is_read)
     VALUES ($1, 'e2e-10b', 'e2e-10b-1', 'fil-10b', 'inbox', 'Camille Transforme', 'camille.10b@example.test', $2, 'Extrait fictif',
             'Bonjour, peux-tu commander le matériel ? Camille', now() - interval '2 hours', false)`,
    [mailId, SUBJECT],
  );
  await pool.query(
    // « Aujourd'hui » à Bruxelles, comme l'application : `current_date` de la base (UTC) donne la veille entre minuit et 1 h
    // (2 h l'été), et le test échouait à ces heures-là avec « échéance dépassée ».
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, needs_reply, due_on) VALUES ($1, 'done', 'action', 4, 'rules', true, $2)`,
    [mailId, localDate()],
  );
  await receiveThreads(
    pool,
    parseKeyring(E2E_ENCRYPTION_KEYS),
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "e2e-10b",
      backfill: false,
      chats: [{ id: "lou-10b", type: "single", title: "Lou Transforme" }],
      items: Array.from({ length: 60 }, (_, i) => ({
        chat: "lou-10b",
        id: `l-${i}`,
        outgoing: i > 0 && i < 59,
        sender: "Lou Transforme",
        timestamp: new Date(Date.now() - (60 - i) * 60_000).toISOString(),
        sortKey: String(100 + i),
        text: i === 0 ? "Pense à réserver le minibus" : i === 59 ? "Tu confirmes pour samedi ?" : `Message fictif ${i}`,
      })),
    }),
    "connector:e2e-10b",
  );
});

test.afterAll(async () => {
  await pool
    ?.query(
      `UPDATE items SET archived_at = now() WHERE id IN (SELECT target_item_id FROM transformations WHERE mail_item_id = $1 OR thread_id IN (SELECT id FROM message_threads t WHERE t.account_id IN (SELECT id FROM message_accounts ORDER BY created_at DESC LIMIT 1)))`,
      [mailId],
    )
    .catch(() => {});
  await pool
    ?.query(`DELETE FROM message_threads WHERE account_id IN (SELECT id FROM message_accounts ORDER BY created_at DESC LIMIT 1)`)
    .catch(() => {});
  await pool?.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [mailId]).catch(() => {});
  await pool?.query(`DELETE FROM connectors WHERE id = 'e2e-10b'`).catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const dialog = () => page.getByRole("dialog");

test("depuis un mail : destinations, correction, une confirmation, lien retour, puis « Déjà là »", async () => {
  await page.goto(`/mails?compte=e2e-10b&fil=${mailId}`);
  await page.getByRole("button", { name: "Transformer en…" }).click();
  const grid = dialog().getByRole("list", { name: "Destinations" });
  await expect(grid.getByRole("button", { name: "Tâche" })).toBeVisible();
  await expectNoA11yViolations(page);
  await capture("destinations");
  await dialog()
    .getByText(/^Pas possible ici/)
    .click();
  await expect(dialog().getByText("Ce mail n'a pas de PDF ni d'image à ranger.")).toBeVisible();

  await grid.getByRole("button", { name: "Candidature" }).click();
  await expect(dialog().getByLabel("Titre du dossier")).toHaveValue(`Candidature : ${SUBJECT}`);
  await dialog().getByRole("button", { name: "Autre destination" }).click();
  await grid.getByRole("button", { name: "Tâche" }).click();
  await dialog().getByLabel("Titre").fill("Commander le matériel (e2e-10b)");
  await expectNoA11yViolations(page);
  await capture("tache");
  await dialog().getByRole("button", { name: "Créer la tâche" }).click();
  await expect(dialog().getByRole("status")).toContainText("C'est fait : Commander le matériel (e2e-10b)");
  await dialog().getByRole("link", { name: "Ouvrir" }).click();
  await expect(page).toHaveURL(/\/taches\/[0-9a-f-]{36}/);
  await expect(page.getByRole("region", { name: /^Liens/ }).getByRole("link", { name: SUBJECT })).toBeVisible();

  await page.goto(`/mails/${mailId}`);
  await page.getByRole("button", { name: "Transformer en…" }).click();
  await grid.getByRole("button", { name: /^Tâche\s*Déjà là/ }).click();
  await expect(dialog().getByText("Déjà là : « Commander le matériel (e2e-10b) ».")).toBeVisible();
  await expect(dialog().getByRole("button", { name: "En créer un autre" })).toBeVisible();
  await page.keyboard.press("Escape");
  expect((await pool.query(`SELECT count(*)::int AS n FROM transformations WHERE mail_item_id = $1`, [mailId])).rows[0].n).toBe(1);
});

test("depuis un message : le lien retour remonte jusqu'au message exact ; mobile et nuit", async () => {
  const { rows } = await pool.query<{ thread_id: string; id: string }>(
    `SELECT e.thread_id, e.id FROM message_entries e WHERE e.thread_id = (SELECT id FROM message_threads ORDER BY created_at DESC LIMIT 1) ORDER BY e.sort_key`,
  );
  const { thread_id: threadId, id: first } = rows[0]!;
  await page.goto(`/messages?fil=${threadId}#bulle-${first}`);
  const bubble = page.locator(`#bulle-${first}`);
  await expect(bubble).toBeInViewport();
  await expect(bubble).toHaveAttribute("data-target", "true");
  await bubble.getByRole("button", { name: /^Actions/ }).click();
  await dialog().getByRole("button", { name: "Transformer en…" }).click();
  await dialog().getByRole("button", { name: "Note" }).click();
  await expect(dialog().getByLabel("Texte, à garder ou à couper")).toHaveValue("Pense à réserver le minibus");
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNoA11yViolations(page);
  await capture("iphone");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await dialog().getByRole("button", { name: "Créer la note" }).click();
  await dialog().getByRole("link", { name: "Ouvrir" }).click();
  await expect(page).toHaveURL(/\/notes\/[0-9a-f-]{36}/);
  await expect(page.getByRole("link", { name: "un message WhatsApp" })).toHaveAttribute("href", `/messages?fil=${threadId}#bulle-${first}`);
});

test("À traiter : un mail, une ligne et ses motifs ; filtrer ne relit rien ; « Traité » le retire ; rien n'est marqué lu", async () => {
  // Ouvert dans Mails au premier test, il est lu à raison : on repart d'un mail non lu.
  await pool.query(`UPDATE mail_messages SET is_read = false WHERE item_id = $1`, [mailId]);
  await page.goto("/");
  const card = page.getByRole("region", { name: /^À traiter/ });
  const row = card.getByRole("list", { name: "Mails" }).getByRole("listitem").filter({ hasText: SUBJECT });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Camille Transforme · attend ta réponse · échéance aujourd'hui · demande une action");
  await expect(card.getByRole("listitem").filter({ hasText: "Lou Transforme" })).toContainText("pose une question");
  await card.scrollIntoViewIfNeeded();
  await expectNoA11yViolations(page);
  await capture("a-traiter");
  await card.getByRole("button", { name: /^Messages \d+$/ }).click();
  await expect(row).toBeHidden();
  await card.getByRole("button", { name: /^Tout \d+$/ }).click();
  await expect(row).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await expectNoA11yViolations(page);
  await capture("a-traiter-nuit");
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await row.scrollIntoViewIfNeeded();
  await capture("a-traiter-iphone");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await row.getByRole("button", { name: /^Traité/ }).click();
  await expect(row).toHaveCount(0);
  const { rows } = await pool.query(`SELECT is_read FROM mail_messages WHERE item_id = $1`, [mailId]);
  expect(rows[0].is_read).toBe(false);

  // Une conversation qui se finit, sans rien à répondre : « Traité » la retire aussi, sans la marquer lue.
  const chat = card.getByRole("listitem").filter({ hasText: "Lou Transforme" });
  await chat.getByRole("button", { name: "Traité : Lou Transforme" }).click();
  await expect(chat).toHaveCount(0);
  await expect.poll(async () => (await pool.query(`SELECT 1 FROM message_threads WHERE handled_at IS NOT NULL`)).rowCount).toBe(1);
  await page.reload();
  await expect(card.getByRole("listitem").filter({ hasText: "Lou Transforme" })).toHaveCount(0);
});
