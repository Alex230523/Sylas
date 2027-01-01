import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { runAction } from "@/actions/run";
import { receiveThreads } from "@/domains/messages/bridge";
import { listThreads, relayBatchInput, setThreadPrivate } from "@/domains/messages/threads";
import { threadsNeedingReply } from "@/domains/messages/attention";
import { buildRecap, filterRecap, markRecapRead, markRecapSeen } from "@/domains/messages/recap";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Le résumé « Derniers messages reçus » (Communication V7, étape 05D, MSG6), contre une vraie base et une relève
 * fictive : repère de dernière consultation, lot figé, heure d'arrivée plutôt que d'envoi, import d'historique
 * écarté, fil privé jamais résumé, une carte par fil, « répondu ensuite », marquage limité au lot.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
const agent = { kind: "agent", agentId: "assistant" } as const;
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

type Item = { chat: string; id: string; outgoing?: boolean; sent: string; text?: string };
const send = (items: Item[], chats: { id: string; type: "single" | "group"; title: string }[] = []) =>
  receiveThreads(
    db.pool,
    keyring,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-resume",
      chats,
      items: items.map((i, n) => ({
        chat: i.chat,
        id: i.id,
        outgoing: i.outgoing ?? false,
        sender: i.outgoing ? "Alex" : i.chat === "salle" ? (n % 2 ? "Noa Fictive" : "Lou Fictive") : "Sam Fictif",
        timestamp: i.sent,
        sortKey: String(Date.parse(i.sent)),
        text: i.text ?? `Message fictif ${i.id}`,
      })),
    }),
    owner,
  );

beforeAll(async () => {
  db = await createTestDatabase("messages_resume");
  // Le groupe de la salle : six messages, 10 h proposé puis corrigé à 11 h, confirmation demandée.
  await send(
    [
      { chat: "salle", id: "s1", sent: minutesAgo(60), text: "On propose 10 h pour la salle." },
      { chat: "salle", id: "s2", sent: minutesAgo(55), text: "Plutôt 11 h, la salle est prise avant." },
      { chat: "salle", id: "s3", sent: minutesAgo(50), text: "Ok pour 11 h." },
      { chat: "salle", id: "s4", sent: minutesAgo(45), text: "Je réserve." },
      { chat: "salle", id: "s5", sent: minutesAgo(40), text: "Réservé à 11 h." },
      { chat: "salle", id: "s6", sent: minutesAgo(35), text: "Alex, tu confirmes avant vendredi ?" },
      { chat: "sam", id: "m1", sent: minutesAgo(30) },
      { chat: "sam", id: "m2", sent: minutesAgo(20), outgoing: true },
    ],
    [
      { id: "salle", type: "group", title: "Salle du tournoi" },
      { id: "sam", type: "single", title: "Sam Fictif" },
    ],
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("Résumé des derniers messages reçus (MSG6)", () => {
  it("premier accès : les dernières 24 heures, signalé ; une carte par fil, ce qui attend Alex d'abord", async () => {
    const recap = await buildRecap(db.pool, keyring, { period: "depuis" });
    expect(recap).toMatchObject({ firstVisit: true, period: "24h", conversations: 2, incoming: 7, awaitingReply: 1 });
    expect(recap.cards.map((c) => [c.title, c.incoming, c.answered])).toEqual([
      ["Salle du tournoi", 6, false],
      ["Sam Fictif", 1, true],
    ]);
    const salle = recap.cards[0]!;
    expect(salle.authors.sort()).toEqual(["Lou Fictive", "Noa Fictive"]);
    expect(salle.excerpts.map((x) => x.text)).toContain("Plutôt 11 h, la salle est prise avant.");
    expect(filterRecap(recap.cards, "a-repondre").map((c) => c.title)).toEqual(["Salle du tournoi"]);
  });

  it("le repère avance après une consultation, ne recule jamais ; le résumé précédent reste consultable", async () => {
    const first = await buildRecap(db.pool, keyring, { period: "depuis" });
    expect(await markRecapSeen(db.pool, { until: first.until }, owner)).toEqual({ moved: true });
    expect(await markRecapSeen(db.pool, { until: new Date(first.until.getTime() - 60_000) }, owner)).toEqual({ moved: false });
    const empty = await buildRecap(db.pool, keyring, { period: "depuis" });
    expect(empty).toMatchObject({ firstVisit: false, conversations: 0 });
    // Un nouveau message, puis une seconde consultation : le précédent devient revisitable.
    await send([{ chat: "sam", id: "m3", sent: minutesAgo(1) }]);
    const next = await buildRecap(db.pool, keyring, { period: "depuis" });
    expect(next.cards.map((c) => c.title)).toEqual(["Sam Fictif"]);
    await markRecapSeen(db.pool, { until: next.until }, owner);
    const previous = await buildRecap(db.pool, keyring, { period: "precedent" });
    expect(previous.cards.map((c) => c.title)).toEqual(["Sam Fictif"]);
  });

  it("un message livré tard après une panne est une nouveauté ; un import d'historique ne l'est pas", async () => {
    await send([
      { chat: "sam", id: "tardif", sent: minutesAgo(60 * 30) },
      { chat: "sam", id: "historique", sent: minutesAgo(60 * 24 * 400) },
    ]);
    const recap = await buildRecap(db.pool, keyring, { period: "depuis" });
    const sam = recap.cards.find((c) => c.title === "Sam Fictif")!;
    expect(sam.excerpts.map((x) => x.text)).toEqual(["Message fictif tardif"]);
  });

  it("le résumé ne marque rien lu ; la commande ne marque que le lot présenté, jamais un message arrivé depuis", async () => {
    const recap = await buildRecap(db.pool, keyring, { period: "7j" });
    const before = (await listThreads(db.pool, keyring, {})).threads.find((t) => t.title === "Salle du tournoi")!;
    expect(before.unread).toBe(6);
    const lot = recap.cards.find((c) => c.title === "Salle du tournoi")!.entryIds;
    await send([{ chat: "salle", id: "s7", sent: minutesAgo(0) }]);
    expect(await markRecapRead(db.pool, { entryIds: lot }, owner)).toMatchObject({ conversations: 1, unreadLeft: 1 });
    await expect(runAction(db.pool, agent, "messages.recap.read", { entryIds: lot })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("une carte dit si tout son lot est lu : c'est ce qui la retire de l'écran après « Lu »", async () => {
    const card = async () => (await buildRecap(db.pool, keyring, { period: "7j" })).cards.find((c) => c.title === "Salle du tournoi")!;
    // Un message est arrivé après le lot marqué lu au-dessus : la conversation reste dans le résumé.
    expect((await card()).read).toBe(false);
    await markRecapRead(db.pool, { entryIds: (await card()).entryIds }, owner);
    expect((await card()).read).toBe(true);
  });

  it("une conversation en sourdine n'entre plus dans le résumé ni dans « à répondre », et ne compte plus ; elle en ressort", async () => {
    const noe = (await listThreads(db.pool, keyring, {})).threads.find((t) => t.kind === "direct")!;
    await send([{ chat: "sam", id: "sam-sourdine", sent: minutesAgo(0) }]);
    const titles = async () => (await buildRecap(db.pool, keyring, { period: "7j" })).cards.map((c) => c.title);
    const waiting = async () => (await threadsNeedingReply(db.pool, keyring)).map((t) => t.id);
    expect(await titles()).toContain(noe.title);
    expect(await waiting()).toContain(noe.id);
    expect(await runAction(db.pool, { kind: "owner" }, "messages.thread.flag", { threadId: noe.id, flag: "muted", value: true })).toEqual({
      muted: true,
    });
    expect((await listThreads(db.pool, keyring, {})).threads.find((t) => t.id === noe.id)!.muted).toBe(true);
    expect(await titles()).not.toContain(noe.title);
    expect(await waiting()).not.toContain(noe.id);
    // L'événement dit le réglage, jamais la conversation.
    const event = (
      await db.pool.query<{ payload: unknown }>(
        "SELECT payload FROM events WHERE type = 'messages.thread_settings_changed' ORDER BY occurred_at DESC LIMIT 1",
      )
    ).rows[0]!;
    expect(event.payload).toEqual({ setting: "muted", value: true });
    await runAction(db.pool, { kind: "owner" }, "messages.thread.flag", { threadId: noe.id, flag: "muted", value: false });
    expect(await titles()).toContain(noe.title);
  });

  it("une conversation en mode privé n'entre jamais dans le résumé", async () => {
    const salle = (await listThreads(db.pool, keyring, {})).threads.find((t) => t.title === "Salle du tournoi")!;
    await setThreadPrivate(db.pool, { id: salle.id, value: true }, owner);
    const recap = await buildRecap(db.pool, keyring, { period: "7j" });
    expect(recap.cards.map((c) => c.title)).not.toContain("Salle du tournoi");
  });
});
