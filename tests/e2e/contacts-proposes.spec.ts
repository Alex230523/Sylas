import { expect, test, type Page } from "@playwright/test";
import { createPerson } from "../../src/domains/crm/people";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createItem } from "../../src/lib/items/items";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Fiches proposées (demande d'Alex du 29/12/2026) : les personnes avec qui il échange et qui n'ont pas de
 * fiche. Cocher et créer, relier à une fiche qui existe, écarter. Personnes, adresses et messages fictifs.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let accountId = "";
let louId = "";
const mailIds: string[] = [];
const account = "e2e-proposes";
const CAMILLE = "camille.proposee@example.test";
const LOU = "lou.proposee@example.test";
const NINA = "nina.groupee@example.test";
const NINA_BIS = "n.groupee@example.test";
const SOCIETE = "compta@societe-e2e.example.test";
const ALL = [CAMILLE, LOU, NINA, NINA_BIS, SOCIETE];
const row = (text: string | RegExp) => page.locator(".proposal-item").filter({ hasText: text });
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/contacts-proposes-${name}.png`, fullPage: true });
};

async function mail(key: string, folder: "inbox" | "sent", from: string, name: string | null, to: string | null) {
  const item = await createItem(
    pool,
    { kind: "mail", title: `Échange fictif ${key}`, source: account, externalId: key },
    `connector:${account}`,
  );
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, to_addresses, subject, snippet, body_text, attachments, received_at, is_read, handled_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'Échange fictif', 'Extrait fictif', 'Texte fictif.', '[]', now() - interval '2 days', true, now())`,
    [item.id, account, key, folder, name, from, JSON.stringify(to ? [{ address: to, name: null }] : [])],
  );
  mailIds.push(item.id);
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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-proposes', false, '{"address":"alex@example.test","provider":"google"}')
     ON CONFLICT (id) DO NOTHING`,
    [account],
  );
  // Camille : deux mails reçus, un envoyé. Lou : un de chaque, depuis une adresse que sa fiche n'a pas.
  await mail("c1", "inbox", CAMILLE, "Camille Proposée", null);
  await mail("c2", "inbox", CAMILLE, "Camille Proposée", null);
  await mail("c3", "sent", "alex@example.test", null, CAMILLE);
  await mail("l1", "inbox", LOU, "Lou Déjà-Fichée", null);
  await mail("l2", "sent", "alex@example.test", null, LOU);
  // Nina : deux adresses, le même nom écrit de deux façons. Une société, qui n'est pas une personne.
  await mail("n1", "inbox", NINA, "GROUPÉE Nina", null);
  await mail("n2", "sent", "alex@example.test", null, NINA);
  await mail("n3", "inbox", NINA_BIS, "Nina Groupée", null);
  await mail("n4", "sent", "alex@example.test", null, NINA_BIS);
  await mail("s1", "inbox", SOCIETE, "Facturation SOCIÉTÉ E2E", null);
  await mail("s2", "sent", "alex@example.test", null, SOCIETE);
  louId = (await createPerson(pool, { givenName: "Lou", familyName: "Déjà-Fichée", inICloud: false }, "owner")).id;
  // Une conversation directe sans fiche, où chacun a écrit.
  const created = await createCaptureToken(pool, { label: "Relève (e2e-proposes)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const response = await page.request.post("/api/capture/messages", {
    headers: { Authorization: `Bearer ${created.token}` },
    data: {
      version: 2,
      platform: "WhatsApp",
      account: "compte-e2e-proposes",
      chats: [{ id: "e2e-proposes", type: "single", title: "Sam Proposé" }],
      items: [
        {
          chat: "e2e-proposes",
          id: "m1",
          outgoing: false,
          sender: "Sam Proposé",
          timestamp: at(30),
          sortKey: "1",
          text: "Bonjour (fictif).",
        },
        { chat: "e2e-proposes", id: "m2", outgoing: true, sender: "Alex", timestamp: at(20), sortKey: "2", text: "Réponse (fictive)." },
      ],
    },
  });
  expect(response.ok()).toBe(true);
  accountId = (await pool.query<{ id: string }>("SELECT id FROM message_accounts ORDER BY created_at DESC LIMIT 1")).rows[0]!.id;
});

test.afterAll(async () => {
  // Les autres parcours comptent les contacts et les mails : on ne leur laisse rien.
  const made = await pool?.query<{ id: string }>("SELECT person_item_id AS id FROM crm_emails WHERE email = ANY($1)", [ALL]);
  await pool?.query("UPDATE items SET archived_at = now() WHERE id = ANY($1)", [
    [...mailIds, louId, ...(made?.rows.map((r) => r.id) ?? [])],
  ]);
  await pool?.query("DELETE FROM crm_emails WHERE email = ANY($1)", [ALL]);
  await pool?.query("DELETE FROM crm_proposal_dismissals");
  if (accountId) await pool?.query("DELETE FROM message_accounts WHERE id = $1", [accountId]).catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("Contacts mène aux fiches proposées ; rien n'est coché d'office", async () => {
  await page.goto("/contacts");
  await page.getByRole("link", { name: /^Fiches proposées\s*\d+ à traiter$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fiches proposées" })).toBeVisible();
  await expect(row(CAMILLE)).toContainText("2 mails reçus, 1 mail envoyé");
  await expect(row(CAMILLE).getByLabel(/^Prénom/)).toHaveValue("Camille");
  await expect(
    row("Conversation directe")
      .filter({ hasText: "WhatsApp" })
      .getByLabel(/^Prénom/)
      .first(),
  ).toBeVisible();
  await expect(page.locator(".proposal-item input[type=checkbox]:checked")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Coche une fiche à créer" })).toBeDisabled();
  await capture("liste");
  await expectNoA11yViolations(page);
});

test("cocher, corriger le nom, créer : la fiche existe avec son adresse", async () => {
  await row(CAMILLE).getByLabel(/^Nom/).fill("Proposée-Corrigée");
  await row(CAMILLE).getByRole("checkbox").check();
  const icloud = page.getByLabel(/Créer aussi dans mes contacts iCloud/);
  if (await icloud.count()) await icloud.uncheck();
  await page.getByRole("button", { name: "Créer la fiche cochée" }).click();
  await expect(page.getByText("Fiche créée.")).toBeVisible();
  await expect(row(CAMILLE)).toHaveCount(0);
  const person = (
    await pool.query<{ title: string }>(
      "SELECT i.title FROM crm_emails e JOIN items i ON i.id = e.person_item_id WHERE e.email = $1 AND i.archived_at IS NULL",
      [CAMILLE],
    )
  ).rows;
  expect(person.map((p) => p.title)).toEqual(["Camille Proposée-Corrigée"]);
});

test("une fiche porte déjà ce nom : on la relie, sans créer de doublon", async () => {
  await expect(row(LOU)).toContainText("Une fiche porte déjà ce nom");
  await row(LOU)
    .getByRole("button", { name: /^Relier à cette fiche/ })
    .click();
  await expect(page.getByText("Relié à la fiche de Lou Déjà-Fichée.")).toBeVisible();
  await expect(row(LOU)).toHaveCount(0);
  const emails = (await pool.query<{ email: string }>("SELECT email FROM crm_emails WHERE person_item_id = $1", [louId])).rows;
  expect(emails.map((e) => e.email)).toEqual([LOU]);
});

test("écarter une conversation : elle n'est plus proposée", async () => {
  const sam = page
    .locator(".proposal-item")
    .filter({ has: page.locator('input[value="Sam"]') })
    .filter({ has: page.locator('input[value="Proposé"]') });
  await expect(sam).toHaveCount(1);
  await sam.getByRole("button", { name: /^Écarter/ }).click();
  await expect(page.getByText("Écartée : elle ne sera plus proposée.")).toBeVisible();
  await expect(sam).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.proposal-item input[value="Proposé"]')).toHaveCount(0);
});

test("une seule ligne par personne, une entreprise reconnue, le tri, puis une seule fiche avec son projet", async () => {
  await page.goto("/contacts/proposes");
  // Deux adresses, un seul nom : une ligne. « GROUPÉE Nina » est relu « Nina Groupée ».
  const nina = row(NINA);
  await expect(nina).toHaveCount(1);
  await expect(nina).toContainText("2 sources réunies en une seule fiche");
  await expect(nina).toContainText(NINA_BIS);
  await expect(nina.getByLabel(/^Prénom/)).toHaveValue("Nina");
  await expect(nina.getByLabel(/^Nom/)).toHaveValue("Groupée");
  // Une société n'a pas de prénom inventé ; « c'est une personne » rend la main.
  const societe = row(SOCIETE);
  await expect(societe).toContainText("Entreprise ?");
  await expect(societe.getByLabel(/^Prénom/)).toHaveValue("");
  await expect(societe.getByLabel(/^Organisation/)).toHaveValue("Facturation Société E2E");
  await capture("groupes");
  await expectNoA11yViolations(page);
  await societe.getByRole("button", { name: /^C'est une personne/ }).click();
  await expect(societe.getByLabel(/^Prénom/)).toHaveValue("Facturation");
  await expect(societe).not.toContainText("Entreprise ?");

  // Le tri par nom change l'ordre, pas le contenu.
  const count = await page.locator(".proposal-item").count();
  await page.getByLabel("Trier").selectOption({ label: "Par nom" });
  await expect(page.locator(".proposal-item")).toHaveCount(count);
  await page.getByLabel("Trier").selectOption({ label: "Plus d'échanges" });

  // Séparer : chaque adresse redevient une ligne. Un rechargement les réunit de nouveau.
  await nina.getByRole("button", { name: /^Séparer/ }).click();
  await expect(row(NINA_BIS)).toHaveCount(1);
  await expect(row(NINA_BIS)).not.toContainText(NINA);
  await page.reload();
  await expect(row(NINA)).toContainText(NINA_BIS);

  // Créer la ligne réunie : une fiche, deux adresses, la fonction saisie, et son rôle dans un projet.
  await row(NINA)
    .getByLabel(/^Fonction/)
    .fill("Trésorière (e2e)");
  const project = row(NINA).getByRole("combobox", { name: /^Projet/ });
  await project.selectOption({ index: 1 });
  // Le projet suffit : la précision est facultative, et reste sur « Sans précision ».
  await expect(row(NINA).getByRole("combobox", { name: /^Précision, facultative/ })).toHaveValue("contact");
  await row(NINA).getByRole("checkbox").check();
  const icloud = page.getByLabel(/Créer aussi dans mes contacts iCloud/);
  if (await icloud.count()) await icloud.uncheck();
  await page.getByRole("button", { name: "Créer la fiche cochée" }).click();
  await expect(page.getByText("Fiche créée.")).toBeVisible();
  const people = (
    await pool.query<{ id: string; title: string; job_title: string; n: number }>(
      `SELECT p.item_id AS id, i.title, p.job_title, (SELECT count(*)::int FROM crm_emails e WHERE e.person_item_id = p.item_id) AS n
         FROM crm_people p JOIN items i ON i.id = p.item_id
        WHERE p.item_id IN (SELECT person_item_id FROM crm_emails WHERE email = ANY($1))`,
      [[NINA, NINA_BIS]],
    )
  ).rows;
  expect(people.map((x) => [x.title, x.job_title, x.n])).toEqual([["Nina Groupée", "Trésorière (e2e)", 2]]);
  expect(
    (await pool.query("SELECT 1 FROM crm_person_roles WHERE person_item_id = $1 AND context_id IS NOT NULL", [people[0]!.id])).rowCount,
  ).toBe(1);
});

test("sur téléphone, la liste tient dans l'écran", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/contacts/proposes");
  await expect(page.getByRole("heading", { level: 1, name: "Fiches proposées" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  await capture("telephone");
  await page.setViewportSize({ width: 1440, height: 1000 });
});
