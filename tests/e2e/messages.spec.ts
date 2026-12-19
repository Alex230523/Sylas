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

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(relay.getByText("Relève du Mac à jour")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoA11yViolations(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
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
