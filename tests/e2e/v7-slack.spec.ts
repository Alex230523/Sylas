import { expect, test, type Page } from "@playwright/test";
import { runConnectorSync } from "../../src/connectors/runner";
import { slackConnector } from "../../src/connectors/slack";
import { getConnector, saveConnector, setConnectorEnabled } from "../../src/connectors/store";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createPool, withTransaction, type Pool } from "../../src/lib/db";
import { createLogger } from "../../src/lib/logger";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { FAKE_SLACK_ME, FAKE_SLACK_TOKEN, FakeSlack } from "../support/fake-slack";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 16A : une conversation privée de Slack s'ouvre dans Messages, avec ses fils de réponses. Son
 * propre espace fictif et son propre connecteur : ceux du lot 2 ne bougent pas. Rien n'est écrit dans Slack.
 */
test.describe.configure({ mode: "serial" });

const ID = "slack-e2e-16a";
const ZOE = "Zoé Fil (e2e-16a)";
const keyring = parseKeyring(E2E_ENCRYPTION_KEYS);
let page: Page;
let pool: Pool;
let slack: FakeSlack;
let slackEnabled = true;
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-slack-${name}.png` });
};
const sync = async () =>
  expect(
    await runConnectorSync(
      pool,
      keyring,
      (await getConnector(pool, ID))!,
      slackConnector(),
      createLogger("error", {}, () => {}),
      "manual",
    ),
  ).toMatchObject({ status: "ok" });
const row = () => page.getByRole("region", { name: "Conversations" }).getByRole("button", { name: /Zoé Fil/ });
const log = () => page.getByRole("log", { name: `Messages de ${ZOE}` });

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
  slack = new FakeSlack();
  slack.conversations.splice(0, slack.conversations.length, { id: "D0ZOE", user: "U0ZOE", priority: 1 });
  slack.mentions.splice(0);
  slack.users.U0ZOE = ZOE;
  const ago = (s: number) => (Math.floor(Date.now() / 1000) - s).toFixed(6);
  const root = ago(7200);
  slack.history.D0ZOE = [
    { ts: ago(1200), user: "U0ZOE", text: "Tu as vu la salle ?" },
    { ts: root, user: FAKE_SLACK_ME, text: "Je réserve la salle fictive" },
    { ts: ago(9000), user: "U0ZOE", text: "Bonjour", files: [{ name: "plan-salle.pdf", mimetype: "application/pdf", size: 900 }] },
  ];
  // 18A : un canal animé et une mention à l'intérieur.
  slack.users.U0NOE = "Noé Canal (e2e-18a)";
  slack.scopes.add("channels:read").add("groups:read");
  slack.channels.push({ id: "C0EQU", name: "equipe-e2e-18a" });
  const asked = { ts: ago(3000), user: "U0NOE", text: `<@${FAKE_SLACK_ME}> tu confirmes le terrain ?` };
  slack.history.C0EQU = [
    { ts: ago(2000), user: "U0NOE", text: "À samedi" },
    asked,
    { ts: ago(3500), user: "U0NOE", text: "Je préviens <@U0ZOE>" },
    { ts: ago(4000), user: "U0NOE", text: "Bonjour l'équipe" },
  ];
  slack.mentions.push({ ...asked, channel: { id: "C0EQU", name: "equipe-e2e-18a" } });
  slack.replyInThread("D0ZOE", root, "U0ZOE", "Super, pour 10 h ?", 5000);
  slack.replyInThread("D0ZOE", root, "U0ALEX", "Oui, 10 h", 4000);
  await slack.start();
  // La page ne lit ce qui attend que si Slack est branché : le lot 2 l'a fait.
  slackEnabled = (await getConnector(pool, "slack"))?.enabled ?? false;
  await withTransaction(pool, async (client) => {
    await saveConnector(client, keyring, {
      id: ID,
      kind: "slack",
      label: "Slack fictif (e2e-16a)",
      config: { apiUrl: slack.url, teamUrl: "https://seize-a.slack.example.test/", team: "Seize A", userId: FAKE_SLACK_ME },
      secrets: { token: FAKE_SLACK_TOKEN },
      syncIntervalMinutes: 1440,
    });
    await setConnectorEnabled(client, ID, true, "owner");
  });
  await sync();
});

test.afterAll(async () => {
  await pool
    ?.query(
      "DELETE FROM message_accounts WHERE id IN (SELECT t.account_id FROM message_threads t JOIN slack_waiting w ON w.thread_id = t.id WHERE w.connector_id = $1)",
      [ID],
    )
    .catch(() => {});
  await pool?.query("DELETE FROM connectors WHERE id = $1", [ID]).catch(() => {});
  await slack?.stop();
  await pool?.end();
  await page?.context().close();
});

test("une seule ligne par conversation, ouverte avec tout l'échange et ses fichiers décrits", async () => {
  expect(slackEnabled).toBe(true);
  await page.goto("/messages");
  await expect(row()).toHaveCount(1);
  await row().click();
  await expect(log()).toContainText("Bonjour");
  await expect(log()).toContainText("plan-salle.pdf");
  await expect(log()).toContainText("Tu as vu la salle ?");
  await expect(page.getByRole("link", { name: `Ouvrir dans Slack : ${ZOE}` })).toHaveAttribute(
    "href",
    /^https:\/\/seize-a\.slack\.example\.test\/archives\/D0ZOE\/p\d+$/,
  );
  await expect(page.getByRole("button", { name: `En faire une tâche : ${ZOE}` })).toBeVisible();
  await expect(page.getByText(/Slack est relié en lecture seulement/)).toBeVisible();
  await log()
    .getByRole("button", { name: /^2 réponses/ })
    .scrollIntoViewIfNeeded();
  await capture("conversation");
  await expectNoA11yViolations(page);
});

test("le fil de réponses : l'origine, les réponses, et le retour à la conversation", async () => {
  await log()
    .getByRole("button", { name: /^2 réponses/ })
    .click();
  const dialog = page.getByRole("dialog", { name: "Fil de réponses" });
  await expect(dialog).toContainText("Je réserve la salle fictive");
  await expect(dialog.getByRole("list", { name: "Réponses" }).getByRole("listitem")).toHaveCount(2);
  await expect(dialog.getByRole("listitem").first()).toContainText("Super, pour 10 h ?");
  await capture("fil");
  await expectNoA11yViolations(page);
  await dialog
    .getByRole("listitem")
    .first()
    .getByRole("button", { name: /^Voir dans la conversation/ })
    .click();
  await expect(dialog).toHaveCount(0);
  const target = log().locator('.msg-row[data-target="true"]');
  await expect(target).toContainText("Super, pour 10 h ?");
  await target.getByRole("button", { name: /^Voir le message cité/ }).click();
  await expect(log().locator('.msg-row[data-target="true"]')).toContainText("Je réserve la salle fictive");
});

test("un canal s'ouvre comme une conversation ; sa mention y mène, au bon message", async () => {
  await page.goto("/messages");
  const list = page.getByRole("region", { name: "Conversations" });
  await expect(list.getByRole("button", { name: /#equipe-e2e-18a.*Canal/ })).toHaveCount(1);
  await list
    .getByRole("button", { name: /Noé Canal/ })
    .filter({ hasText: "tu confirmes" })
    .click();
  await page.getByRole("link", { name: "Voir dans #equipe-e2e-18a" }).click();
  const channel = page.getByRole("log", { name: "Messages de #equipe-e2e-18a" });
  await expect(channel.locator('.msg-row[data-target="true"]')).toContainText("tu confirmes le terrain ?");
  await expect(channel).toContainText(`Je préviens @${ZOE}`);
  await capture("canal");
  await expectNoA11yViolations(page);
});

test("Réglages dit quels canaux manquent, et comment les ajouter", async () => {
  const set = (channels: string) =>
    pool.query("UPDATE connectors SET config = config || jsonb_build_object('channels', $1::jsonb) WHERE id = 'slack'", [channels]);
  const panel = page.locator("#slack");
  await set('{"count":0,"missing":["public_channel","private_channel"]}');
  await page.goto("/reglages/messages");
  await expect(panel).toContainText("Canaux publics et privés non relevés : ajoute channels:read et groups:read à l'application Slack");
  await capture("reglages");
  await set('{"count":3,"missing":[]}');
  await page.reload();
  await expect(panel).toContainText("3 canaux dont tu es membre");
  await expect(panel).not.toContainText("non relevés");
  await expectNoA11yViolations(page);
  await pool.query("UPDATE connectors SET config = config - 'channels' WHERE id = 'slack'");
});

test("répondue dans Slack, elle reste dans Messages sans plus rien attendre ; téléphone en sombre", async () => {
  slack.replyFromSlack("D0ZOE", "Oui, elle est belle");
  await sync();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/messages");
  await page.getByRole("button", { name: "Conversations", exact: true }).click();
  await row().click();
  await expect(log()).toContainText("Oui, elle est belle");
  await expect(page.getByRole("button", { name: `En faire une tâche : ${ZOE}` })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ouvrir Slack", exact: true })).toHaveAttribute("href", /\/archives\/D0ZOE$/);
  await log().scrollIntoViewIfNeeded();
  await capture("telephone");
  // Mesuré depuis le haut : arrêté au hasard du défilement, un bouton à moitié passé sous la barre compte pour trop petit.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await page.goto("/messages?vue=a-repondre");
  await expect(row()).toHaveCount(0);
});
