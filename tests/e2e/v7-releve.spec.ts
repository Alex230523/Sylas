import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_OWNER_STATE } from "../support/e2e-settings";

/**
 * Relève du Mac 2.1 (MSG8, MSG9) : le vrai programme Python face au vrai serveur SYLAS, avec un faux Beeper sur le
 * port local. Non-lus dans les deux sens, lecture reportée jusqu'au dernier message vu seulement, envoi unique et
 * confirmé, puis rien du tout quand l'écriture n'est pas activée. Aucune vraie messagerie.
 */
test.describe.configure({ mode: "serial" });

type Message = { id: string; sortKey: string; text: string; isSender: boolean; timestamp: string };
const NAME = "Noé Relève (e2e-releve)";
const CHAT = "!fil/e2e:local";
const ACCOUNT = "compte-e2e-releve";
let page: Page;
let pool: Pool;
let beeper: Server;
let token = "";
let tokenId = "";
let threadId = "";
let unreadCount = 2;
/** Un message qui arrive entre la relève et la demande de lecture : le pire moment. */
let late: Message | null = null;
const folder = mkdtempSync(join(tmpdir(), "releve-"));
const since = new Date(Date.now() - 30 * 60_000).toISOString();
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const messages: Message[] = [
  { id: "n1", sortKey: "91000001", text: "Tu apportes les gilets ?", isSender: false, timestamp: at(9) },
  { id: "n2", sortKey: "91000002", text: "Et le ballon ?", isSender: false, timestamp: at(8) },
];
const writes: { path: string; body: Record<string, string> }[] = [];

const full = (m: Message) => ({ ...m, chatID: CHAT, accountID: ACCOUNT, type: "TEXT", senderName: m.isSender ? "Alex" : NAME });
const chat = () => ({
  id: CHAT,
  accountID: ACCOUNT,
  type: "single",
  title: NAME,
  unreadCount,
  isReadOnly: false,
  lastActivity: messages.at(-1)!.timestamp,
});

/** Un passage du service, comme launchd le lance toutes les deux minutes. */
function relay(write: boolean) {
  const config = {
    host: "sylas.example.test",
    port: Number(new URL(E2E_BASE_URL).port),
    folder,
    beeper: "jeton-fictif",
    sylas: token,
    selected: { [ACCOUNT]: "LinkedIn" },
    since,
    generation: "e2e",
    ...(write ? { write: true, send: { [ACCOUNT]: true } } : {}),
  };
  return new Promise<string>((resolve, reject) => {
    const child = spawn("python3", ["tests/support/releve_e2e.py"]);
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error(out))));
    child.stdin.end(JSON.stringify(config));
  });
}

test.beforeAll(async ({ browser }) => {
  beeper = createServer((request, response) => {
    let raw = "";
    request.on("data", (d) => (raw += d));
    request.on("end", () => {
      const path = decodeURIComponent(new URL(request.url!, "http://beeper").pathname);
      const reply = (body: unknown, code = 200) => {
        response.writeHead(code, { "content-type": "application/json" });
        response.end(JSON.stringify(body));
      };
      if (request.method === "POST") {
        const body = JSON.parse(raw) as Record<string, string>;
        writes.push({ path, body });
        if (path.endsWith("/read")) {
          const upTo = messages.findIndex((m) => m.id === body.messageID);
          unreadCount = messages.slice(upTo + 1).filter((m) => !m.isSender).length;
          return reply(chat());
        }
        // Beeper lit le Markdown : une étoile protégée redevient une étoile.
        const text = body.text!.replace(/\\(.)/g, "$1");
        messages.push({ id: "final-1", sortKey: "91000009", text, isSender: true, timestamp: new Date().toISOString() });
        return reply({ chatID: CHAT, pendingMessageID: "attente-1" });
      }
      if (path === "/v1/accounts") return reply([{ accountID: ACCOUNT, network: "LinkedIn", status: "connected" }]);
      if (path === "/v1/messages/search") return reply({ items: messages.map(full).reverse(), hasMore: false, chats: { [CHAT]: chat() } });
      if (path === "/v1/chats") return reply({ items: [chat()], hasMore: false });
      if (path === `/v1/chats/${CHAT}`) return reply(chat());
      if (path === `/v1/chats/${CHAT}/messages`) {
        if (late) messages.push(late);
        late = null;
        return reply({ items: messages.map(full), hasMore: false });
      }
      if (path === `/v1/chats/${CHAT}/messages/attente-1`) return reply({ ...full(messages.at(-1)!), sendStatus: { status: "SUCCESS" } });
      return reply({}, 404);
    });
  });
  await new Promise<void>((resolve, reject) => beeper.once("error", reject).listen(23373, "127.0.0.1", resolve));
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    storageState: E2E_OWNER_STATE,
    viewport: { width: 1440, height: 1000 },
  });
  page = await context.newPage();
  pool = createPool({ connectionString: process.env.SYLAS_E2E_DATABASE_URL!, applicationName: "sylas-e2e" });
  const created = await createCaptureToken(pool, { label: "Relève (e2e-releve)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  token = created.token;
});

test.afterAll(async () => {
  await new Promise((resolve) => beeper?.close(resolve));
  if (threadId) {
    await pool.query("DELETE FROM message_drafts WHERE thread_id = $1", [threadId]).catch(() => {});
    await pool.query("DELETE FROM message_accounts WHERE id = (SELECT account_id FROM message_threads WHERE id = $1)", [threadId]);
  }
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

const unread = async () =>
  (
    await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM message_entries e JOIN message_threads t ON t.id = e.thread_id
        WHERE t.id = $1 AND e.direction = 'in' AND (t.read_sort_key IS NULL OR e.sort_key > t.read_sort_key)`,
      [threadId],
    )
  ).rows[0]!.n;
const composer = () => page.getByRole("region", { name: /^Répondre : / });

test("sans écriture activée : les messages et les non-lus arrivent, rien n'est écrit dans Beeper", async () => {
  expect(await relay(false)).toBe("1/1 comptes à jour");
  threadId = (
    await pool.query<{ id: string }>("SELECT thread_id AS id FROM message_entries WHERE sort_key = $1", ["91000001".padStart(40, "0")])
  ).rows[0]!.id;
  expect(await unread()).toBe(2);
  await page.goto(`/messages?fil=${threadId}`);
  await expect(page.getByRole("log", { name: `Messages de ${NAME}` })).toContainText("Et le ballon ?");
  await expect.poll(unread).toBe(0);
  await expect(composer().getByRole("button", { name: /^Envoyer/ })).toHaveCount(0);
  await relay(false);
  expect(writes).toEqual([]);
});

test("écriture activée : la lecture part jusqu'au dernier message vu, pas au-delà", async () => {
  await page.goto("/contacts");
  // Arrivé dans Beeper juste après le relevé : Alex ne l'a pas vu, il ne doit pas passer « lu ».
  late = { id: "tardif", sortKey: "91000003", text: "Et les chasubles ?", isSender: false, timestamp: new Date().toISOString() };
  await relay(true);
  expect(writes).toEqual([{ path: `/v1/chats/${CHAT}/read`, body: { messageID: "n2" } }]);
  expect(unreadCount).toBe(1);
  await relay(true);
  expect(writes).toHaveLength(1);
  expect(await unread()).toBe(1);
});

test("une réponse envoyée depuis SYLAS part une fois, telle quelle, et se confirme", async () => {
  // Le brouillon s'enregistre lentement, juste quand « Envoyer » est cliqué : il ne doit pas revenir après l'envoi.
  await page.route("**/api/messages/reponse/brouillon", async (route) => {
    await new Promise((done) => setTimeout(done, 1_500));
    await route.continue();
  });
  await page.goto(`/messages?fil=${threadId}`);
  await composer().getByRole("textbox").fill("Oui, 2*3 gilets.");
  await composer()
    .getByRole("button", { name: /^Envoyer à / })
    .click();
  await expect(composer().getByRole("status")).toHaveText("Réponse confiée à la relève du Mac.");
  await page.waitForTimeout(2_000);
  await expect(composer().getByRole("status")).toHaveText("Réponse confiée à la relève du Mac.");
  expect((await pool.query("SELECT 1 FROM message_drafts WHERE thread_id = $1", [threadId])).rows).toEqual([]);
  await page.unroute("**/api/messages/reponse/brouillon");
  await relay(true);
  await relay(true);
  expect(writes.filter((w) => w.path.endsWith("/messages"))).toEqual([
    { path: `/v1/chats/${CHAT}/messages`, body: { text: "Oui, 2\\*3 gilets." } },
  ]);
  const row = (await pool.query("SELECT status, entry_id IS NOT NULL AS echoed FROM message_sends WHERE thread_id = $1", [threadId])).rows;
  expect(row).toEqual([{ status: "sent", echoed: true }]);
  await page.reload();
  await expect(page.getByRole("log", { name: `Messages de ${NAME}` }).getByText("Oui, 2*3 gilets.")).toHaveCount(1);
});

test("lu sur le téléphone : SYLAS le sait au passage suivant", async () => {
  messages.push({ id: "n3", sortKey: "91000010", text: "Parfait !", isSender: false, timestamp: new Date().toISOString() });
  unreadCount = 1;
  await page.goto("/contacts");
  await relay(true);
  expect(await unread()).toBe(1);
  unreadCount = 0;
  await relay(true);
  expect(await unread()).toBe(0);
});
