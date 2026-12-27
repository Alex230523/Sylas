import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { runAction } from "@/actions/run";
import { receiveThreads } from "@/domains/messages/bridge";
import { listThreads, relayBatchInput } from "@/domains/messages/threads";
import {
  claimPendingSends,
  getMessageDraft,
  listMessageSends,
  queueMessageSend,
  recordSendResults,
  retryMessageSend,
  saveMessageDraft,
  sendCapability,
  verifyMessageSend,
  withdrawMessageSend,
} from "@/domains/messages/compose";
import { relayReportInput, reportRelay } from "@/domains/messages/relay";
import { createCaptureToken } from "@/domains/tasks/capture";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Réponse dans Messages (Communication V7, MSG9) contre une vraie base et une relève fictive : brouillon par
 * conversation et sous-fil, chiffré, à révision ; envoi seulement là où la relève déclare l'envoi testé ; un jeton,
 * un envoi ; l'agent prend une fois ; issue incertaine vérifiée dans l'historique ; écho qui confirme l'envoi.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
let tokenId = "";
let threadKey = "";
let otherKey = "";
let threadId = "";
const at = (minute: number) => new Date(Date.UTC(2026, 0, 3, 9, minute)).toISOString();

const batch = (
  items: { chat: string; id: string; outgoing?: boolean; minute: number; text: string }[],
  chats: { id: string; title: string }[] = [],
) =>
  relayBatchInput.parse({
    version: 2,
    platform: "WhatsApp",
    account: "compte-reponse",
    backfill: false,
    chats: chats.map((c) => ({ ...c, type: "single" })),
    items: items.map((i) => ({
      chat: i.chat,
      id: i.id,
      outgoing: i.outgoing ?? false,
      sender: i.outgoing ? "Alex" : "Lou Fictive",
      timestamp: at(i.minute),
      sortKey: String(1000 + i.minute),
      text: i.text,
    })),
  });

const report = (send?: boolean) =>
  relayReportInput.parse({
    status: {
      version: "2.1",
      accounts: [
        { platform: "WhatsApp", state: "ok", checked: new Date().toISOString(), added: 0, ...(send === undefined ? {} : { send }) },
      ],
    },
  });

beforeAll(async () => {
  db = await createTestDatabase("messages_reponse");
  await receiveThreads(
    db.pool,
    keyring,
    batch(
      [
        { chat: "fil-r", id: "r1", minute: 1, text: "On se voit samedi ?" },
        { chat: "fil-autre", id: "o1", minute: 2, text: "Autre conversation" },
      ],
      [
        { id: "fil-r", title: "Lou Fictive" },
        { id: "fil-autre", title: "Sam Fictif" },
      ],
    ),
    owner,
  );
  const threads = (await listThreads(db.pool, keyring, { includeExcluded: true })).threads;
  threadId = threads.find((t) => t.title === "Lou Fictive")!.id;
  threadKey = `thread/${threadId}`;
  otherKey = `thread/${threads.find((t) => t.title === "Sam Fictif")!.id}`;
  tokenId = (await createCaptureToken(db.pool, { label: "Mac fictif", scope: "messages" }, owner)).record.id;
  await db.pool.query(`UPDATE capture_tokens SET last_used_at = now() WHERE id = $1`, [tokenId]);
});
afterAll(async () => {
  await db?.drop();
});

describe("Brouillon (MSG9)", () => {
  it("gardé par conversation et sous-fil, chiffré, jamais déplacé ; révision ; vide : supprimé", async () => {
    const saved = await saveMessageDraft(db.pool, keyring, { conversationKey: threadKey, text: "Oui, samedi 14 h." }, owner);
    expect(saved).toEqual({ revision: 1, deleted: false });
    expect(await getMessageDraft(db.pool, keyring, { conversationKey: otherKey })).toBeNull();
    expect(await getMessageDraft(db.pool, keyring, { conversationKey: threadKey, subThread: "sous-fil-1" })).toBeNull();
    const stored = await db.pool.query<{ content_encrypted: string }>(`SELECT content_encrypted FROM message_drafts`);
    expect(stored.rows[0]!.content_encrypted).not.toContain("samedi");
    await expect(
      saveMessageDraft(db.pool, keyring, { conversationKey: threadKey, text: "Autre fenêtre", revision: 0 }, owner),
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const entry = (await db.pool.query<{ id: string }>(`SELECT id FROM message_entries WHERE thread_id = $1`, [threadId])).rows[0]!.id;
    await saveMessageDraft(
      db.pool,
      keyring,
      { conversationKey: threadKey, text: "Oui, samedi 14 h !", replyToEntry: entry, revision: 1 },
      owner,
    );
    expect(await getMessageDraft(db.pool, keyring, { conversationKey: threadKey })).toMatchObject({
      text: "Oui, samedi 14 h !",
      revision: 2,
      replyTo: { entryId: entry, author: "Lou Fictive", excerpt: "On se voit samedi ?" },
    });
    const other = (await db.pool.query<{ id: string }>(`SELECT id FROM message_entries WHERE thread_id <> $1`, [threadId])).rows[0]!.id;
    await expect(
      saveMessageDraft(db.pool, keyring, { conversationKey: threadKey, text: "x", replyToEntry: other, revision: 2 }, owner),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(await saveMessageDraft(db.pool, keyring, { conversationKey: otherKey, text: "   " }, owner)).toEqual({
      revision: 0,
      deleted: true,
    });
  });
});

describe("Envoi (MSG9)", () => {
  it("sans relève qui déclare l'envoi testé : pas d'envoi, la raison est dite ; Slack et extraits : lecture seule", async () => {
    await reportRelay(db.pool, tokenId, report(), owner);
    expect(await sendCapability(db.pool, threadKey)).toMatchObject({
      available: false,
      platform: "WhatsApp",
      reason: expect.stringMatching(/pas encore testé/),
    });
    expect((await sendCapability(db.pool, "slack/dm:D1:1.2")).reason).toMatch(/lecture seulement/);
    await expect(
      queueMessageSend(db.pool, keyring, { conversationKey: threadKey, clientToken: randomUUID(), text: "Oui" }, owner),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await reportRelay(db.pool, tokenId, report(true), owner);
    expect(await sendCapability(db.pool, threadKey)).toMatchObject({ available: true, group: false });
    // La relève qui ne répond plus : l'envoi n'est plus proposé.
    await db.pool.query(`UPDATE capture_tokens SET last_used_at = now() - interval '2 hours' WHERE id = $1`, [tokenId]);
    expect((await sendCapability(db.pool, threadKey)).reason).toMatch(/ne répond pas/);
    await db.pool.query(`UPDATE capture_tokens SET last_used_at = now() WHERE id = $1`, [tokenId]);
  });

  it("un jeton, un envoi ; le brouillon vidé ; un agent ne peut pas envoyer ; l'agent du Mac prend une seule fois ; l'écho confirme", async () => {
    const token = randomUUID();
    const first = await queueMessageSend(
      db.pool,
      keyring,
      { conversationKey: threadKey, clientToken: token, text: "  Oui, samedi 14 h !  " },
      owner,
    );
    const again = await queueMessageSend(
      db.pool,
      keyring,
      { conversationKey: threadKey, clientToken: token, text: "Oui, samedi 14 h !" },
      owner,
    );
    expect(first.duplicate).toBe(false);
    expect(again).toMatchObject({ duplicate: true, send: { id: first.send.id, status: "pending", text: "Oui, samedi 14 h !" } });
    expect(await getMessageDraft(db.pool, keyring, { conversationKey: threadKey })).toBeNull();
    await expect(
      runAction(
        db.pool,
        { kind: "agent", agentId: "assistant" },
        "messages.send",
        { conversationKey: threadKey, clientToken: randomUUID(), text: "x" },
        {},
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const audit = await db.pool.query(`SELECT details FROM audit_log WHERE action = 'messages.send_queued'`);
    expect(JSON.stringify(audit.rows)).not.toContain("samedi");

    const claimed = await claimPendingSends(db.pool, keyring);
    expect(claimed).toEqual([{ id: first.send.id, platform: "WhatsApp", chat: "fil-r", text: "Oui, samedi 14 h !" }]);
    expect(await claimPendingSends(db.pool, keyring)).toEqual([]);
    await recordSendResults(db.pool, keyring, { results: [{ id: first.send.id, outcome: "sent", nativeId: "r2" }] }, owner);
    expect((await listMessageSends(db.pool, keyring, threadId))[0]).toMatchObject({ status: "sent", entryId: null });
    // L'écho arrive par la relève : la bulle locale le rejoint.
    await receiveThreads(
      db.pool,
      keyring,
      batch([{ chat: "fil-r", id: "r2", minute: 5, outgoing: true, text: "Oui, samedi 14 h !" }]),
      owner,
    );
    const echo = (
      await db.pool.query<{ id: string }>(`SELECT id FROM message_entries WHERE thread_id = $1 AND direction = 'out'`, [threadId])
    ).rows[0]!.id;
    expect((await listMessageSends(db.pool, keyring, threadId))[0]).toMatchObject({ status: "sent", entryId: echo });
  });

  it("issue incertaine : vérifiée dans l'historique avant tout nouvel essai ; échec : réessayer ou remettre dans le brouillon", async () => {
    const lost = await queueMessageSend(
      db.pool,
      keyring,
      { conversationKey: threadKey, clientToken: randomUUID(), text: "Je prends le ballon." },
      owner,
    );
    await claimPendingSends(db.pool, keyring);
    await recordSendResults(db.pool, keyring, { results: [{ id: lost.send.id, outcome: "uncertain" }] }, owner);
    await expect(retryMessageSend(db.pool, keyring, { id: lost.send.id }, owner)).rejects.toMatchObject({ code: "CONFLICT" });
    // La relève n'est pas repassée depuis : son historique ne prouve rien encore.
    await expect(verifyMessageSend(db.pool, keyring, { id: lost.send.id }, owner)).rejects.toMatchObject({ code: "CONFLICT" });
    await reportRelay(db.pool, tokenId, report(true), owner);
    // Relu, et rien dans l'historique : échec, le nouvel essai devient possible.
    expect(await verifyMessageSend(db.pool, keyring, { id: lost.send.id }, owner)).toMatchObject({ status: "failed" });
    expect(await retryMessageSend(db.pool, keyring, { id: lost.send.id }, owner)).toMatchObject({ status: "pending" });
    await claimPendingSends(db.pool, keyring);
    // Pris puis silence : au-delà du délai, « à vérifier » ; le message est bien dans l'historique : envoyé.
    await db.pool.query(`UPDATE message_sends SET claimed_at = now() - interval '20 minutes' WHERE id = $1`, [lost.send.id]);
    expect((await listMessageSends(db.pool, keyring, threadId)).find((s) => s.id === lost.send.id)).toMatchObject({ status: "uncertain" });
    await receiveThreads(
      db.pool,
      keyring,
      batch([{ chat: "fil-r", id: "r3", minute: 7, outgoing: true, text: "Je prends le ballon." }]),
      owner,
    );
    expect((await listMessageSends(db.pool, keyring, threadId)).find((s) => s.id === lost.send.id)).toMatchObject({ status: "sent" });

    const refused = await queueMessageSend(
      db.pool,
      keyring,
      { conversationKey: threadKey, clientToken: randomUUID(), text: "Merci !" },
      owner,
    );
    await claimPendingSends(db.pool, keyring);
    await recordSendResults(db.pool, keyring, { results: [{ id: refused.send.id, outcome: "failed", error: "refuse" }] }, owner);
    await saveMessageDraft(db.pool, keyring, { conversationKey: threadKey, text: "Et à bientôt." }, owner);
    await withdrawMessageSend(db.pool, keyring, { id: refused.send.id }, owner);
    expect((await getMessageDraft(db.pool, keyring, { conversationKey: threadKey }))?.text).toBe("Merci !\n\nEt à bientôt.");
  });

  it("le jeton de capture de tâches ne prend pas d'envois ; une conversation exclue ne part plus", async () => {
    const capture = (await createCaptureToken(db.pool, { label: "Raccourci", scope: "capture" }, owner)).record.id;
    await expect(
      runAction(db.pool, { kind: "token", scope: "capture", tokenId: capture }, "messages.sends.claim", {}, {}),
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await db.pool.query(`UPDATE message_threads SET excluded_at = now() WHERE id = $1`, [threadId]);
    expect((await sendCapability(db.pool, threadKey)).reason).toMatch(/exclue/);
    await db.pool.query(`UPDATE message_threads SET excluded_at = NULL WHERE id = $1`, [threadId]);
  });
});
