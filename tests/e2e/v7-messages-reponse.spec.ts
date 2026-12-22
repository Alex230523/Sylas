import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";

/**
 * Communication V7, étape 07D (seconde partie, MSG9) : répondre dans Messages. Brouillon gardé par conversation et
 * après rechargement ; sans envoi testé, « Copier le brouillon » et « Ouvrir dans … » ; avec une relève fictive qui
 * déclare l'envoi testé, un seul envoi malgré le double clic, pris par la relève, confirmé par l'écho ; l'assistant
 * de rédaction dans la réponse. Aucune messagerie réelle : la relève est simulée par le jeton « Messages ».
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let token = "";
let louThread = "";
let samThread = "";
const lou = "Lou Réponse (e2e-07d)";
const sam = "Sam Réponse (e2e-07d)";
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-messages-reponse-${name}.png` })
    : Promise.resolve();
const relay = (body: unknown) => page.request.post("/api/capture/messages", { headers: { Authorization: `Bearer ${token}` }, data: body });
const status = (send?: boolean) =>
  relay({
    status: {
      version: "2.1",
      accounts: [{ platform: "WhatsApp", state: "ok", checked: new Date().toISOString(), added: 0, ...(send ? { send } : {}) }],
    },
  });
const threadByEntry = async (sortKey: string) =>
  (await pool.query<{ thread_id: string }>(`SELECT thread_id FROM message_entries WHERE sort_key = $1`, [sortKey.padStart(40, "0")]))
    .rows[0]!.thread_id;

test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const created = await createCaptureToken(pool, { label: "Relève (e2e-07d)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  token = created.token;
  const now = Date.now();
  const item = (chat: string, id: string, minutesAgo: number, text: string, sortKey: string) => ({
    chat,
    id,
    outgoing: false,
    sender: chat === "e2e-07d-lou" ? lou : sam,
    timestamp: new Date(now - minutesAgo * 60_000).toISOString(),
    sortKey,
    text,
  });
  const response = await relay({
    version: 2,
    platform: "WhatsApp",
    account: "compte-e2e-07d",
    chats: [
      { id: "e2e-07d-lou", type: "single", title: lou },
      { id: "e2e-07d-sam", type: "single", title: sam },
    ],
    items: [
      item("e2e-07d-lou", "rl1", 10, "Tu viens samedi au tournoi ?", "70700001"),
      item("e2e-07d-sam", "rs1", 8, "Message fictif de Sam.", "70700002"),
    ],
  });
  expect(response.ok()).toBe(true);
  louThread = await threadByEntry("70700001");
  samThread = await threadByEntry("70700002");
  // La relève a répondu, sans déclarer l'envoi : rien ne part encore d'ici.
  expect((await status()).ok()).toBe(true);
});

test.afterAll(async () => {
  await pool?.query(`DELETE FROM message_drafts WHERE thread_id = ANY($1)`, [[louThread, samThread]]).catch(() => {});
  await pool
    ?.query(`DELETE FROM message_accounts WHERE id IN (SELECT account_id FROM message_threads WHERE id = ANY($1))`, [
      [louThread, samThread],
    ])
    .catch(() => {});
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const composer = () => page.getByRole("region", { name: /^Répondre : / });
const field = () => composer().getByRole("textbox", { name: `Message à ${lou} · WhatsApp` });

test("sans envoi testé : brouillon gardé par conversation et au rechargement ; copier et ouvrir dans l'application", async () => {
  await page.goto(`/messages?fil=${louThread}`);
  await expect(composer()).toContainText(`Réponse à ${lou} · WhatsApp`);
  await field().fill("Oui, j'y serai vers 14 h.");
  await expect(composer().getByRole("status")).toHaveText("Brouillon enregistré.");
  await expect(composer()).toContainText("L'envoi vers WhatsApp n'est pas encore testé par la relève du Mac.");
  await expect(composer()).toContainText("Dans WhatsApp, tu devras choisir la conversation.");
  await expect(composer().getByRole("button", { name: /^Envoyer/ })).toHaveCount(0);
  const open = composer().getByRole("link", { name: "Ouvrir dans WhatsApp" });
  expect(await open.getAttribute("href")).not.toContain("14");
  await composer().getByRole("button", { name: "Copier le brouillon" }).click();
  await expect(composer().getByRole("status")).toHaveText("Brouillon copié.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Oui, j'y serai vers 14 h.");
  await expectNoA11yViolations(page);
  await capture("sans-envoi");

  // Une autre conversation a son propre brouillon (vide) ; revenir retrouve le sien, même après rechargement.
  await page.goto(`/messages?fil=${samThread}`);
  await expect(composer().getByRole("textbox", { name: `Message à ${sam} · WhatsApp` })).toHaveValue("");
  await page.goto(`/messages?fil=${louThread}`);
  await expect(field()).toHaveValue("Oui, j'y serai vers 14 h.");
});

test("l'assistant de rédaction dans la réponse : une correction acceptée, le reste intact", async () => {
  await field().fill("Merci pour pour l'acceuil, à samedi.");
  await composer()
    .getByRole("button", { name: /^Assistant/ })
    .click();
  const panel = page.getByRole("dialog", { name: "Suggestions de l'assistant" });
  await expect(panel.getByRole("status").first()).toHaveText("2 suggestions");
  await panel.getByRole("button", { name: "Tout corriger (2)" }).click();
  await panel.getByRole("button", { name: "Appliquer ces 2 corrections" }).click();
  await expect(field()).toHaveValue("Merci pour l'accueil, à samedi.");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("avec l'envoi testé : un seul envoi malgré le double clic, pris par la relève, confirmé par l'écho", async () => {
  expect((await status(true)).ok()).toBe(true);
  await page.goto(`/messages?fil=${louThread}`);
  const send = composer().getByRole("button", { name: `Envoyer à ${lou} · WhatsApp` });
  await expect(send).toBeVisible();
  await expect(field()).toHaveValue("Merci pour l'accueil, à samedi.");
  await send.dblclick();
  const bubble = composer().getByRole("list", { name: "Réponses envoyées depuis SYLAS" }).getByRole("listitem");
  await expect(bubble).toHaveCount(1);
  await expect(bubble).toContainText("En cours");
  await expect(field()).toHaveValue("");
  expect((await pool.query(`SELECT count(*)::int AS n FROM message_sends WHERE thread_id = $1`, [louThread])).rows[0].n).toBe(1);
  await expectNoA11yViolations(page);

  // La relève prend l'envoi une seule fois, dit qu'il est parti, puis apporte l'écho du message.
  const claimed = await (await page.request.get("/api/capture/messages/envois", { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(claimed.sends).toEqual([
    expect.objectContaining({ platform: "WhatsApp", chat: "e2e-07d-lou", text: "Merci pour l'accueil, à samedi." }),
  ]);
  const again = await (await page.request.get("/api/capture/messages/envois", { headers: { Authorization: `Bearer ${token}` } })).json();
  expect(again.sends).toEqual([]);
  const reported = await page.request.post("/api/capture/messages/envois", {
    headers: { Authorization: `Bearer ${token}` },
    data: { results: [{ id: claimed.sends[0].id, outcome: "sent", nativeId: "rl2" }] },
  });
  expect(reported.ok()).toBe(true);
  await relay({
    version: 2,
    platform: "WhatsApp",
    account: "compte-e2e-07d",
    chats: [],
    items: [
      {
        chat: "e2e-07d-lou",
        id: "rl2",
        outgoing: true,
        sender: "Alex",
        timestamp: new Date().toISOString(),
        sortKey: "70700003",
        text: "Merci pour l'accueil, à samedi.",
      },
    ],
  });
  await page.reload();
  // Confirmé par son écho, l'envoi est une bulle du fil, et quitte la liste des envois en cours.
  await expect(page.getByText("Merci pour l'accueil, à samedi.", { exact: true })).toHaveCount(1);
  await expect(composer().getByRole("list", { name: "Réponses envoyées depuis SYLAS" })).toHaveCount(0);
  const row = await pool.query<{ status: string; entry_id: string | null }>(
    `SELECT status, entry_id FROM message_sends WHERE thread_id = $1`,
    [louThread],
  );
  expect(row.rows[0]).toMatchObject({ status: "sent", entry_id: expect.any(String) });
  await capture("envoye");
});
