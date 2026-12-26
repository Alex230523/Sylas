import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { receiveThreads } from "@/domains/messages/bridge";
import {
  claimPendingSends,
  deleteMessageDraft,
  getMessageDraft,
  listMessageSends,
  queueMessageSend,
  recordSendResults,
  retryMessageSend,
  saveMessageDraft,
  sendCapability,
  settleMessageSend,
  verifyMessageSend,
  withdrawMessageSend,
} from "@/domains/messages/compose";
import { attachOutFile, detachOutFile, draftFile, OUT_FILE_MAX, purgeOutFiles, readOutFile } from "@/domains/messages/outgoing-files";
import { relayReportInput, reportRelay } from "@/domains/messages/relay";
import { listThreads, relayBatchInput } from "@/domains/messages/threads";
import { createCaptureToken } from "@/domains/tasks/capture";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Une photo ou un fichier dans une réponse (Communication V7, MSG9, 18B), contre une vraie base et une relève fictive :
 * une pièce par brouillon et par conversation, chiffrée ; jamais confiée à une relève qui ne sait pas l'envoyer ; rendue
 * une fois ; effacée dès l'envoi confirmé ; dans le doute, aucun nouvel essai sans preuve ou sans Alex.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("photo fictive des gilets")]);
let tokenId = "";
let threadId = "";
let key = "";
let otherKey = "";
let counter = 0;

const batch = (items: { id: string; text?: string; media?: object[]; outgoing?: boolean }[], chat = "fil-f", title = "Lou Fictive") =>
  relayBatchInput.parse({
    version: 2,
    platform: "WhatsApp",
    account: "compte-fichiers",
    backfill: false,
    chats: [{ id: chat, title, type: "single" }],
    items: items.map((i) => ({
      chat,
      id: i.id,
      outgoing: i.outgoing ?? true,
      sender: i.outgoing === false ? title : "Alex",
      timestamp: new Date().toISOString(),
      sortKey: String(5000 + ++counter),
      text: i.text ?? "",
      ...(i.media ? { media: i.media } : {}),
    })),
  });
const receive = (...args: Parameters<typeof batch>) => receiveThreads(db.pool, keyring, batch(...args), owner);
const report = async (files: boolean) => {
  await db.pool.query(`UPDATE capture_tokens SET last_used_at = now() WHERE id = $1`, [tokenId]);
  await reportRelay(
    db.pool,
    tokenId,
    relayReportInput.parse({
      status: {
        version: files ? "2.3" : "2.2",
        accounts: [
          { platform: "WhatsApp", state: "ok", checked: new Date().toISOString(), added: 0, send: true, ...(files ? { files } : {}) },
        ],
      },
    }),
    owner,
  );
};
const attach = (name = "gilets.jpg", conversationKey = key, bytes = JPEG) =>
  attachOutFile(db.pool, keyring, { conversationKey, file: { name, bytes } }, owner);
const queue = (fileId: string | null, text = "") =>
  queueMessageSend(db.pool, keyring, { conversationKey: key, clientToken: randomUUID(), text, fileId }, owner);
const state = async (id: string) => (await listMessageSends(db.pool, keyring, threadId)).find((s) => s.id === id);
const kept = async (id: string) =>
  (await db.pool.query<{ kept: boolean }>(`SELECT content IS NOT NULL AS kept FROM message_out_files WHERE id = $1`, [id])).rows[0]?.kept;

beforeAll(async () => {
  db = await createTestDatabase("messages_envoi_fichiers");
  await receive([{ id: "f0", text: "Tu as la photo ?", outgoing: false }]);
  await receive([{ id: "s0", text: "Autre fil", outgoing: false }], "fil-s", "Sam Fictif");
  const { threads } = await listThreads(db.pool, keyring, { includeExcluded: true });
  threadId = threads.find((t) => t.title === "Lou Fictive")!.id;
  key = `thread/${threadId}`;
  otherKey = `thread/${threads.find((t) => t.title === "Sam Fictif")!.id}`;
  tokenId = (await createCaptureToken(db.pool, { label: "Mac fictif", scope: "messages" }, owner)).record.id;
});
beforeEach(async () => {
  await db.pool.query(`DELETE FROM message_sends`);
  await db.pool.query(`DELETE FROM message_out_files`);
  await db.pool.query(`DELETE FROM message_drafts`);
  await db.pool.query(`DELETE FROM message_entries WHERE direction = 'out'`);
  await report(true);
});
afterAll(async () => {
  await db?.drop();
});

describe("Une pièce dans le brouillon", () => {
  it("chiffrée, propre à sa conversation, une seule à la fois, retirée avec le brouillon", async () => {
    const first = await attach("secret-gilets.jpg");
    expect(first).toMatchObject({ name: "secret-gilets.jpg", mime: "image/jpeg", size: JPEG.length, kept: true });
    const raw = (await db.pool.query<{ content: Buffer; name_encrypted: string }>(`SELECT content, name_encrypted FROM message_out_files`))
      .rows[0]!;
    expect(raw.content.includes("photo fictive")).toBe(false);
    expect(raw.name_encrypted).not.toContain("gilets");
    expect((await readOutFile(db.pool, keyring, { fileId: first.id }))!.bytes.equals(JPEG)).toBe(true);

    const second = await attach("autre.jpg");
    expect(await draftFile(db.pool, keyring, threadId, "")).toMatchObject({ id: second.id });
    expect(await draftFile(db.pool, keyring, otherKey.slice(7), "")).toBeNull();
    expect((await db.pool.query(`SELECT 1 FROM message_out_files`)).rowCount).toBe(1);
    // Vider le texte ne jette pas la pièce ; supprimer le brouillon, si.
    await saveMessageDraft(db.pool, keyring, { conversationKey: key, text: "" }, owner);
    expect(await draftFile(db.pool, keyring, threadId, "")).not.toBeNull();
    expect(await deleteMessageDraft(db.pool, { conversationKey: key }, owner)).toEqual({ deleted: true });
    expect(await draftFile(db.pool, keyring, threadId, "")).toBeNull();
  });

  it("refuse un fichier vide, trop lourd, une conversation en lecture seule ; une IA ne joint rien", async () => {
    await expect(attach("vide", key, Buffer.alloc(0))).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(attach("lourd", key, Buffer.alloc(OUT_FILE_MAX + 1))).rejects.toMatchObject({ code: "TOO_LARGE" });
    await expect(attach("x", "slack/dm:D1:1.2")).rejects.toThrow();
    await db.pool.query(`UPDATE message_threads SET excluded_at = now() WHERE id = $1`, [threadId]);
    await expect(attach()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await db.pool.query(`UPDATE message_threads SET excluded_at = NULL WHERE id = $1`, [threadId]);
    for (const [name, input] of [
      ["messages.draft.attach", { conversationKey: key, file: { name: "x", bytes: JPEG } }],
      ["messages.send.settle", { id: randomUUID(), sent: true }],
    ] as const)
      await expect(
        runAction(db.pool, { kind: "agent", agentId: "assistant" }, name, input, {}, { keyring: () => keyring }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("le ménage efface une pièce oubliée, jamais celle d'un envoi qui attend encore", async () => {
    const waiting = await attach();
    await queue(waiting.id);
    const forgotten = await attach();
    await db.pool.query(`UPDATE message_out_files SET created_at = now() - interval '8 days'`);
    expect(await purgeOutFiles(db.pool)).toBe(1);
    expect(await kept(waiting.id)).toBe(true);
    expect(await kept(forgotten.id)).toBeUndefined();
  });
});

describe("L'envoi d'une pièce", () => {
  it("part sans texte, une fois ; octets donnés à la relève seulement pendant l'envoi ; effacés une fois confirmé", async () => {
    const file = await attach();
    const token = randomUUID();
    const input = { conversationKey: key, clientToken: token, text: "", fileId: file.id };
    const sent = await queueMessageSend(db.pool, keyring, input, owner);
    expect(await queueMessageSend(db.pool, keyring, input, owner)).toMatchObject({ duplicate: true, send: { id: sent.send.id } });
    expect(await draftFile(db.pool, keyring, threadId, "")).toBeNull();
    expect(await detachOutFile(db.pool, { id: file.id }, owner)).toEqual({ removed: false });
    expect(await readOutFile(db.pool, keyring, { claimedSendId: sent.send.id })).toBeNull();

    const claimed = await claimPendingSends(db.pool, keyring);
    expect(claimed).toEqual([
      {
        id: sent.send.id,
        platform: "WhatsApp",
        chat: "fil-f",
        text: "",
        file: { name: "gilets.jpg", size: JPEG.length, mime: "image/jpeg" },
      },
    ]);
    expect(await claimPendingSends(db.pool, keyring)).toEqual([]);
    expect((await readOutFile(db.pool, keyring, { claimedSendId: sent.send.id }))!.bytes.equals(JPEG)).toBe(true);
    await recordSendResults(db.pool, keyring, { results: [{ id: sent.send.id, outcome: "sent", nativeId: "f1" }] }, owner);
    expect(await kept(file.id)).toBe(false);
    expect(await readOutFile(db.pool, keyring, { claimedSendId: sent.send.id })).toBeNull();
    // La messagerie a recompressé la photo : l'identifiant natif suffit à relier la bulle.
    await receive([{ id: "f1", media: [{ type: "image", size: 12 }] }]);
    expect(await state(sent.send.id)).toMatchObject({ status: "sent", entryId: expect.any(String), file: { name: "gilets.jpg" } });

    const audit = await db.pool.query(`SELECT details FROM audit_log WHERE action = 'messages.send_queued'`);
    const events = await db.pool.query(`SELECT payload FROM events WHERE type LIKE 'messages.%'`);
    expect(JSON.stringify([audit.rows, events.rows])).not.toContain("gilets");
  });

  it("une pièce d'une autre conversation, ou remplacée entre-temps, ne part pas ; le brouillon reste", async () => {
    const other = await attach("autre.jpg", otherKey);
    await expect(queue(other.id, "Coucou")).rejects.toMatchObject({ code: "CONFLICT" });
    const old = await attach();
    await attach("nouvelle.jpg");
    await expect(queue(old.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await db.pool.query(`SELECT 1 FROM message_sends`)).rowCount).toBe(0);
    await expect(queue(null, "  ")).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("une relève plus ancienne ne reçoit jamais un envoi avec fichier, mais prend les textes", async () => {
    const file = await attach();
    const withFile = await queue(file.id, "La voilà");
    await report(false);
    expect(await sendCapability(db.pool, key)).toMatchObject({ available: true, files: false });
    const textOnly = await queue(null, "Tu l'as reçue ?");
    expect((await claimPendingSends(db.pool, keyring)).map((s) => s.id)).toEqual([textOnly.send.id]);
    expect(await state(withFile.send.id)).toMatchObject({ status: "pending" });
    const again = await attach("encore.jpg");
    await expect(queue(again.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await report(true);
    expect((await claimPendingSends(db.pool, keyring)).map((s) => s.id)).toEqual([withFile.send.id]);
  });

  it("échec : la raison est gardée ; réessayer garde la pièce ; reprendre la rend au brouillon sans en écraser une autre", async () => {
    const file = await attach();
    const { send } = await queue(file.id);
    await claimPendingSends(db.pool, keyring);
    await recordSendResults(db.pool, keyring, { results: [{ id: send.id, outcome: "failed", error: "trop_lourd" }] }, owner);
    expect(await state(send.id)).toMatchObject({ status: "failed", error: "trop_lourd" });
    expect(await retryMessageSend(db.pool, keyring, { id: send.id }, owner)).toMatchObject({ status: "pending" });
    const other = await attach("autre.jpg");
    await expect(withdrawMessageSend(db.pool, keyring, { id: send.id }, owner)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await state(send.id)).toMatchObject({ status: "pending" });
    await detachOutFile(db.pool, { id: other.id }, owner);
    await withdrawMessageSend(db.pool, keyring, { id: send.id }, owner);
    expect(await draftFile(db.pool, keyring, threadId, "")).toMatchObject({ id: file.id, kept: true });
    // Sans texte, aucun brouillon écrit vide n'est créé.
    expect(await getMessageDraft(db.pool, keyring, { conversationKey: key })).toBeNull();

    const expired = await queue(file.id);
    await claimPendingSends(db.pool, keyring);
    await recordSendResults(db.pool, keyring, { results: [{ id: expired.send.id, outcome: "failed", error: "refuse" }] }, owner);
    await db.pool.query(`UPDATE message_out_files SET created_at = now() - interval '8 days'`);
    await purgeOutFiles(db.pool);
    await expect(retryMessageSend(db.pool, keyring, { id: expired.send.id }, owner)).rejects.toThrow(/n'est plus gardé/);
  });
});

describe("Issue incertaine d'une pièce", () => {
  const uncertain = async (text = "") => {
    const file = await attach();
    const { send } = await queue(file.id, text);
    await claimPendingSends(db.pool, keyring);
    await recordSendResults(db.pool, keyring, { results: [{ id: send.id, outcome: "uncertain" }] }, owner);
    return { id: send.id, fileId: file.id };
  };

  it("un historique pas encore relu ne prouve rien : pas d'échec, donc pas de doublon", async () => {
    const { id } = await uncertain();
    await expect(verifyMessageSend(db.pool, keyring, { id }, owner)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await state(id)).toMatchObject({ status: "uncertain" });
    await report(true);
    expect(await verifyMessageSend(db.pool, keyring, { id }, owner)).toMatchObject({ status: "failed" });
  });

  it("même taille : l'écho confirme seul ; ni un texte vide, ni une autre photo ne le font", async () => {
    const { id, fileId } = await uncertain();
    await receive([{ id: "autre-photo", media: [{ type: "image", size: 77 }] }]);
    await receive([{ id: "un-vocal", media: [{ type: "audio", size: JPEG.length + 1 }] }]);
    expect(await state(id)).toMatchObject({ status: "uncertain" });
    await receive([{ id: "la-photo", media: [{ type: "image", size: JPEG.length }] }]);
    expect(await state(id)).toMatchObject({ status: "sent", entryId: expect.any(String) });
    expect(await kept(fileId)).toBe(false);
  });

  it("une photo ressemblante : SYLAS demande à Alex, et ne tranche pas à sa place", async () => {
    for (const sent of [true, false]) {
      const { id, fileId } = await uncertain();
      await expect(settleMessageSend(db.pool, keyring, { id, sent }, owner)).rejects.toMatchObject({ code: "CONFLICT" });
      await receive([{ id: `recompressee-${sent}`, media: [{ type: "image", size: 640 }] }]);
      expect(await verifyMessageSend(db.pool, keyring, { id }, owner)).toMatchObject({ status: "uncertain", error: "a_confirmer" });
      await expect(retryMessageSend(db.pool, keyring, { id }, owner)).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await settleMessageSend(db.pool, keyring, { id, sent }, owner)).toMatchObject({ status: sent ? "sent" : "failed" });
      expect(await kept(fileId)).toBe(!sent);
      await db.pool.query(`DELETE FROM message_sends`);
      await db.pool.query(`DELETE FROM message_entries WHERE direction = 'out'`);
    }
  });
});
