import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { createWhisperTranscriber } from "../../src/connectors/transcription/whisper";
import { purgeMedia } from "../../src/domains/messages/medias";
import { transcribePending } from "../../src/domains/messages/transcripts";
import { parseKeyring } from "../../src/lib/crypto/field-encryption";
import { createCaptureToken, revokeCaptureToken } from "../../src/domains/tasks/capture";
import { createPool, type Pool } from "../../src/lib/db";
import { E2E_BASE_URL, E2E_ENCRYPTION_KEYS, E2E_OWNER_STATE } from "../support/e2e-settings";
import { expectNoA11yViolations } from "./a11y";
import { moreAction } from "../support/messages-actions";

/**
 * Communication V7, étape 12A : une photo, un vocal et un fichier demandés dans SYLAS, apportés par le vrai programme du
 * Mac (relève 2.2) depuis un faux Beeper ; la galerie et le retour au message. Aucune vraie messagerie.
 */
test.describe.configure({ mode: "serial" });

const NAME = "Équipe médias (e2e-12a)";
const CHAT = "!medias/e2e:local";
const ACCOUNT = "compte-e2e-medias";
const folder = mkdtempSync(join(tmpdir(), "releve-medias-"));
const start = Date.now() - 100 * 60_000;
const since = new Date(start - 60_000).toISOString();
let page: Page;
let pool: Pool;
let beeper: Server;
let token = "";
let tokenId = "";
let threadId = "";
/** Ce que Beeper s'est vu demander : jamais autre chose que la pièce voulue. */
const served: string[] = [];

/** Une image unie, vraiment lisible par le navigateur. */
function png(size: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8);
    out.writeUInt32BE(data.length, 0);
    out.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([out.subarray(0, 4), body, out.subarray(4)]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.concat([Buffer.from([0]), Buffer.alloc(size * 3, 0x9a)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", head),
    chunk("IDAT", deflateSync(Buffer.concat(Array.from({ length: size }, () => line)))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
/** Vingt secondes de silence. */
function wav(): Buffer {
  const data = Buffer.alloc(8000 * 20, 0x80);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(8000, 24);
  head.writeUInt32LE(8000, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const assets: Record<string, Buffer> = {
  "mxc://e2e/photo": png(240),
  "mxc://e2e/vocal": wav(),
  "mxc://e2e/plan": Buffer.from("%PDF-1.7 plan fictif"),
};

const messages = Array.from({ length: 60 }, (_, i) => ({
  id: `m${i}`,
  sortKey: String(92000000 + i),
  text: i === 0 ? "Le plan du terrain : https://terrain.example.test/plan" : `Message fictif ${i}`,
  isSender: false,
  timestamp: new Date(start + i * 60_000).toISOString(),
  attachments: [] as object[],
}));
messages[1]!.attachments = [{ type: "unknown", id: "mxc://e2e/plan", fileName: "plan.pdf", fileSize: 20, mimeType: "application/pdf" }];
messages[57]!.attachments = [{ type: "img", id: "mxc://e2e/photo", fileName: "terrain.png", fileSize: 900, mimeType: "image/png" }];
messages[58]!.text = "";
messages[58]!.attachments = [{ type: "audio", id: "mxc://e2e/vocal", duration: 20, isVoiceNote: true }];
messages[59]!.attachments = [{ type: "img", id: "mxc://e2e/perdue", fileName: "perdue.png", mimeType: "image/png" }];

const full = (m: (typeof messages)[number]) => ({ ...m, chatID: CHAT, accountID: ACCOUNT, type: "TEXT", senderName: "Lou Fictive" });
const chat = () => ({ id: CHAT, accountID: ACCOUNT, type: "group", title: NAME, unreadCount: 0, lastActivity: messages.at(-1)!.timestamp });

function relay() {
  const config = {
    host: "sylas.example.test",
    port: Number(new URL(E2E_BASE_URL).port),
    folder,
    beeper: "jeton-fictif",
    sylas: token,
    selected: { [ACCOUNT]: "WhatsApp" },
    since,
    generation: "e2e-12a",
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
const log = () => page.getByRole("log", { name: `Messages de ${NAME}` });
const capture = (name: string) =>
  process.env.SYLAS_E2E_CAPTURES ? page.screenshot({ path: `${process.env.SYLAS_E2E_CAPTURES}/v7-medias-${name}.png` }) : Promise.resolve();

test.beforeAll(async ({ browser }) => {
  beeper = createServer((request, response) => {
    const url = new URL(request.url!, "http://beeper");
    const path = decodeURIComponent(url.pathname);
    const reply = (body: unknown, code = 200) => {
      response.writeHead(code, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (request.method !== "GET") return reply({}, 405);
    if (path === "/v1/accounts") return reply([{ accountID: ACCOUNT, network: "WhatsApp", status: "connected" }]);
    if (path === "/v1/messages/search") {
      const from = url.searchParams.get("dateAfter") ?? "";
      const to = url.searchParams.get("dateBefore") ?? "9";
      const items = messages.filter((m) => m.timestamp > from && m.timestamp < to).map(full);
      return reply({ items: items.reverse(), hasMore: false, chats: { [CHAT]: chat() } });
    }
    if (path === "/v1/chats") return reply({ items: [chat()], hasMore: false });
    if (path === `/v1/chats/${CHAT}`) return reply(chat());
    if (path === "/v1/assets/serve") {
      const asked = url.searchParams.get("url")!;
      served.push(asked);
      const asset = assets[asked];
      if (!asset) return reply({}, 404);
      response.writeHead(200, { "content-type": "application/octet-stream" });
      return void response.end(asset);
    }
    return reply({}, 404);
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
  const created = await createCaptureToken(pool, { label: "Relève (e2e-12a)", scope: "messages" }, "owner");
  tokenId = created.record.id;
  token = created.token;
  await relay();
  threadId = (
    await pool.query<{ id: string }>("SELECT thread_id AS id FROM message_entries WHERE sort_key = $1", ["92000057".padStart(40, "0")])
  ).rows[0]!.id;
});

test.afterAll(async () => {
  await new Promise((resolve) => beeper?.close(resolve));
  if (threadId)
    await pool.query("DELETE FROM message_accounts WHERE id = (SELECT account_id FROM message_threads WHERE id = $1)", [threadId]);
  if (tokenId) await revokeCaptureToken(pool, tokenId, "owner").catch(() => {});
  await pool?.end();
  await page?.context().close();
});

test("les photos récentes viennent sans appui ; un vocal et un document attendent d'être demandés", async () => {
  expect(served).toEqual([]);
  await page.goto(`/messages?fil=${threadId}`);
  await expect(log()).toContainText("terrain.png");
  // Plus de bouton « Afficher la photo » : la conversation ouverte demande ses photos elle-même.
  await expect(log().getByText("Le Mac va le chercher…").first()).toBeVisible();
  await expect(log().getByRole("button", { name: /^Afficher la photo/ })).toHaveCount(0);
  await expect(log().getByRole("button", { name: /^Écouter/ })).toBeVisible();
  await expect.poll(async () => (await pool.query("SELECT 1 FROM message_media_files WHERE status = 'pending'")).rowCount).toBe(2);
  await relay();
  // Beeper ne s'est vu demander que les deux photos : ni le vocal, ni le document.
  expect([...served].sort()).toEqual(["mxc://e2e/perdue", "mxc://e2e/photo"]);
  const image = log().getByRole("img", { name: /^Image de Lou Fictive/ });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((n: HTMLImageElement) => n.naturalWidth)).toBe(240);
  await image.scrollIntoViewIfNeeded();
  await capture("photo");
  await expectNoA11yViolations(page);
});

test("un vocal s'écoute jusqu'à 2×, sans perdre sa place en changeant de vitesse", async () => {
  await log()
    .getByRole("button", { name: /^Écouter : Vocal · 0:20/ })
    .click();
  await relay();
  const audio = log().locator("audio");
  await expect.poll(() => audio.evaluate((n: HTMLAudioElement) => Math.round(n.duration))).toBe(20);
  await audio.evaluate((n: HTMLAudioElement) => {
    n.currentTime = 8;
  });
  const speeds = log().getByRole("group", { name: "Vitesse de lecture" });
  await expect(speeds.getByRole("button")).toHaveText(["1×", "1,25×", "1,5×", "2×"]);
  await speeds.getByRole("button", { name: "2×" }).click();
  await expect(speeds.getByRole("button", { name: "2×" })).toHaveAttribute("aria-pressed", "true");
  expect(await audio.evaluate((n: HTMLAudioElement) => [n.playbackRate, Math.round(n.currentTime)])).toEqual([2, 8]);
  await expect(log().getByRole("status").filter({ hasText: "Transcription en cours" })).toBeVisible();
  await speeds.scrollIntoViewIfNeeded();
  await capture("vocal");
});

test("le vocal demandé devient un texte, avec ses passages incertains et ses instants", async () => {
  // Le worker, contre un faux moteur whisper.cpp : le son reçu est bien celui du vocal.
  let heard = 0;
  const engine = createServer((request, response) => {
    request.on("data", (d: Buffer) => (heard += d.length));
    request.on("end", () => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          language: "french",
          segments: [
            { text: " Tu peux m'attendre devant la gare fictive ?", start: 0, avg_logprob: -0.2, no_speech_prob: 0.01 },
            { text: " Vers onze heures, je crois.", start: 12.4, avg_logprob: -0.9, no_speech_prob: 0.01 },
          ],
        }),
      );
    });
  });
  await new Promise<void>((resolve) => engine.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`;
  const done = await transcribePending(
    pool,
    parseKeyring(E2E_ENCRYPTION_KEYS),
    createWhisperTranscriber({ url, model: "essai" }),
    "system",
  );
  await new Promise((resolve) => engine.close(resolve));
  expect(done).toBe(1);
  expect(heard).toBeGreaterThan(160_044);

  const text = log().getByRole("group", { name: /^Transcription du vocal de Lou Fictive/ });
  await expect(text).toContainText("Tu peux m'attendre devant la gare fictive ?", { timeout: 15_000 });
  await expect(text).toContainText("Vers onze heures, je crois. (passage incertain)");
  await expect(text).toContainText("elle peut se tromper");
  await text.getByRole("button", { name: /^Voir les instants/ }).click();
  await text.getByRole("button", { name: "Écouter à 0:12" }).click();
  await expect
    .poll(() =>
      log()
        .locator("audio")
        .evaluate((n: HTMLAudioElement) => n.currentTime),
    )
    .toBeGreaterThanOrEqual(12);
  await text.scrollIntoViewIfNeeded();
  await capture("transcription");
  await expectNoA11yViolations(page);

  // « Rattraper » lit le vocal comme un message, et dit d'où cela vient.
  await moreAction(page, "Rattraper");
  const report = page.getByRole("dialog", { name: "Rattraper la conversation" });
  await report.getByRole("combobox", { name: "Période" }).selectOption({ label: "Depuis ma dernière réponse" });
  const demand = report.getByRole("listitem").filter({ hasText: "Tu peux m'attendre devant la gare fictive ?" });
  await expect(demand).toContainText("d'après un vocal de 0:20, à 0:00");
  await expect(report).toContainText("La transcription d'un vocal peut se tromper");
  await demand.scrollIntoViewIfNeeded();
  await capture("rattraper-vocal");
  await expectNoA11yViolations(page);
  await page.keyboard.press("Escape");

  // Le son s'efface après sept jours ; le texte reste, dans la conversation et dans la galerie, qui sait y chercher.
  await pool.query("UPDATE message_media_files SET received_at = now() - interval '8 days' WHERE mime = 'audio/wav'");
  const kept = await pool.query("SELECT * FROM message_media_files WHERE mime = 'audio/wav'");
  await purgeMedia(pool);
  await page.goto(`/messages?fil=${threadId}`);
  await expect(text).toContainText("Tu peux m'attendre devant la gare fictive ?");
  await expect(log().getByRole("button", { name: /^Écouter : Vocal · 0:20/ })).toBeVisible();
  await moreAction(page, "Galerie");
  const box = page.getByRole("dialog", { name: "Galerie" });
  await box.getByRole("tab", { name: "Vocaux" }).click();
  await box.getByLabel("Chercher").fill("gare fictive");
  await expect(box.getByRole("listitem").filter({ hasText: "devant la gare" })).toHaveCount(1);
  await box.getByLabel("Chercher").fill("aéroport");
  await expect(box.getByText(/^Aucun vocal avec ces filtres/)).toBeVisible();
  await page.keyboard.press("Escape");
  // Les tests suivants relisent ce son.
  const f = kept.rows[0]!;
  await pool.query(
    "INSERT INTO message_media_files (id, entry_id, media_index, status, mime, size, content, received_at) VALUES ($1, $2, $3, 'ready', $4, $5, $6, now())",
    [f.id, f.entry_id, f.media_index, f.mime, f.size, f.content],
  );
});

test("les réglages disent où en est la transcription, en nombres seulement", async () => {
  await page.goto("/reglages/messages#vocaux");
  const panel = page.locator("#vocaux");
  await expect(panel).toContainText("Vocaux transcrits");
  await expect(panel).not.toContainText("gare fictive");
  await expectNoA11yViolations(page);
  await page.goto(`/messages?fil=${threadId}`);
});

test("un fichier que la messagerie n'a plus se dit, et se redemande ; il n'est pas redemandé d'office", async () => {
  await expect(log().getByRole("alert")).toContainText("WhatsApp n'a plus ce fichier");
  await expect(log().getByRole("button", { name: /^Réessayer : Image · perdue\.png/ })).toBeVisible();
  const before = served.length;
  await page.reload();
  await expect(log().getByRole("button", { name: /^Réessayer : Image · perdue\.png/ })).toBeVisible();
  await relay();
  expect(served.length).toBe(before);
});

test("la galerie : onglets, filtre, document téléchargé, retour au message ancien", async () => {
  await moreAction(page, "Galerie");
  const box = page.getByRole("dialog", { name: "Galerie" });
  await expect(box.getByRole("listitem")).toHaveCount(2);
  await expect(box.getByRole("img", { name: /^Image de Lou Fictive/ })).toBeVisible();
  await capture("galerie");
  await expectNoA11yViolations(page);
  await box.getByLabel("Chercher").fill("perdue");
  await expect(box.getByRole("listitem")).toHaveCount(1);
  await box.getByLabel("Chercher").fill("");

  await box.getByRole("tab", { name: "Documents" }).click();
  await box.getByRole("button", { name: /^Demander le fichier : Fichier · plan\.pdf/ }).click();
  await relay();
  const link = box.getByRole("link", { name: /^Télécharger/ });
  await expect(link).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
  expect(download.suggestedFilename()).toBe("plan.pdf");

  await box.getByRole("tab", { name: "Liens" }).click();
  await expect(box.getByRole("link", { name: "https://terrain.example.test/plan" })).toBeVisible();
  // Le premier message de la conversation n'est pas dans la page chargée : SYLAS remonte jusqu'à lui.
  await box.getByRole("button", { name: /^Voir dans la conversation/ }).click();
  await expect(box).toHaveCount(0);
  await expect(log().getByText("Le plan du terrain", { exact: false })).toBeInViewport();
  expect([...served].sort()).toEqual(["mxc://e2e/perdue", "mxc://e2e/photo", "mxc://e2e/plan", "mxc://e2e/vocal"]);
});

test("un son se sert par morceaux, et rien ne se lit sans session", async ({ playwright }) => {
  const id = (await pool.query<{ id: string }>("SELECT id FROM message_media_files WHERE mime = 'audio/wav'")).rows[0]!.id;
  const part = await page.request.get(`/api/messages/medias/${id}`, { headers: { range: "bytes=0-1" } });
  expect([part.status(), part.headers()["content-range"], (await part.body()).toString()]).toEqual([206, "bytes 0-1/160044", "RI"]);
  const stranger = await playwright.request.newContext({ baseURL: E2E_BASE_URL });
  expect((await stranger.get(`/api/messages/medias/${id}`)).status()).toBe(401);
  expect((await stranger.get("/api/capture/messages/medias")).status()).toBe(401);
  await stranger.dispose();
});

test("sur un téléphone, en sombre : la galerie tient dans l'écran", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`/messages?fil=${threadId}`);
  await moreAction(page, "Galerie");
  await expect(page.getByRole("dialog", { name: "Galerie" }).getByRole("listitem")).toHaveCount(2);
  await capture("telephone-sombre");
  await expectNoA11yViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
