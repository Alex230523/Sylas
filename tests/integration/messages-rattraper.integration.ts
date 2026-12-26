import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { markDecision } from "@/domains/engagements/decisions";
import { receiveThreads } from "@/domains/messages/bridge";
import { catchUp } from "@/domains/messages/catch-up";
import { buildRecap, markRecapRead } from "@/domains/messages/recap";
import { setThreadRead } from "@/domains/messages/reading";
import { listThreads, relayBatchInput, setThreadPrivate } from "@/domains/messages/threads";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * « Rattraper cette conversation » (Communication V7, MSG6, étape 17A), vraie base et relève fictive : périodes, contexte
 * d'avant la période, demande réglée par une réponse, message supprimé ou conversation privée écartés, lecture intacte.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
// Un mercredi, à 15 h à Bruxelles.
const NOW = new Date("2026-03-04T14:00:00Z");
let threadId = "";
let sequence = 0;

type Item = {
  id: string;
  hoursAgo: number;
  who?: "Lou Fictive" | "Noa Fictif" | "moi";
  text?: string;
  replyTo?: string;
  deleted?: boolean;
  media?: object[];
};
const send = (items: Item[]) =>
  receiveThreads(
    db.pool,
    keyring,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-rattraper",
      chats: [{ id: "salle", type: "group", title: "Salle du tournoi" }],
      items: items.map((i) => ({
        chat: "salle",
        id: i.id,
        outgoing: i.who === "moi",
        sender: i.who === "moi" ? "Alex" : (i.who ?? "Lou Fictive"),
        timestamp: new Date(NOW.getTime() - i.hoursAgo * 3_600_000).toISOString(),
        sortKey: String(1_000_000 + ++sequence),
        text: i.text ?? "",
        ...(i.replyTo && { replyTo: i.replyTo }),
        ...(i.deleted && { deleted: true }),
        ...(i.media && { media: i.media, kind: "media" }),
      })),
    }),
    owner,
  );
const read = (input: Parameters<typeof catchUp>[3]) => catchUp(db.pool, keyring, threadId, input, NOW);
const idOf = async (text: string) => {
  const all = await read({ since: "lecture" });
  return [...all.points.demands, ...all.points.decisions, ...all.points.changes].find((p) => p.text === text)!.entryId;
};
const readKey = async () =>
  (await db.pool.query<{ k: string | null }>("SELECT read_sort_key AS k FROM message_threads WHERE id = $1", [threadId])).rows[0]!.k;

beforeAll(async () => {
  db = await createTestDatabase("messages_rattraper");
  await send([
    { id: "a1", hoursAgo: 24 * 40, text: "Qui apporte le café ?" },
    { id: "a2", hoursAgo: 50, text: "On propose 10 h pour la salle." },
    { id: "a3", hoursAgo: 49, who: "moi", text: "Je regarde." },
    { id: "a4", hoursAgo: 26, who: "Noa Fictif", text: "Plutôt 11 h, elle est prise avant." },
    { id: "a5", hoursAgo: 25, text: "C'est décidé : on prend les maillots bleus." },
    { id: "a6", hoursAgo: 3, who: "Noa Fictif", text: "Alex, tu confirmes avant vendredi ?" },
    { id: "a7", hoursAgo: 2, media: [{ type: "audio" }] },
  ]);
  threadId = (await listThreads(db.pool, keyring, {})).threads[0]!.id;
});
afterAll(() => db?.drop());

describe("Rattraper une conversation", () => {
  it("depuis ma dernière réponse : changement compris grâce au message d'avant, décision, demande, vocal compté", async () => {
    const r = await read({ since: "reponse" });
    expect(r).toMatchObject({ hidden: false, incoming: 4, mine: 0, voices: 1, files: 0, partial: false, olderUnread: 2 });
    expect(r.authors).toEqual(["Lou Fictive", "Noa Fictif"]);
    expect(r.points.changes.map((c) => c.summary)).toEqual(["L'heure est passée de 10 h à 11 h."]);
    expect(r.points.changes[0]!.fromEntryId).not.toBeNull();
    expect(r.points.decisions.map((d) => d.text)).toEqual(["C'est décidé : on prend les maillots bleus."]);
    expect(r.points.demands).toEqual([expect.objectContaining({ to: "toi", state: "attend", date: "2026-03-06" })]);
    expect(r.unread).toHaveLength(4);
  });

  it("les autres périodes, en jours de Bruxelles", async () => {
    expect((await read({ since: "jour" })).incoming).toBe(2);
    expect((await read({ since: "semaine" })).incoming).toBe(5);
    expect(
      (await read({ since: "dates", from: "2026-01-01", to: "2026-01-31" })).points.demands.map((d) => [d.text, d.to, d.state]),
    ).toEqual([
      // Une réponse venue après la période compte, sans être sûre dans un groupe.
      ["Qui apporte le café ?", "groupe", "a-verifier"],
    ]);
    expect(await read({ since: "dates", from: "2025-01-01", to: "2025-01-02" })).toMatchObject({ incoming: 0, from: null });
    await expect(read({ since: "dates", from: "2026-02-02", to: "2026-02-01" })).rejects.toThrow();
    await expect(read({ since: "dates" })).rejects.toThrow();
  });

  it("ne marque rien lu ; « depuis ma lecture » part de l'ouverture, même si la lecture a avancé depuis", async () => {
    expect(await readKey()).toBeNull();
    await setThreadRead(db.pool, { threadId, read: true, origin: "vue" }, owner);
    const after = String(1_000_005).padStart(40, "0");
    const r = await read({ since: "lecture", after });
    expect(r).toMatchObject({ incoming: 2, unread: [], olderUnread: 0 });
  });

  it("le marquage s'arrête au lot : un message arrivé depuis reste non lu", async () => {
    await send([{ id: "b1", hoursAgo: 1, text: "Rappel : les clés sont chez Bo." }]);
    const r = await read({ since: "jour" });
    expect(r.unread).toHaveLength(1);
    await send([{ id: "b2", hoursAgo: 0.5, text: "Encore un mot." }]);
    expect(await markRecapRead(db.pool, { entryIds: r.unread }, owner)).toMatchObject({ unreadLeft: 1 });
  });

  it("une décision écartée, une demande citée en réponse ou un message supprimé changent la lecture suivante", async () => {
    await markDecision(db.pool, { entryId: await idOf("C'est décidé : on prend les maillots bleus."), state: "aucune" }, owner);
    await send([{ id: "c1", hoursAgo: 0.2, who: "moi", text: "Oui, c'est bon.", replyTo: "a6" }]);
    let r = await read({ since: "semaine" });
    expect(r.points.decisions).toEqual([]);
    expect(r.points.demands[0]!.state).toBe("repondu");
    await send([{ id: "a4", hoursAgo: 26, who: "Noa Fictif", deleted: true }]);
    r = await read({ since: "semaine" });
    expect(r.points.changes).toEqual([]);
    expect(JSON.stringify(r)).not.toContain("Plutôt 11 h");
  });

  it("mode privé : rien n'en est tiré ; une conversation inconnue est refusée", async () => {
    await setThreadPrivate(db.pool, { id: threadId, value: true }, owner);
    expect(await read({ since: "mois" })).toMatchObject({ hidden: true, incoming: 0, points: { demands: [], changes: [] } });
    await setThreadPrivate(db.pool, { id: threadId, value: false }, owner);
    await expect(catchUp(db.pool, keyring, "00000000-0000-4000-8000-000000000000", { since: "jour" })).rejects.toThrow("introuvable");
  });
});

describe("Le résumé lit la même chose", () => {
  it("une carte dit ce qui a changé et ce qui est demandé ; une réponse citée retire la demande", async () => {
    const relayNow = (items: { id: string; minutes: number; text: string; outgoing?: boolean; replyTo?: string }[]) =>
      receiveThreads(
        db.pool,
        keyring,
        relayBatchInput.parse({
          version: 2,
          platform: "Messenger",
          account: "compte-resume",
          chats: [{ id: "match", type: "group", title: "Match fictif" }],
          items: items.map(({ minutes, ...i }) => ({
            chat: "match",
            outgoing: false,
            sender: i.outgoing ? "Alex" : "Bo Fictif",
            timestamp: new Date(Date.now() - minutes * 60_000).toISOString(),
            sortKey: String(5_000_000 + ++sequence),
            ...i,
          })),
        }),
        owner,
      );
    await relayNow([
      { id: "m1", minutes: 30, text: "Match à la salle à 10 h." },
      { id: "m2", minutes: 20, text: "Match déplacé à 11 h." },
      { id: "m3", minutes: 10, text: "Alex, tu confirmes ?" },
    ]);
    const card = async () => (await buildRecap(db.pool, keyring, { period: "24h" })).cards.find((c) => c.title === "Match fictif")!;
    let c = await card();
    expect(c.changes.map((x) => x.summary)).toEqual(["L'heure est passée de 10 h à 11 h."]);
    expect(c.demands.map((d) => [d.text, d.to, d.state])).toEqual([["Alex, tu confirmes ?", "toi", "attend"]]);
    await relayNow([{ id: "m4", minutes: 5, text: "Oui.", outgoing: true, replyTo: "m3" }]);
    c = await card();
    expect(c.demands).toEqual([]);
    expect(c.changes).toHaveLength(1);
  });
});
