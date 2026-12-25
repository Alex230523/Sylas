import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { receiveThreads } from "@/domains/messages/bridge";
import { fromThread, inView } from "@/domains/messages/inbox";
import { listSaved } from "@/domains/messages/saved";
import { filterThread } from "@/domains/messages/thread-filter";
import {
  listThreads,
  purgeThreadCopy,
  relayBatchInput,
  setThreadExcluded,
  setThreadPrivate,
  threadEntries,
} from "@/domains/messages/threads";
import { searchFiles } from "@/domains/search/files";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Étape 15A (Communication V7, MSG5 et MSG7), contre une vraie base et une relève fictive : messages enregistrés,
 * citations retrouvées, filtres d'un groupe et projets secondaires.
 */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
const act = (name: Parameters<typeof runAction>[2], input: unknown, actor: Parameters<typeof runAction>[1] = { kind: "owner" }) =>
  runAction(db.pool, actor, name, input as never, {}, { keyring: () => keys });
type Item = { id: string; from?: string; text?: string; replyTo?: string; media?: boolean; deleted?: boolean; chat?: string };
const receive = (items: (Item & { minute: number })[]) =>
  receiveThreads(
    db.pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-15a",
      chats: [
        { id: "groupe", type: "group", title: "Groupe fictif" },
        { id: "autre", type: "single", title: "Autre fil" },
      ],
      items: items.map((i) => ({
        chat: i.chat ?? "groupe",
        id: i.id,
        outgoing: !i.from,
        sender: i.from ?? "Alex",
        timestamp: new Date(Date.UTC(2026, 0, 5, 9, i.minute)).toISOString(),
        sortKey: String(1000 + i.minute),
        text: i.text ?? "",
        replyTo: i.replyTo,
        deleted: i.deleted ?? false,
        ...(i.media ? { kind: "media", media: [{ type: "file", name: "plan-fictif.pdf" }] } : {}),
      })),
    }),
    "owner",
  );
const thread = async (title = "Groupe fictif") => (await listThreads(db.pool, keys)).threads.find((t) => t.title === title)!;
const entries = async (title?: string) => (await threadEntries(db.pool, keys, (await thread(title)).id, { limit: 200 })).entries;
const entry = async (text: string) => (await entries()).find((e) => e.text === text)!;

beforeAll(async () => {
  db = await createTestDatabase("messages_enregistres");
  await db.pool.query(
    `INSERT INTO contexts (id, label, color) VALUES ('projet-a', 'Projet A', '#1d4ed8'), ('projet-b', 'Projet B', '#0f766e') ON CONFLICT (id) DO NOTHING`,
  );
  await receive([
    { id: "m1", minute: 1, text: "Qui apporte les cônes ?" },
    { id: "m2", minute: 2, from: "Lou", text: "Moi, je les prends demain.", replyTo: "m1" },
    { id: "m3", minute: 3, from: "Sam", text: "Merci Lou", replyTo: "m2" },
    { id: "m4", minute: 4, from: "Sam", text: "Voici le plan", media: true },
    { id: "m5", minute: 5, from: "Lou", text: "Et ça ?", replyTo: "jamais-releve" },
    { id: "x1", minute: 6, from: "Autre", text: "Même identifiant cité ailleurs", replyTo: "m1", chat: "autre" },
  ]);
});
afterAll(async () => {
  await db?.drop();
});

describe("Citations (MSG7)", () => {
  it("retrouve le message cité dans la même conversation seulement", async () => {
    const list = await entries();
    expect(list.map((e) => e.quoted && [e.quoted.outgoing, e.quoted.excerpt])).toEqual([
      null,
      [true, "Qui apporte les cônes ?"],
      [false, "Moi, je les prends demain."],
      null,
      null,
    ]);
    expect(list[1]!.quoted!.id).toBe(list[0]!.id);
    expect(list[4]!.replyTo).not.toBeNull();
    expect((await entries("Autre fil"))[0]!.quoted).toBeNull();
  });
});

describe("Filtres d'un groupe (MSG7)", () => {
  it("réponses à mes messages, personne, fichiers, dates ; combinés et paginés", async () => {
    const { id } = await thread();
    const texts = async (q: Parameters<typeof filterThread>[3]) => (await filterThread(db.pool, keys, id, q)).items.map((i) => i.text);
    expect(await texts({ type: "reponses" })).toEqual(["Moi, je les prends demain."]);
    expect(await texts({ type: "fichiers" })).toEqual(["Voici le plan"]);
    expect(await texts({ author: "Lou" })).toEqual(["Et ça ?", "Moi, je les prends demain."]);
    expect(await texts({ author: "" })).toEqual(["Qui apporte les cônes ?"]);
    expect(await texts({ type: "fichiers", author: "Lou" })).toEqual([]);
    const dates = await filterThread(db.pool, keys, id, { type: "dates" });
    expect(dates.items.map((i) => i.text)).toEqual(["Moi, je les prends demain."]);
    expect(dates.next).toBeNull();
    await expect(filterThread(db.pool, keys, id, {})).rejects.toThrow();
  });
  it("s'arrête à une page et reprend sans trou ni doublon", async () => {
    await receive(Array.from({ length: 45 }, (_, i) => ({ id: `p${i}`, minute: 10 + i, from: "Zoé", text: `Page ${i}`, chat: "autre" })));
    const { id } = await thread("Autre fil");
    const first = await filterThread(db.pool, keys, id, { author: "Zoé" });
    const second = await filterThread(db.pool, keys, id, { author: "Zoé", before: first.next! });
    expect([first.items.length, second.items.length, second.next]).toEqual([40, 5, null]);
    expect(new Set([...first.items, ...second.items].map((i) => i.entryId)).size).toBe(45);
  });
});

describe("Messages enregistrés (MSG5)", () => {
  it("enregistre une fois, filtre, suit la vie privée et la suppression à la source, puis retire", async () => {
    const [plan, question] = [await entry("Voici le plan"), await entry("Qui apporte les cônes ?")];
    for (const e of [plan, plan, question]) await act("messages.entry.save", { entryId: e.id, saved: true });
    expect((await entries()).filter((e) => e.saved).map((e) => e.id)).toEqual([question.id, plan.id]);
    const list = (f = {}) => listSaved(db.pool, keys, f);
    expect((await list()).total).toBe(2);
    expect((await list({ q: "cones" })).messages.map((m) => [m.text, m.title, m.outgoing])).toEqual([
      ["Qui apporte les cônes ?", "Groupe fictif", true],
    ]);
    expect((await list({ platform: "Messenger" })).messages).toEqual([]);

    const { id } = await thread();
    await setThreadPrivate(db.pool, { id, value: true }, "owner");
    const hidden = await list();
    expect(hidden.messages.every((m) => m.state === "private" && m.text === null && m.author === null)).toBe(true);
    expect((await list({ q: "cones" })).messages).toEqual([]);
    expect(await filterThread(db.pool, keys, id, { type: "dates" })).toMatchObject({ hidden: true, items: [] });
    await setThreadPrivate(db.pool, { id, value: false }, "owner");

    await receive([{ id: "m4", minute: 4, from: "Sam", deleted: true }]);
    expect((await list()).messages.find((m) => m.entryId === plan.id)).toMatchObject({ state: "deleted", text: null });
    await expect(act("messages.entry.save", { entryId: plan.id, saved: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await act("messages.entry.save", { entryId: plan.id, saved: false });
    expect((await list()).total).toBe(1);

    // Rien du contenu dans les événements, et aucune IA ne touche à cette liste.
    const events = await db.pool.query("SELECT payload::text AS p FROM events WHERE type = 'messages.thread_settings_changed'");
    expect(JSON.stringify(events.rows)).not.toMatch(/cônes|plan/);
    await expect(
      act("messages.entry.save", { entryId: question.id, saved: false }, { kind: "agent", agentId: "assistant" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("Projets secondaires (MSG5)", () => {
  it("après le principal, parmi les projets ouverts ; visible dans chacun, comptée une fois", async () => {
    const { id } = await thread();
    const set = (projectIds: string[]) => act("messages.thread.projects", { threadId: id, projectIds });
    await expect(set(["projet-b"])).rejects.toMatchObject({ code: "CONFLICT" });
    await db.pool.query("UPDATE message_threads SET context_id = 'projet-a' WHERE id = $1", [id]);
    await expect(set(["famille"])).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(set(["inconnu"])).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await set(["projet-a", "projet-b"]);
    const row = async () => fromThread(await thread());
    expect((await row()).otherProjects).toEqual(["projet-b"]);
    const rows = (await listThreads(db.pool, keys)).threads.map(fromThread);
    for (const projectId of ["projet-a", "projet-b"])
      expect(rows.filter((r) => inView(r, { view: "tous", projectId })).map((r) => r.threadId)).toEqual([id]);

    // La recherche de fichiers par projet suit aussi le projet secondaire.
    await receive([{ id: "m9", minute: 59, from: "Sam", text: "Autre plan", media: true }]);
    expect((await searchFiles(db.pool, keys, { place: "WhatsApp", contextId: "projet-b" })).total).toBe(1);

    // Le secondaire devenu principal ne se montre pas deux fois ; un projet archivé disparaît.
    await db.pool.query("UPDATE message_threads SET context_id = 'projet-b' WHERE id = $1", [id]);
    expect((await row()).otherProjects).toEqual([]);
    await db.pool.query("UPDATE message_threads SET context_id = 'projet-a' WHERE id = $1", [id]);
    await db.pool.query("UPDATE contexts SET archived_at = now() WHERE id = 'projet-b'");
    expect((await row()).otherProjects).toEqual([]);
  });

  it("une conversation exclue n'est plus dans les enregistrés ; effacer sa copie efface ses repères", async () => {
    const { id } = await thread();
    await setThreadExcluded(db.pool, { id, value: true }, "owner");
    expect((await listSaved(db.pool, keys)).total).toBe(0);
    await purgeThreadCopy(db.pool, id, "owner");
    expect((await db.pool.query("SELECT 1 FROM message_saved_entries")).rowCount).toBe(0);
  });
});
