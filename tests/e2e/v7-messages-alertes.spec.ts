import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";
import { createPool, type Pool } from "../../src/lib/db";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { receiveThreads } from "../../src/domains/messages/bridge";
import { relayBatchInput } from "../../src/domains/messages/threads";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 09E (MSG9) : règles d'alerte et aperçu de la règle gagnante, tranquillité, état des
 * plateformes, archivage, gestes au doigt (et leur bouton), « Répondre » d'une notification. Données fictives ;
 * aucun message n'est envoyé.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let touch: CDPSession;
let account: string;

const incoming = (chat: string, id: string, minutesAgo: number, text: string) => ({
  chat,
  id,
  outgoing: false,
  sender: chat,
  timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  sortKey: String(10_000 - minutesAgo),
  text,
});

test.beforeAll(async ({ browser }) => {
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  await receiveThreads(
    pool,
    parseKeyring(E2E_ENCRYPTION_KEYS),
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "e2e-alertes",
      chats: ["Iris Alerte", "Jules Alerte"].map((title) => ({ id: title, type: "single", title })),
      items: [
        incoming("Iris Alerte", "i1", 9, "Tu viens samedi (fictif) ?"),
        incoming("Iris Alerte", "i2", 8, "Je peux passer te prendre (fictif)."),
        incoming("Jules Alerte", "j1", 7, "Merci pour hier (fictif)."),
      ],
    }),
    "owner",
  );
  account = (await pool.query<{ id: string }>("SELECT id FROM message_accounts ORDER BY created_at DESC LIMIT 1")).rows[0]!.id;
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  page = await context.newPage();
  touch = await context.newCDPSession(page);
});

test.afterAll(async () => {
  await pool?.query("DELETE FROM message_alert_rules").catch(() => {});
  await pool?.query("DELETE FROM message_quiet_periods").catch(() => {});
  await pool?.query("DELETE FROM message_accounts WHERE id = $1", [account]).catch(() => {});
  await pool?.query("UPDATE notifications SET read_at = now() WHERE source = 'messages'").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

/** Un vrai geste tactile du navigateur, en plusieurs mouvements. */
async function swipe(target: Locator, dx: number, dy = 0, startX?: number) {
  let from = { x: 0, y: 0 };
  // Un geste précédent peut laisser la page défiler et la cible sous la barre du bas : le doigt doit toucher la cible elle-même.
  await expect(async () => {
    await target.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    const box = (await target.boundingBox())!;
    from = { x: startX ?? box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 30) };
    expect(await target.evaluate((el, at) => el.contains(document.elementFromPoint(at.x, at.y)), from)).toBe(true);
    await page.waitForTimeout(50);
    expect((await target.boundingBox())!.y).toBe(box.y);
  }).toPass();
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let i = 1; i <= 6; i++)
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: from.x + (dx * i) / 6, y: from.y + (dy * i) / 6 }],
    });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
const capture = async (name: string) => {
  if (process.env.SYLAS_E2E_CAPTURES) await page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/${name}.png`, fullPage: true });
};
const row = (name: string) => page.getByRole("region", { name: "Conversations" }).getByRole("button", { name: new RegExp(name) });

test("réglages : une règle, la règle gagnante expliquée, une période, l'état des plateformes", async () => {
  await page.goto("/reglages/messages");
  const state = page.getByRole("region", { name: "État des plateformes" });
  await expect(state.getByRole("heading", { name: /WhatsApp/ }).first()).toBeVisible();
  await expect(state).toContainText("Dernière réussite");
  await state.getByRole("button", { name: "Actualiser" }).click();
  await expect(state.getByText("État relu.")).toBeVisible();

  const rules = page.getByRole("region", { name: /Règles d'alerte/ });
  await rules.getByLabel("Laquelle ou lequel").selectOption({ label: "Iris Alerte (WhatsApp)" });
  await rules.locator('select[name="mode"]').selectOption("silent");
  await rules.getByRole("button", { name: "Ajouter la règle" }).click();
  await expect(rules.getByRole("list", { name: "Règles d'alerte" })).toContainText("Iris Alerte (WhatsApp) · Conversation · Silencieux");
  await rules.getByLabel(/Que se passerait-il/).selectOption({ label: "Iris Alerte (WhatsApp)" });
  await expect(rules.getByText("Règle « Conversation » : silencieuse.")).toBeVisible();

  const quiet = page.getByRole("region", { name: /Périodes de tranquillité/ });
  await quiet.getByRole("button", { name: "Ajouter la période" }).click();
  await expect(quiet.getByRole("list", { name: "Périodes de tranquillité" })).toContainText(
    "De 22:00 à 07:30 le lendemain · tous les jours",
  );
  await quiet.getByRole("button", { name: /Retirer la période/ }).click();
  await expect(quiet.getByRole("list")).toHaveCount(0);

  const alerts = page.getByRole("region", { name: "Alertes", exact: true });
  await expect(alerts.getByLabel("Début du message")).toBeHidden();
  await alerts.getByLabel(/Montrer le détail/).check();
  await expect(alerts.getByLabel("Début du message")).not.toBeChecked();
  // En haut de page : sinon, selon la hauteur des cartes, un bouton à moitié glissé sous la barre du haut (collante) compte comme une cible trop petite.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await capture("v7-messages-reglages");
});

test("au doigt : archiver, annuler, lu ; un défilement ou un geste du bord ne fait rien", async () => {
  await page.goto("/messages?vue=non-lus");
  await expect(row("Iris Alerte")).toBeVisible();
  // Le geste du bord est aussi la « page précédente » de Chrome : sans page précédente, il ne peut pas quitter l'écran testé.
  await touch.send("Page.resetNavigationHistory");
  // Les gestes n'existent qu'une fois la page activée par React : avant, « ne fait rien » serait vrai à vide.
  await expect.poll(() => row("Iris Alerte").evaluate((el) => Object.keys(el).some((key) => key.startsWith("__reactProps")))).toBe(true);
  await swipe(row("Iris Alerte"), -20, 160);
  await swipe(row("Iris Alerte"), 200, 0, 20);
  await expect(page.getByText(/Alerte : lue/)).toHaveCount(0);
  await expect(page.getByText(/archivée/)).toHaveCount(0);

  await swipe(row("Iris Alerte"), -140);
  await expect(page.getByText("Iris Alerte : archivée.")).toBeVisible();
  await expect(row("Iris Alerte")).toHaveCount(0);
  await page.getByRole("button", { name: "Annuler", exact: true }).click();
  await expect(row("Iris Alerte")).toBeVisible();

  await swipe(row("Jules Alerte"), 140);
  await expect(page.getByText("Jules Alerte : lue.")).toBeVisible();
  await expect(row("Jules Alerte")).toHaveCount(0);
});

test("dans la conversation : glisser pour répondre, appui long et bouton pour les actions, archiver au bouton", async () => {
  await page.goto("/messages?vue=non-lus");
  await row("Iris Alerte").click();
  const bubble = page.locator(".msg-bubble", { hasText: "Je peux passer te prendre" });
  await swipe(bubble, 120);
  await expect(page.getByRole("note", { name: "Message cité" })).toContainText("Je peux passer te prendre (fictif).");
  await page.getByRole("button", { name: "Retirer la citation" }).click();

  await bubble.scrollIntoViewIfNeeded();
  const box = (await bubble.boundingBox())!;
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 60, y: box.y + 15 }] });
  const menu = page.getByRole("dialog", { name: "Actions du message" });
  await expect(menu).toBeVisible();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(menu.getByRole("link", { name: "Réagir dans WhatsApp" })).toBeVisible();
  await expectNoA11yViolations(page);
  await capture("v7-messages-actions");
  await menu.getByRole("button", { name: "Fermer" }).click();

  // La même chose au bouton, pour le clavier et la souris.
  await page
    .getByRole("button", { name: /Actions du message de Iris Alerte/ })
    .first()
    .click();
  await menu.getByRole("button", { name: "Répondre" }).click();
  await expect(page.getByRole("note", { name: "Message cité" })).toContainText("Tu viens samedi (fictif) ?");
  await expect(page.getByLabel(/^Message à /)).toBeFocused();
  await capture("v7-messages-conversation");

  await page.getByRole("button", { name: "Infos" }).click();
  await page.getByRole("tab", { name: "Alertes" }).click();
  await expect(page.getByLabel("Alerte pour cette conversation")).toHaveValue("silent");
  await page.getByRole("button", { name: "Fermer" }).click();

  // Attendre la réponse du serveur avant de changer de page : sinon la navigation coupe la requête en route et
  // la conversation n'est pas archivée (échec sur main le 29/12/2026).
  const archived = page.waitForResponse((response) => response.url().endsWith("/api/messages/fils/classement"));
  await page.getByRole("button", { name: "Archiver", exact: true }).click();
  expect((await archived).ok()).toBe(true);
  await page.goto("/messages?vue=archivees");
  await expect(row("Iris Alerte")).toBeVisible();
});

test("« Répondre » d'une notification ouvre l'éditeur de la bonne conversation, archivée ou non, sans rien envoyer", async () => {
  const before = (await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM message_sends")).rows[0]!.n;
  const iris = (
    await pool.query<{ id: string }>("SELECT id FROM message_threads WHERE archived_at IS NOT NULL ORDER BY archived_at DESC LIMIT 1")
  ).rows[0]!.id;
  await page.goto(`/messages?fil=${iris}&repondre=1`);
  await expect(page.getByLabel(/^Message à Iris Alerte/)).toBeFocused();
  expect((await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM message_sends")).rows[0]!.n).toBe(before);
});

test("tirer vers le bas en haut de page actualise la liste", async () => {
  await page.goto("/messages?vue=archivees");
  await expect(row("Iris Alerte")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  const refreshed = page.waitForRequest((r) => r.url().includes("/messages") && r.url().includes("_rsc"));
  await swipe(page.getByRole("heading", { level: 1, name: "Messages" }), 0, 200);
  await refreshed;
});
