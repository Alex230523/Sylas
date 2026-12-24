import { expect, test, type Page } from "@playwright/test";
import { runAction } from "../../src/actions/run";
import { storeInVault } from "../../src/domains/documents/documents";
import { receiveThreads } from "../../src/domains/messages/bridge";
import { relayBatchInput } from "../../src/domains/messages/threads";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 12B : chercher un fichier dans les mails, les messages et les documents ; ranger une pièce d'une
 * conversation, avec son double signalé. Données fictives, aucun appel extérieur.
 */
test.describe.configure({ mode: "serial" });

const keys = parseKeyring(E2E_ENCRYPTION_KEYS);
const account = "e2e-12b";
const pdf = Buffer.from("%PDF-1.7 convention fictive 12b");
let page: Page;
let pool: Pool;
let mailId = "";
const documents: string[] = [];
const files = () => page.getByRole("region", { name: /^Fichiers (trouvés|récents)/ });
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-fichiers-${name}.png` })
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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-12b', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
    [account],
  );
  mailId = (
    await createItem(pool, { kind: "mail", title: "Convention signée (12b)", source: account, externalId: "c" }, `connector:${account}`)
  ).id;
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, snippet, body_text, attachments, received_at, is_read)
     VALUES ($1, $2, 'c', 'inbox', 'Noa Essai', 'noa@example.test', 'Convention signée (12b)', '', 'Texte fictif.', $3, now(), true)`,
    [
      mailId,
      account,
      JSON.stringify([{ id: "a", filename: "convention-12b.pdf", mimeType: "application/pdf", size: pdf.length, inline: false }]),
    ],
  );
  documents.push(
    await storeInVault(
      pool,
      keys,
      { title: "Convention du club (12b)", category: "contrat" },
      { name: "convention 12b.pdf", bytes: pdf },
      "owner",
    ),
  );
  await receiveThreads(
    pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account,
      backfill: false,
      chats: [{ id: "!12b", type: "single", title: "Lou Fictive (12b)" }],
      items: [
        {
          chat: "!12b",
          id: "p",
          outgoing: false,
          sender: "Lou Fictive (12b)",
          timestamp: new Date().toISOString(),
          sortKey: "93000001",
          text: "Voilà la convention",
          kind: "media",
          media: [{ type: "file", name: "convention-12b.pdf", size: pdf.length, mime: "application/pdf" }],
        },
      ],
    }),
    "owner",
  );
  // Comme si le Mac l'avait déjà apportée.
  const entry = (await pool.query<{ id: string }>("SELECT id FROM message_entries WHERE sort_key = $1", ["93000001".padStart(40, "0")]))
    .rows[0]!;
  const options = { keyring: () => keys };
  const { file } = await runAction(pool, { kind: "owner" }, "messages.media.request", { entryId: entry.id, index: 0 }, {}, options);
  await runAction(
    pool,
    { kind: "token", scope: "messages", tokenId: "00000000-0000-4000-8000-000000000012" },
    "messages.media.store",
    { id: file.id, bytes: pdf },
    {},
    options,
  );
});

test.afterAll(async () => {
  const made = await pool.query<{ id: string }>(`SELECT id FROM items WHERE kind = 'document' AND title LIKE '%(12b)%'`);
  await pool.query(`UPDATE items SET archived_at = now() WHERE id = ANY($1)`, [[mailId, ...documents, ...made.rows.map((r) => r.id)]]);
  await pool.query(
    `DELETE FROM message_accounts WHERE id IN (SELECT t.account_id FROM message_threads t JOIN message_entries e ON e.thread_id = t.id WHERE e.sort_key = $1)`,
    ["93000001".padStart(40, "0")],
  );
  await pool.end();
  await page?.context().close();
});

test("un fichier présent à trois endroits n'apparaît qu'une fois, avec ses trois sources", async () => {
  await page.goto("/recherche");
  await page.getByRole("link", { name: /^Chercher un fichier/ }).click();
  await page.getByLabel("Nom ou texte").fill("convention 12b");
  await page.getByRole("button", { name: "Chercher", exact: true }).click();
  await expect(page).toHaveURL(/q=convention\+12b/);
  await expect(files().getByRole("heading", { level: 3 })).toHaveCount(1);
  await expect(files()).toContainText("à 3 endroits (même nom, même taille)");
  await expect(files()).toContainText("déjà dans Documents");
  for (const name of ["Convention signée (12b)", "Lou Fictive (12b)", "Convention du club (12b)"])
    await expect(files().getByRole("link", { name, exact: true })).toBeVisible();
  await capture("trouves");
  await expectNoA11yViolations(page);
});

test("les filtres s'ajoutent, restent dans l'adresse et s'effacent", async () => {
  await page.getByLabel("Où").selectOption("WhatsApp");
  await page.getByLabel("Type").selectOption("pdf");
  await page.getByRole("button", { name: "Chercher", exact: true }).click();
  await expect(page).toHaveURL(/ou=WhatsApp/);
  await expect(files().getByRole("link", { name: "Lou Fictive (12b)", exact: true })).toBeVisible();
  await expect(files().getByRole("link", { name: "Convention signée (12b)" })).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Où")).toHaveValue("WhatsApp");
});

test("ranger une pièce d'un message : le double se voit, rien ne s'enregistre sans accord", async () => {
  await files()
    .getByRole("button", { name: /^Ranger… dans Documents/ })
    .click();
  const box = page.getByRole("dialog", { name: "Ranger dans Documents" });
  await expect(box.getByRole("note")).toContainText("déjà dans Documents, à l'identique : Convention du club (12b)");
  await expect(box.getByLabel("Titre")).toHaveValue("convention-12b");
  await capture("ranger");
  await expectNoA11yViolations(page);
  const count = async () =>
    (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM documents WHERE size_bytes = $1`, [pdf.length])).rows[0]!.n;
  const before = await count();
  await box.getByLabel("Titre").fill("Copie de la convention (12b)");
  await box.getByRole("button", { name: "Ranger au coffre" }).click();
  expect(await count()).toBe(before);
  await box.getByRole("checkbox", { name: "En ranger quand même un second" }).check();
  await box.getByLabel("Projet").selectOption("tigerstorm");
  await box.getByRole("button", { name: "Ranger au coffre" }).click();
  await expect(box).toHaveCount(0);
  await files().getByRole("link", { name: "Rangé dans Documents" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Copie de la convention (12b)");
  expect(await count()).toBe(before + 1);
});

test("sur un téléphone, en sombre, avec une adresse abîmée : la page tient et répond", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/recherche/fichiers?q=convention+12b&depuis=2026-99-99&type=rien&projet=inconnu");
  await expect(files().getByRole("heading", { level: 3 }).first()).toBeVisible();
  await capture("telephone-sombre");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
