import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { moreAction } from "../support/messages-actions";

/**
 * Communication V7, étape 05C : le menu de Messages (MSG5), la conversation ouverte en bulles (MSG7) et la lecture
 * synchronisée (MSG8). Une relève fictive par le jeton « Messages » ; rien n'est envoyé à une messagerie : les
 * demandes de lecture vers Beeper se lisent par la route de la relève.
 */
test.describe.configure({ mode: "serial" });

let page: Page;
let pool: Pool;
let tokenId = "";
let louDays = 0;
let token = "";
const lou = "Lou Bulle (e2e-05c)";
const sam = "Sam Bulle (e2e-05c)";
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES
    ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-messages-${name}.png` })
    : Promise.resolve();

const relay = (body: unknown) => page.request.post("/api/capture/messages", { headers: { Authorization: `Bearer ${token}` }, data: body });
/** Les non-lus d'un fil retrouvé par la clé de son dernier message (les titres sont chiffrés en base). */
const unreadOf = async (lastSortKey: string) =>
  (
    await pool.query<{ unread: number }>(
      `SELECT (SELECT count(*)::int FROM message_entries u WHERE u.thread_id = t.id AND u.direction = 'in'
                 AND (t.read_sort_key IS NULL OR u.sort_key > t.read_sort_key)) AS unread
         FROM message_threads t WHERE EXISTS (SELECT 1 FROM message_entries e WHERE e.thread_id = t.id AND e.sort_key = $1)`,
      [lastSortKey.padStart(40, "0")],
    )
  ).rows[0]?.unread;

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
  const created = await createCaptureToken(pool, { label: "Relève (e2e-05c)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  token = created.token;
  const now = Date.now();
  // Les jours se lisent à Bruxelles : autour de minuit, les messages de Lou tombent sur deux ou trois jours.
  const brusselsDay = (minutesAgo: number) =>
    new Intl.DateTimeFormat("fr-BE", { timeZone: "Europe/Brussels", dateStyle: "short" }).format(new Date(now - minutesAgo * 60_000));
  louDays = new Set([60 * 26, 60 * 25, 30, 20].map(brusselsDay)).size;
  const item = (chat: string, id: string, minutesAgo: number, text: string, outgoing = false) => ({
    chat,
    id,
    outgoing,
    sender: outgoing ? "Alex" : chat === "e2e-05c-lou" ? lou : sam,
    timestamp: new Date(now - minutesAgo * 60_000).toISOString(),
    sortKey: String(10_000_000 - minutesAgo),
    text,
  });
  const response = await relay({
    version: 2,
    platform: "WhatsApp",
    account: "compte-e2e-05c",
    chats: [
      { id: "e2e-05c-lou", type: "single", title: lou },
      { id: "e2e-05c-sam", type: "single", title: sam },
    ],
    items: [
      item("e2e-05c-lou", "l1", 60 * 26, "Bonjour, tu passes demain ?"),
      item("e2e-05c-lou", "l2", 60 * 25, "Oui, vers 10 h.", true),
      item("e2e-05c-lou", "l3", 30, "Finalement 11 h, ça te va ?\nDis-moi avant vendredi : https://example.test/salle"),
      item("e2e-05c-lou", "l4", 20, "La salle est confirmée pour 11 h."),
      item("e2e-05c-sam", "s1", 5, "Message fictif de Sam."),
    ],
  });
  expect(response.ok()).toBe(true);
});

test.afterAll(async () => {
  await pool?.query(
    `DELETE FROM message_accounts WHERE id IN (SELECT account_id FROM message_threads t WHERE t.id IN (
       SELECT thread_id FROM message_entries WHERE received_at > now() - interval '2 hours'))
       AND platform = 'WhatsApp' AND created_at > now() - interval '2 hours'`,
  );
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const inbox = () => page.getByRole("region", { name: "Conversations" });
/** Un nom fictif dans une expression régulière, tous caractères spéciaux échappés. */
const literally = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const rowOf = (name: string) =>
  inbox()
    .getByRole("button", { name: literally(name) })
    .first();

test("le menu de Messages : vues, plateformes avec non-lus, masqué et rouvert, mémorisé", async () => {
  await page.goto("/messages");
  const nav = page.getByRole("navigation", { name: "Vues des messages" });
  for (const name of ["Conversations", "Non lus", "À répondre", "Mentions", "Groupes", "Favoris"])
    await expect(nav.getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
  await expect(nav.getByRole("link", { name: /^WhatsApp/ })).toBeVisible();
  await expect(nav.locator("summary").filter({ hasText: "Catégories" })).toBeVisible();
  await expectNoA11yViolations(page);
  await capture("menu");
  await page.getByRole("button", { name: "Masquer le menu" }).click();
  await expect(nav).toBeHidden();
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Vues des messages" })).toBeHidden();
  await page.getByRole("button", { name: "Afficher le menu" }).click();
  await expect(page.getByRole("navigation", { name: "Vues des messages" })).toBeVisible();
});

test("une conversation présélectionnée par la liste n'est pas marquée lue", async () => {
  await page.goto("/messages?vue=non-lus");
  await expect(rowOf(sam)).toBeVisible();
  await page.waitForTimeout(2000);
  expect(await unreadOf(String(10_000_000 - 5))).toBe(1);
});

test("ouvrir une conversation : bulles par jour, « Nouveaux messages », liens ; lue une fois affichée", async () => {
  await page.goto("/messages?plateforme=WhatsApp");
  await rowOf(lou).click();
  const log = page.getByRole("log", { name: `Messages de ${lou}` });
  await expect(log.locator(".msg-row")).toHaveCount(4);
  await expect(log.locator(".thread-day")).toHaveCount(louDays);
  await expect(log.locator('.msg-row[data-dir="out"]')).toHaveCount(1);
  await expect(log.getByRole("note")).toHaveText("Nouveaux messages");
  await expect(log.getByRole("link", { name: "https://example.test/salle" })).toHaveAttribute("rel", /noopener/);
  // Lue une fois le dernier message affiché : le curseur avance et une demande part vers Beeper.
  await expect.poll(() => unreadOf(String(10_000_000 - 20)), { timeout: 10_000 }).toBe(0);
  await expect
    .poll(async () => (await pool.query(`SELECT count(*)::int AS n FROM message_read_marks WHERE status = 'pending'`)).rows[0].n, {
      timeout: 10_000,
    })
    .toBeGreaterThan(0);
  await expectNoA11yViolations(page);
  await capture("fil");

  // La relève du Mac lit la demande (identifiant natif seulement) et dit ce qu'elle a fait.
  const listed = await page.request.get("/api/capture/messages/lectures", { headers: { Authorization: `Bearer ${token}` } });
  const { marks } = (await listed.json()) as { marks: { id: string; platform: string; chat: string }[] };
  const mark = marks.find((m) => m.chat === "e2e-05c-lou")!;
  expect(mark).toMatchObject({ platform: "WhatsApp" });
  const ack = await page.request.post("/api/capture/messages/lectures", {
    headers: { Authorization: `Bearer ${token}` },
    data: { results: [{ id: mark.id, ok: true }] },
  });
  expect(await ack.json()).toEqual({ recorded: 1 });
  expect((await page.request.get("/api/capture/messages/lectures")).status()).toBe(401);
});

test("chercher dans la conversation, puis Infos : onglets, catégories du fil entier, focus rendu", async () => {
  await page.goto("/messages?plateforme=WhatsApp");
  await rowOf(lou).click();
  // La recherche s'ouvre par la loupe.
  await page.getByRole("button", { name: "Chercher dans la conversation" }).click();
  const search = page.getByRole("searchbox", { name: "Chercher dans la conversation" });
  await search.fill("11 h");
  await expect(page.getByRole("status").filter({ hasText: "1 sur 2" })).toBeVisible();
  await page.getByRole("button", { name: "Suivant" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 sur 2" })).toBeVisible();
  await page.getByRole("button", { name: "Fermer la recherche" }).click();

  // « Infos » est derrière « Plus d'actions » : c'est ce bouton qui reprend le focus à la fermeture.
  const opener = page.getByRole("button", { name: "Plus d'actions" });
  await moreAction(page, "Infos");
  const dialog = page.getByRole("dialog", { name: lou });
  await dialog.getByRole("tab", { name: "Catégories" }).click();
  await dialog.getByRole("checkbox", { name: "Amis" }).check();
  await dialog.getByRole("button", { name: "Enregistrer les catégories" }).click();
  await expect(dialog.getByText("Catégories enregistrées.")).toBeVisible();
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("favori et épinglage : distincts, dans le menu, l'épinglée en tête ; un lien direct ouvre la conversation", async () => {
  await page.goto("/messages?plateforme=WhatsApp");
  await rowOf(lou).click();
  // Des icônes : l'étoile et l'épingle se remplissent (`aria-pressed`) au lieu de changer de nom.
  const tools = page.getByRole("toolbar", { name: "Actions de la conversation" });
  await tools.getByRole("button", { name: "Favori" }).click();
  await expect(tools.getByRole("button", { name: "Favori" })).toHaveAttribute("aria-pressed", "true");
  await tools.getByRole("button", { name: "Épingler" }).click();
  await expect(tools.getByRole("button", { name: "Épingler" })).toHaveAttribute("aria-pressed", "true");
  const nav = page.getByRole("navigation", { name: "Vues des messages" });
  await nav.getByRole("link", { name: /^Favoris/ }).click();
  await expect(rowOf(lou)).toBeVisible();
  await expect(inbox().getByRole("button", { name: literally(sam) })).toHaveCount(0);
  await page.goto("/messages?plateforme=WhatsApp");
  await expect(inbox().locator("button").filter({ hasText: "Bulle (e2e-05c)" }).first()).toContainText(lou);
  await page
    .getByRole("navigation", { name: "Vues des messages" })
    .getByRole("link", { name: literally(lou) })
    .click();
  await expect(page).toHaveURL(/fil=/);
  await expect(page.getByRole("log", { name: `Messages de ${lou}` })).toBeVisible();
});

test("sourdine : la conversation quitte la liste et les compteurs, se retrouve sous « En sourdine », et en ressort", async () => {
  await page.goto("/messages?plateforme=WhatsApp");
  await rowOf(sam).click();
  const tools = page.getByRole("toolbar", { name: "Actions de la conversation" });
  await tools.getByRole("button", { name: "Sourdine" }).click();
  await expect(page.getByRole("status").filter({ hasText: "En sourdine : plus dans les résumés" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Vues des messages" });
  await page.goto("/messages?plateforme=WhatsApp");
  await expect(inbox().getByRole("button", { name: literally(sam) })).toHaveCount(0);
  await nav.getByRole("link", { name: /^En sourdine/ }).click();
  await expect(rowOf(sam)).toBeVisible();
  await expectNoA11yViolations(page);
  await rowOf(sam).click();
  await expect(tools.getByRole("button", { name: "Sourdine" })).toHaveAttribute("aria-pressed", "true");
  await tools.getByRole("button", { name: "Sourdine" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Sourdine retirée." })).toBeVisible();
  await page.goto("/messages?plateforme=WhatsApp");
  await expect(rowOf(sam)).toBeVisible();
});
