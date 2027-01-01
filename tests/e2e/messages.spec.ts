import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { setModuleEnabled } from "../../src/lib/modules/settings";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Module Messages (intégration du 19/12/2026) : la relève du Mac dépose un message et son bilan avec
 * un jeton « Messages », la page et les réglages montrent l'état de la relève sans contenu, deux
 * jetons actifs sont signalés, et le module coupé refuse la relève. Données fictives seulement.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
const tokens: string[] = [];
let token = "";
const text = "Rendez-vous fictif demain (e2e-messages)";

async function post(body: unknown) {
  return page.request.post("/api/capture/messages", { headers: { Authorization: `Bearer ${token}` }, data: body });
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
  const created = await createCaptureToken(pool, { label: "Relève du Mac (e2e)", scope: "messages" }, "owner");
  tokens.push(created.record.id);
  token = created.token;
});

test.afterAll(async () => {
  await setModuleEnabled(pool, "messages", true, "owner").catch(() => {});
  for (const id of tokens) await revokeCaptureToken(pool, id, "owner").catch(() => {});
  await pool?.query(`DELETE FROM message_relay_reports WHERE token_id = ANY($1::uuid[])`, [tokens]);
  await pool?.query(`DELETE FROM shared_messages WHERE from_bridge AND received_at > now() - interval '1 hour'`);
  await pool?.query(`DELETE FROM message_accounts WHERE source = 'beeper' AND created_at > now() - interval '1 hour'`);
  await pool?.end();
  await page?.context().close();
});

test("la relève du Mac dépose un message et son bilan, sans rien d'autre", async () => {
  expect((await post({ check: true })).ok()).toBe(true);
  const items = [
    {
      platform: "Messenger",
      sender: "Personne fictive",
      text,
      received: new Date().toISOString(),
      digest: randomBytes(32).toString("hex"),
    },
  ];
  const sent = await post({ items });
  expect(await sent.json()).toEqual({ ok: true, added: 1 });
  // Le même message, renvoyé après une reprise, n'entre pas une seconde fois.
  expect(await (await post({ items })).json()).toEqual({ ok: true, added: 0 });
  const report = { version: "2.0", accounts: [{ platform: "Messenger", state: "ok", checked: new Date().toISOString(), added: 1 }] };
  expect((await post({ status: report })).ok()).toBe(true);
  // Un texte libre dans le bilan est refusé : rien de ce qui vient du Mac ne s'affiche tel quel.
  expect((await post({ status: { ...report, accounts: [{ ...report.accounts[0], state: "Compte de Jean" }] } })).status()).toBe(400);
});

test("Messages et Réglages › Messages montrent l'état de la relève", async () => {
  await page.goto("/messages");
  await expect(page.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
  await expect(page.getByText("Relève du Mac à jour")).toBeVisible();
  await expect(page.getByText("1/1 comptes à jour")).toBeVisible();
  await expect(page.getByText(text).first()).toBeVisible();
  await expectNoA11yViolations(page);

  await page.goto("/reglages/messages");
  const relay = page.getByRole("region", { name: "Relève automatique (Beeper sur le Mac)" });
  await expect(relay.getByText("Relève du Mac à jour")).toBeVisible();
  await expect(relay.getByRole("list", { name: "Comptes relevés" }).getByText("Messenger · à jour")).toBeVisible();
  await expect(relay.getByRole("alert")).toHaveCount(0);
  await expectNoA11yViolations(page);

  // Rattrapage (31/12/2026) : la relève 2.0 est trop ancienne, l'écran le dit ; en 2.4, la demande se dépose,
  // et la relève la reçoit une seule fois, à sa vérification suivante.
  await expect(relay.getByText(/il faut la relève 2\.4/)).toBeVisible();
  await expect(relay.getByRole("button", { name: /^Demander un rattrapage/ })).toHaveCount(0);
  const recent = { version: "2.4", accounts: [{ platform: "Messenger", state: "ok", checked: new Date().toISOString(), added: 0 }] };
  expect((await post({ status: recent })).ok()).toBe(true);
  await page.reload();
  await relay.getByRole("button", { name: "Demander un rattrapage : les dernières 24 heures" }).click();
  await expect(relay.getByText(/Demande déposée/)).toBeVisible();
  await expect(relay.getByText(/en attente du prochain passage de la relève/)).toBeVisible();
  await expectNoA11yViolations(page);
  expect(await (await post({ check: true })).json()).toEqual({ ok: true, rewindHours: 24 });
  expect(await (await post({ check: true })).json()).toEqual({ ok: true });
  await page.reload();
  await expect(relay.getByText(/reçue par la relève/)).toBeVisible();
  await pool.query(`DELETE FROM message_relay_catchup`);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(relay.getByText("Relève du Mac à jour")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
});

test("contrat 2 : une conversation de groupe dans les deux sens, une ligne ; exclue et privée depuis les réglages", async () => {
  const group = `Groupe fictif e2e ${randomBytes(3).toString("hex")}`;
  const now = Date.now();
  const items = [
    {
      chat: "e2e-groupe",
      id: "e2e-1",
      outgoing: false,
      sender: "Lou Fictif",
      timestamp: new Date(now - 120_000).toISOString(),
      text: "On propose 10 h.",
    },
    {
      chat: "e2e-groupe",
      id: "e2e-2",
      outgoing: false,
      sender: "Sam Fictif",
      timestamp: new Date(now - 60_000).toISOString(),
      text: "Plutôt 11 h.",
    },
    {
      chat: "e2e-groupe",
      id: "e2e-3",
      outgoing: true,
      sender: "Alex",
      timestamp: new Date(now - 30_000).toISOString(),
      text: "11 h me va (e2e).",
    },
  ];
  const response = await post({
    version: 2,
    platform: "WhatsApp",
    account: "compte-e2e-fictif",
    chats: [{ id: "e2e-groupe", type: "group", title: group }],
    items,
  });
  expect(response.ok()).toBe(true);
  expect((await response.json()).added).toBe(3);
  // Une seconde relève du même lot n'ajoute rien.
  expect((await (await post({ version: 2, platform: "WhatsApp", account: "compte-e2e-fictif", chats: [], items })).json()).added).toBe(0);

  await page.goto("/messages");
  // Dans la liste des conversations : le résumé a aussi « Répondre : <groupe> » (MSG9).
  const rows = page.getByRole("region", { name: "Conversations" }).getByRole("button", { name: new RegExp(group) });
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Vous : 11 h me va (e2e).");

  await page.goto("/reglages/messages");
  // 01/01/2027 : la page suit les quatre étages ; l'inventaire vit dans « Avancé », replié, à un appui.
  for (const stage of ["1 · État", "2 · Branchements", "3 · Comportement"])
    await expect(page.getByRole("group", { name: new RegExp(`^${stage}`) })).toBeVisible();
  await expect(page.getByRole("region", { name: "Conversations relevées" })).toBeHidden();
  await expectNoA11yViolations(page);
  if (process.env.SYLAS_E2E_CAPTURES)
    await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/reglages-messages-etages.png`, fullPage: true });
  await page.getByText("4 · Avancé").click();
  const panel = page.getByRole("region", { name: "Conversations relevées" });
  await panel.getByLabel("Chercher").fill(group);
  await expect(panel.getByText(group, { exact: true })).toBeVisible();
  await expectNoA11yViolations(page);
  await panel.getByLabel(`Mode privé pour ${group}`).check();
  await expect(panel.getByText("Mode privé activé.")).toBeVisible();
  await page.goto("/messages");
  await expect(page.getByRole("button", { name: new RegExp(group) }).first()).toContainText("Conversation privée");
  await expect(page.getByText("11 h me va (e2e).")).toHaveCount(0);

  // Un lien qui vise le panneau déplie l'étage tout seul.
  await page.goto("/reglages/messages#conversations");
  await panel.getByLabel("Chercher").fill(group);
  await panel.getByLabel(`Relever ${group}`).uncheck();
  await expect(panel.getByText("Conversation exclue : plus rien n'est relevé.")).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await panel.getByRole("button", { name: "Effacer la copie locale" }).click();
  await expect(panel.getByText("Copie locale effacée.")).toBeVisible();
  // Exclue, elle ne revient pas, même renommée.
  const again = await post({
    version: 2,
    platform: "WhatsApp",
    account: "compte-e2e-fictif",
    chats: [{ id: "e2e-groupe", type: "group", title: `${group} renommé` }],
    items: [{ ...items[0], id: "e2e-4" }],
  });
  expect((await again.json()).added).toBe(0);
  await page.goto("/messages");
  await expect(page.getByRole("button", { name: new RegExp(group) })).toHaveCount(0);
});

test("un second jeton Messages actif est signalé, sans montrer sa valeur", async () => {
  const second = await createCaptureToken(pool, { label: "Nouveau jeton (e2e)", scope: "messages" }, "owner");
  tokens.push(second.record.id);
  await page.goto("/reglages/messages");
  const alert = page.getByRole("region", { name: "Relève automatique (Beeper sur le Mac)" }).getByRole("alert");
  await expect(alert).toContainText("2 jetons Messages sont actifs");
  await expect(alert).toContainText("…" + second.record.hint);
  await expect(page.locator("body")).not.toContainText(second.token);
  await revokeCaptureToken(pool, second.record.id, "owner");
});

test("le module coupé le dit, et refuse la relève sans rien perdre côté Mac", async () => {
  await setModuleEnabled(pool, "messages", false, "owner");
  await page.goto("/messages");
  await expect(page.getByText("Le module Messages est coupé")).toBeVisible();
  const refused = await post({
    items: [
      {
        platform: "WhatsApp",
        sender: "Personne fictive",
        text: "Autre message (e2e-messages)",
        received: new Date().toISOString(),
        digest: randomBytes(32).toString("hex"),
      },
    ],
  });
  expect(refused.status()).toBe(409);
  await setModuleEnabled(pool, "messages", true, "owner");
  await page.goto("/messages");
  await expect(page.getByText("Relève du Mac à jour")).toBeVisible();
});
