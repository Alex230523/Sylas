import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { runAction } from "@/actions/run";
import { receiveThreads } from "@/domains/messages/bridge";
import { fromThread, inView, navCounts } from "@/domains/messages/inbox";
import { listThreads, relayBatchInput } from "@/domains/messages/threads";
import { pendingReadMarks, recordReadMarkResults, setThreadCategories, setThreadFlag, setThreadRead } from "@/domains/messages/reading";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Lecture et classement des conversations (Communication V7, étape 05C : MSG5, MSG8), contre une vraie base et une
 * relève fictive : curseur de lecture qui ne recule pas, demande vers la source seulement quand tout le fil est lu,
 * report de la source, rattrapage d'archives qui ne crée pas de non-lus, favori, épinglage, catégories.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
const agent = { kind: "agent", agentId: "assistant" } as const;
const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 9, minute)).toISOString();

type Item = { chat: string; id: string; outgoing?: boolean; minute: number };
const batch = (
  items: Item[],
  options: { chats?: { id: string; type: "single" | "group"; title?: string; unread?: number }[]; backfill?: boolean } = {},
) =>
  relayBatchInput.parse({
    version: 2,
    platform: "WhatsApp",
    account: "compte-lecture",
    backfill: options.backfill ?? false,
    chats: options.chats ?? [],
    items: items.map((i) => ({
      chat: i.chat,
      id: i.id,
      outgoing: i.outgoing ?? false,
      sender: i.outgoing ? "Alex" : "Lou Fictive",
      timestamp: at(i.minute),
      sortKey: String(1000 + i.minute),
      text: `Message fictif ${i.id}`,
    })),
  });

async function thread(title: string) {
  return (await listThreads(db.pool, keyring, { includeExcluded: true })).threads.find((t) => t.title === title)!;
}
async function entryIds(title: string) {
  const t = await thread(title);
  return (await db.pool.query<{ id: string }>(`SELECT id FROM message_entries WHERE thread_id = $1 ORDER BY sort_key`, [t.id])).rows.map(
    (r) => r.id,
  );
}

beforeAll(async () => {
  db = await createTestDatabase("messages_lecture");
  await receiveThreads(
    db.pool,
    keyring,
    batch(
      [
        { chat: "fil-l", id: "l1", minute: 1 },
        { chat: "fil-l", id: "l2", minute: 2, outgoing: true },
        { chat: "fil-l", id: "l3", minute: 3 },
        { chat: "fil-l", id: "l4", minute: 4 },
      ],
      { chats: [{ id: "fil-l", type: "single", title: "Lou Fictive" }] },
    ),
    owner,
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("Lecture d'une conversation (MSG8)", () => {
  it("une conversation nouvelle arrive avec ses entrants non lus", async () => {
    expect((await thread("Lou Fictive")).unread).toBe(3);
  });

  it("lire jusqu'à un message avance le curseur ; il ne recule jamais ; rien ne part tant que le fil n'est pas lu en entier", async () => {
    const t = await thread("Lou Fictive");
    const [, , l3] = await entryIds("Lou Fictive");
    expect(await setThreadRead(db.pool, { threadId: t.id, upToEntryId: l3, origin: "vue" }, owner)).toEqual({ unread: 1, scope: "local" });
    expect(await pendingReadMarks(db.pool, keyring)).toEqual([]);
    // Un message plus ancien affiché ensuite (lien profond) ne défait rien.
    const [l1] = await entryIds("Lou Fictive");
    expect((await setThreadRead(db.pool, { threadId: t.id, upToEntryId: l1, origin: "vue" }, owner)).unread).toBe(1);
  });

  it("tout le fil lu : une demande part vers Beeper (identifiant natif pour la relève seule), puis son résultat est noté", async () => {
    const t = await thread("Lou Fictive");
    expect(await setThreadRead(db.pool, { threadId: t.id, origin: "vue" }, owner)).toEqual({ unread: 0, scope: "source" });
    const marks = await pendingReadMarks(db.pool, keyring);
    // `upTo` : le dernier message vu, dans l'ordre de SYLAS ; la relève ne marque jamais lu au-delà (relève 2.1).
    const last = (
      await db.pool.query<{ k: string }>(`SELECT max(sort_key) AS k FROM message_entries WHERE thread_id = $1 AND deleted_at IS NULL`, [
        t.id,
      ])
    ).rows[0]!.k;
    expect(marks).toEqual([{ id: expect.stringMatching(/^\d+$/), platform: "WhatsApp", chat: "fil-l", upTo: last }]);
    expect(await recordReadMarkResults(db.pool, { results: [{ id: marks[0]!.id, ok: true }] }, owner)).toEqual({ recorded: 1 });
    expect(await pendingReadMarks(db.pool, keyring)).toEqual([]);
  });

  it("une demande dont le fil a reçu un message plus récent n'est plus envoyée", async () => {
    const t = await thread("Lou Fictive");
    await setThreadRead(db.pool, { threadId: t.id, read: false }, owner);
    await setThreadRead(db.pool, { threadId: t.id, origin: "geste" }, owner);
    await receiveThreads(db.pool, keyring, batch([{ chat: "fil-l", id: "l5", minute: 5 }]), owner);
    expect(await pendingReadMarks(db.pool, keyring)).toEqual([]);
    expect((await thread("Lou Fictive")).unread).toBe(1);
  });

  it("« Non lu » reste dans SYLAS et fait retomber une demande en attente", async () => {
    const t = await thread("Lou Fictive");
    await setThreadRead(db.pool, { threadId: t.id }, owner);
    expect(await setThreadRead(db.pool, { threadId: t.id, read: false }, owner)).toEqual({ unread: 1, scope: "local" });
    expect(await pendingReadMarks(db.pool, keyring)).toEqual([]);
  });

  it("la source dit ses non-lus : le compteur suit, sauf si une lecture faite dans SYLAS attend encore", async () => {
    const t = await thread("Lou Fictive");
    await receiveThreads(db.pool, keyring, batch([], { chats: [{ id: "fil-l", type: "single", unread: 0 }] }), owner);
    expect((await thread("Lou Fictive")).unread).toBe(0);
    await receiveThreads(db.pool, keyring, batch([], { chats: [{ id: "fil-l", type: "single", unread: 2 }] }), owner);
    expect((await thread("Lou Fictive")).unread).toBe(2);
    await setThreadRead(db.pool, { threadId: t.id }, owner);
    await receiveThreads(db.pool, keyring, batch([], { chats: [{ id: "fil-l", type: "single", unread: 2 }] }), owner);
    expect((await thread("Lou Fictive")).unread).toBe(0);
  });

  it("un compte de non-lus pour une conversation encore inconnue ne crée pas de fil vide", async () => {
    const count = async () => (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM message_threads")).rows[0]!.n;
    const before = await count();
    await receiveThreads(db.pool, keyring, batch([], { chats: [{ id: "jamais-vue", type: "single", unread: 4 }] }), owner);
    expect(await count()).toBe(before);
  });

  it("un rattrapage d'archives ne crée pas de non-lus", async () => {
    await receiveThreads(
      db.pool,
      keyring,
      batch(
        [
          { chat: "fil-archive", id: "a1", minute: 10 },
          { chat: "fil-archive", id: "a2", minute: 11 },
        ],
        { chats: [{ id: "fil-archive", type: "group", title: "Groupe ancien" }], backfill: true },
      ),
      owner,
    );
    expect((await thread("Groupe ancien")).unread).toBe(0);
  });

  it("une IA ne marque jamais une conversation lue", async () => {
    const t = await thread("Lou Fictive");
    await expect(runAction(db.pool, agent, "messages.thread.read", { threadId: t.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("Classement (MSG5)", () => {
  it("favori, épinglage et catégories du fil entier ; les vues du menu les suivent, chaque fil compté une fois", async () => {
    const t = await thread("Lou Fictive");
    await setThreadFlag(db.pool, { threadId: t.id, flag: "favorite", value: true }, owner);
    await setThreadFlag(db.pool, { threadId: t.id, flag: "pinned", value: true }, owner);
    await setThreadCategories(db.pool, { threadId: t.id, categoryIds: ["amis", "sport"] }, owner);
    await expect(setThreadCategories(db.pool, { threadId: t.id, categoryIds: ["inexistante"] }, owner)).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    const rows = (await listThreads(db.pool, keyring, {})).threads.map(fromThread);
    const lou = rows.find((r) => r.sender === "Lou Fictive")!;
    expect(lou).toMatchObject({ favorite: true, pinned: true, categories: ["amis", "sport"] });
    expect(rows.filter((r) => inView(r, { view: "favoris" })).map((r) => r.sender)).toEqual(["Lou Fictive"]);
    expect(rows.filter((r) => inView(r, { view: "tous", categoryId: "sport" })).map((r) => r.sender)).toEqual(["Lou Fictive"]);
    expect(rows.filter((r) => inView(r, { view: "groupes" })).map((r) => r.sender)).toEqual(["Groupe ancien"]);
    expect(rows.filter((r) => inView(r, { view: "sans-classement" })).map((r) => r.sender)).toEqual(["Groupe ancien"]);
    // Les compteurs du menu comptent les fils non lus : un seul ici, même classé dans deux catégories.
    await setThreadRead(db.pool, { threadId: t.id, read: false }, owner);
    const counts = navCounts((await listThreads(db.pool, keyring, {})).threads.map(fromThread));
    expect(counts.platforms.WhatsApp).toBe(1);
    expect(counts.views["non-lus"]).toBe(1);
  });
});
