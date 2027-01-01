import { expect, test, type Page } from "@playwright/test";
import { createLocalEvent, getCalendarEvent } from "../../src/domains/calendar/events";
import { receiveThreads } from "../../src/domains/messages/bridge";
import { relayBatchInput } from "../../src/domains/messages/threads";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createPool, type Pool } from "../../src/lib/db";
import { createItem } from "../../src/lib/items/items";
import { addDays, localDate, localTime } from "../../src/lib/time";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { moreAction } from "../support/messages-actions";

/**
 * Communication V7, étape 12C : une promesse dite dans deux canaux, un changement de programme jusqu'à l'agenda, et les
 * décisions d'un groupe. Données fictives ; rien ne part chez un fournisseur.
 */
test.describe.configure({ mode: "serial" });

const keys = parseKeyring(E2E_ENCRYPTION_KEYS);
const account = "e2e-12c";
const day = addDays(localDate(), 9);
let page: Page;
let pool: Pool;
let mailId = "";
let eventId = "";
let threadId = "";
let n = 0;
const card = (text: string) => page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: text }) });
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-engagements-${name}.png` })
    : Promise.resolve();
const say = (chat: string, type: "group" | "single", lines: [from: string | null, text: string, minutesAgo: number][]) =>
  receiveThreads(
    pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account,
      backfill: false,
      chats: [{ id: chat, type, title: chat }],
      items: lines.map(([from, text, ago]) => ({
        chat,
        id: `c${++n}`,
        outgoing: from === null,
        sender: from ?? "Alex",
        timestamp: new Date(Date.now() - ago * 60_000).toISOString(),
        sortKey: String(94_000_000 + n),
        text,
        kind: "text",
        media: [],
      })),
    }),
    "owner",
  );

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
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ($1, 'gmail', 'Gmail e2e-12c', false, '{"address":"alex@example.test","provider":"google"}'),
       ('cal-12c', 'icloud', 'Agenda e2e-12c', false, '{}') ON CONFLICT (id) DO NOTHING`,
    [account],
  );
  const calendar = (
    await pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name, writable, sync_enabled)
       VALUES ('cal-12c', 'https://cal.example.test/12c/', 'Agenda fictif 12c', true, true) RETURNING id`,
    )
  ).rows[0]!.id;
  eventId = (
    await createLocalEvent(
      pool,
      {
        calendarId: calendar,
        title: "Réunion logistique douzecé",
        startDate: day,
        startTime: "10:00",
        durationMinutes: 60,
        location: "Salle Alpha",
      },
      "owner",
    )
  ).id;
  mailId = (await createItem(pool, { kind: "mail", title: "Devis (12c)", source: account, externalId: "d" }, `connector:${account}`)).id;
  await pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, to_addresses, subject, body_text, received_at, sent_at, is_read)
     VALUES ($1, $2, 'd', 'sent', 'Alex', 'alex@example.test', $3, 'Devis (12c)', 'J''enverrai le devis des maillots demain.', now() - interval '3 hours', now() - interval '3 hours', true)`,
    [mailId, account, JSON.stringify([{ name: "Sacha Douzecé", address: "sacha12c@example.test" }])],
  );
  await say("Sacha Douzecé", "single", [[null, "Je t'envoie le devis des maillots rapidement", 400]]);
  await say("Logistique douzecé", "group", [
    ["Lou", "Je propose le minibus pour la réunion logistique", 90],
    ["Noa", "C'est décidé, on prend le minibus", 80],
    ["Noa", "La réunion logistique est déplacée à 11h dans la salle Omega", 30],
  ]);
  threadId = (
    await pool.query<{ id: string }>(
      "SELECT t.id FROM message_threads t JOIN message_accounts a ON a.id = t.account_id WHERE t.kind = 'group' ORDER BY t.created_at DESC LIMIT 1",
    )
  ).rows[0]!.id;
});

test.afterAll(async () => {
  await pool.query("DELETE FROM commitments");
  const tasks = await pool.query<{ id: string }>(
    "SELECT id FROM items WHERE kind = 'task' AND title LIKE '%douzecé%' OR title LIKE '%Sacha Douzecé%'",
  );
  await pool.query("DELETE FROM message_threads WHERE id IN (SELECT thread_id FROM message_entries WHERE sort_key LIKE '%940000__')");
  await pool.query("UPDATE items SET archived_at = now() WHERE id = ANY($1)", [[mailId, eventId, ...tasks.rows.map((r) => r.id)]]);
  // Ni l'agenda ni la file d'envoi d'un autre parcours ne voient cet événement.
  await pool.query("DELETE FROM calendar_outbox WHERE event_item_id = $1", [eventId]);
  await pool.query("UPDATE calendars SET removed_at = now(), sync_enabled = false WHERE connector_id = 'cal-12c'");
  await pool.end();
  await page?.context().close();
});

test("une promesse dite sur WhatsApp et par mail : une seule carte, corrigée, puis une seule tâche", async () => {
  await page.goto("/messages");
  await page.getByRole("link", { name: "Promesses et changements" }).click();
  const mine = page.getByRole("region", { name: /^Ce que j'ai promis/ });
  const promise = mine.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 3, name: /devis des maillots/ }) });
  await expect(promise).toHaveCount(1);
  await expect(promise).toContainText("À valider");
  await expect(promise.getByRole("list", { name: "Où c'est dit" }).getByRole("listitem")).toHaveCount(2);
  await capture("promesses");
  await expectNoA11yViolations(page);

  await promise.getByRole("button", { name: /^Corriger…/ }).click();
  const box = page.getByRole("dialog", { name: "Corriger la promesse" });
  await expectNoA11yViolations(page);
  await box.getByLabel("Ce qui est promis").fill("Envoyer le devis (12c)");
  await box.getByRole("button", { name: "Enregistrer" }).click();
  await expect(box).toHaveCount(0);
  await expect(card("Envoyer le devis (12c)")).toContainText("Suivie");
  await card("Envoyer le devis (12c)")
    .getByRole("button", { name: /^En faire une tâche/ })
    .click();
  await expect(card("Envoyer le devis (12c)").getByRole("link", { name: /^Voir la tâche/ })).toBeVisible();
  const tasks = await pool.query("SELECT 1 FROM items WHERE kind = 'task' AND title = 'Envoyer le devis (12c) (Sacha Douzecé)'");
  expect(tasks.rowCount).toBe(1);
});

test("« Voilà » n'est qu'une preuve possible ; tenue, puis rouverte ; ignorée, puis reprise", async () => {
  await say("Sacha Douzecé", "single", [
    [null, "Voilà le devis", 1],
    ["Sacha Douzecé", "Je te rends les clés du local samedi", 1],
  ]);
  await page.reload();
  const devis = card("Envoyer le devis (12c)");
  await expect(devis).toContainText("Preuve possible : « Voilà le devis »");
  await devis.getByRole("button", { name: /^C'est fait/ }).click();
  await expect(page.getByRole("region", { name: /^Tenues/ })).toContainText("Envoyer le devis (12c)");
  await card("Envoyer le devis (12c)")
    .getByRole("button", { name: /^Rouvrir/ })
    .click();
  await expect(page.getByRole("region", { name: /^Ce que j'ai promis/ })).toContainText("Envoyer le devis (12c)");

  const clefs = card("Je te rends les clés du local samedi");
  await expect(clefs).toContainText("par Sacha Douzecé");
  await clefs.getByRole("button", { name: /^Ignorer/ }).click();
  await expect(clefs).toHaveCount(0);
  await page.getByRole("status").filter({ hasText: "Promesse ignorée." }).getByRole("button", { name: "Annuler" }).click();
  await expect(clefs).toHaveCount(1);
});

test("un changement d'heure et de salle : ancienne et nouvelle valeur, puis l'agenda après validation", async () => {
  const change = page
    .getByRole("region", { name: /^Changements de programme/ })
    .getByRole("listitem")
    .filter({
      has: page.getByRole("heading", { level: 3, name: "Réunion logistique douzecé" }),
    });
  await expect(change).toContainText("Rectification");
  await expect(change.getByRole("definition").first()).toContainText("10:00");
  await expect(change).toContainText("Salle Omega");
  await change.locator("summary").click();
  await expect(change.getByRole("link", { name: /^Noa,/ })).toBeVisible();
  await capture("changement");
  await change.getByRole("button", { name: /^Modifier l'agenda…/ }).click();
  const box = page.getByRole("dialog", { name: "Modifier l'agenda" });
  await expect(box.getByLabel("Début")).toHaveValue("11:00");
  await expect(box.getByLabel("Lieu")).toHaveValue("Salle Omega");
  await capture("agenda");
  await expectNoA11yViolations(page);
  const now = async () => (await getCalendarEvent(pool, eventId))!;
  expect(localTime((await now()).start)).toBe("10:00");
  await box.getByRole("button", { name: "Changer l'agenda" }).click();
  await expect(box).toHaveCount(0);
  await expect(change).toHaveCount(0);
  const event = await now();
  expect([localDate(event.start), localTime(event.start), localTime(event.end), event.location]).toEqual([
    day,
    "11:00",
    "12:00",
    "Salle Omega",
  ]);
});

test("Infos → Décisions : l'historique, une correction, et le message retrouvé", async () => {
  await page.goto(`/messages?fil=${threadId}`);
  await moreAction(page, "Infos");
  await page.getByRole("tab", { name: "Décisions" }).click();
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("listitem")).toHaveCount(2);
  const decided = panel.getByRole("listitem").filter({ hasText: "C'est décidé, on prend le minibus" });
  await expect(decided.getByRole("combobox")).toHaveValue("confirmee");
  await expect(panel.getByRole("listitem").filter({ hasText: "Je propose le minibus" }).getByRole("combobox")).toHaveValue("remplacee");
  await capture("decisions");
  await expectNoA11yViolations(page);
  await decided.getByRole("combobox").selectOption("annulee");
  await expect(decided).toContainText("corrigée par toi");
  await decided.getByRole("combobox").selectOption("relire");
  await expect(decided).not.toContainText("corrigée par toi");
  await decided.getByRole("button", { name: /^Voir le message/ }).click();
  await expect(page.locator('[id^="bulle-"][data-target="true"]')).toContainText("on prend le minibus");
});

test("sur un téléphone, en sombre : tout tient dans l'écran", async () => {
  await say("Logistique douzecé", "group", [["Lou", "La réunion logistique est annulée", 0]]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/engagements");
  await page.getByRole("button", { name: /^Retirer de l'agenda…/ }).click();
  await expect(page.getByRole("dialog", { name: "Retirer de l'agenda" })).toContainText("est supprimé de l'agenda");
  await expectNoA11yViolations(page);
  await page.getByRole("button", { name: "Fermer" }).click();
  await capture("telephone-sombre");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
