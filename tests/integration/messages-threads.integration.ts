import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { setModuleEnabled } from "@/lib/modules/settings";
import { bridgeInput, receiveMessages, receiveThreads } from "@/domains/messages/bridge";
import { listShared } from "@/domains/messages/shared";
import { saveLinks } from "@/domains/messages/links";
import {
  getThread,
  listThreads,
  purgeThreadCopy,
  relayBatchInput,
  setThreadExcluded,
  setThreadPrivate,
  threadEntries,
} from "@/domains/messages/threads";
import { fromThread } from "@/domains/messages/inbox";
import { keepSlackConversations } from "@/connectors/slack";
import type { SlackApi, SlackMessage } from "@/connectors/slack/api";
import { createHash } from "node:crypto";
import { createPerson } from "@/domains/crm/people";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Conversations durables (Communication V7, MSG2 et MSG3) contre une vraie base, avec des données
 * fictives : deux sens, groupes, aucun doublon à la seconde relève, textes longs, renommage, deux
 * comptes, ancien message rattaché avec ses liens, exclusion qui tient, mode privé, suppression,
 * modification, pagination sur 500 messages, Slack dans les deux sens et son rattrapage.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const at = (minute: number) => new Date(Date.UTC(2026, 0, 2, 9, minute)).toISOString();
// Même formule que le contrat 1 de la relève (Python : json.dumps([compte, conversation, message])).
const legacy = (account: string, chat: string, id: string) =>
  createHash("sha256").update(`["${account}", "${chat}", "${id}"]`).digest("hex");

type Item = { chat: string; id: string; outgoing?: boolean; text?: string; minute: number; sender?: string };
const batch = (
  items: Item[],
  options: { account?: string; chats?: { id: string; type: "single" | "group"; title?: string }[]; backfill?: boolean } = {},
) =>
  relayBatchInput.parse({
    version: 2,
    platform: "WhatsApp",
    account: options.account ?? "compte-fictif-1",
    backfill: options.backfill ?? false,
    chats: options.chats ?? [],
    items: items.map((i) => ({
      chat: i.chat,
      id: i.id,
      outgoing: i.outgoing ?? false,
      sender: i.sender ?? (i.outgoing ? "Alex" : "Camille Fictive"),
      timestamp: at(i.minute),
      sortKey: String(1000 + i.minute),
      text: i.text ?? `Message fictif ${i.id}`,
    })),
  });

beforeAll(async () => {
  db = await createTestDatabase("messages_threads");
});
afterAll(async () => {
  await db?.drop();
});

async function thread(title: string) {
  const all = await listThreads(db.pool, keyring, { includeExcluded: true, limit: 200 });
  return all.threads.find((t) => t.title === title)!;
}

describe("Conversations durables", () => {
  it("30 messages dont 12 d'Alex : une conversation, 30 messages dans l'ordre, aucun doublon à la seconde relève", async () => {
    const items: Item[] = Array.from({ length: 30 }, (_, n) => ({ chat: "fil-a", id: `m${n}`, outgoing: n % 5 < 2, minute: n }));
    const chats = [{ id: "fil-a", type: "single" as const, title: "Camille Fictive" }];
    expect((await receiveThreads(db.pool, keyring, batch(items, { chats }), "owner")).added).toBe(30);
    expect(await receiveThreads(db.pool, keyring, batch(items, { chats }), "owner")).toMatchObject({ added: 0, updated: 0 });
    const t = await thread("Camille Fictive");
    expect(t.kind).toBe("direct");
    expect(t.entries).toBe(30);
    const { entries } = await threadEntries(db.pool, keyring, t.id, { limit: 50 });
    expect(entries.map((e) => e.text)).toEqual(items.map((i) => `Message fictif ${i.id}`));
    expect(entries.filter((e) => e.direction === "out")).toHaveLength(12);
    // Une seule ligne dans la liste, avec « Vous » pour le dernier envoi d'Alex.
    const row = fromThread(t);
    expect(row.messages).toBe(30);
    expect(row.excerpt).toBe("Message fictif m29");
    // Rien de lisible en base : identifiants et textes sont chiffrés ou réduits à une empreinte à clé.
    const raw = await db.pool.query(
      "SELECT t.native_key, t.title_encrypted, e.content_encrypted FROM message_threads t JOIN message_entries e ON e.thread_id = t.id",
    );
    expect(JSON.stringify(raw.rows)).not.toMatch(/fil-a|Camille|Message fictif/);
  });

  it("garde un texte de plus de 4 000 caractères en entier", async () => {
    const long = "Phrase fictive. ".repeat(400); // 6 400 caractères
    await receiveThreads(db.pool, keyring, batch([{ chat: "fil-a", id: "long", minute: 40, text: long }]), "owner");
    const t = await thread("Camille Fictive");
    const { entries } = await threadEntries(db.pool, keyring, t.id, { limit: 1 });
    expect(entries[0]!.text).toBe(long);
    expect(entries[0]!.truncated).toBe(false);
  });

  it("deux homonymes, deux comptes : des fils distincts ; un renommage ne crée pas de fil", async () => {
    const chats = [{ id: "fil-b", type: "single" as const, title: "Camille Fictive" }];
    await receiveThreads(db.pool, keyring, batch([{ chat: "fil-b", id: "b1", minute: 1 }], { chats }), "owner");
    await receiveThreads(
      db.pool,
      keyring,
      batch([{ chat: "fil-a", id: "c1", minute: 1 }], {
        account: "compte-fictif-2",
        chats: [{ id: "fil-a", type: "single", title: "Camille Fictive" }],
      }),
      "owner",
    );
    const all = (await listThreads(db.pool, keyring, { limit: 200 })).threads.filter((t) => t.title === "Camille Fictive");
    expect(all).toHaveLength(3);
    await receiveThreads(
      db.pool,
      keyring,
      batch([], { chats: [{ id: "fil-b", type: "single", title: "Camille F. (nouveau nom)" }] }),
      "owner",
    );
    expect((await listThreads(db.pool, keyring, { limit: 200 })).threads.filter((t) => t.title?.startsWith("Camille"))).toHaveLength(3);
  });

  it("groupe : identité du groupe et auteur de chaque bulle séparés ; renommé, il reste le même", async () => {
    const chats = [{ id: "groupe-1", type: "group" as const, title: "Salle fictive" }];
    await receiveThreads(
      db.pool,
      keyring,
      batch(
        [
          { chat: "groupe-1", id: "g1", minute: 10, sender: "Lou Fictif", text: "On propose 10 h." },
          { chat: "groupe-1", id: "g2", minute: 11, sender: "Sam Fictif", text: "Plutôt 11 h." },
          { chat: "groupe-1", id: "g3", minute: 12, outgoing: true, text: "11 h me va." },
        ],
        { chats },
      ),
      "owner",
    );
    const t = await thread("Salle fictive");
    expect(t.kind).toBe("group");
    const { entries } = await threadEntries(db.pool, keyring, t.id);
    expect(entries.map((e) => [e.author, e.direction])).toEqual([
      ["Lou Fictif", "in"],
      ["Sam Fictif", "in"],
      ["Alex", "out"],
    ]);
    expect(fromThread(t).excerpt).toBe("Vous : 11 h me va.");
    await receiveThreads(
      db.pool,
      keyring,
      batch([], { chats: [{ id: "groupe-1", type: "group", title: "Salle fictive (renommée)" }] }),
      "owner",
    );
    expect((await thread("Salle fictive (renommée)")).id).toBe(t.id);
  });

  it("une relève qui ne décrit pas le fil garde son type et son nom", async () => {
    const chats = [{ id: "groupe-2", type: "group" as const, title: "Atelier fictif" }];
    await receiveThreads(db.pool, keyring, batch([{ chat: "groupe-2", id: "a1", minute: 40, sender: "Lou Fictif" }], { chats }), "owner");
    // Le message suivant arrive seul, sans la description du groupe (le relevé ne la renvoie pas à chaque fois).
    await receiveThreads(db.pool, keyring, batch([{ chat: "groupe-2", id: "a2", minute: 41, sender: "Sam Fictif" }]), "owner");
    const t = await thread("Atelier fictif");
    expect(t.kind).toBe("group");
    expect(t.entries).toBe(2);
  });

  it("une modification met à jour la bulle d'origine ; une suppression efface son contenu et garde sa place", async () => {
    const t = await thread("Salle fictive (renommée)");
    const edited = batch([{ chat: "groupe-1", id: "g2", minute: 11, sender: "Sam Fictif", text: "Plutôt 11 h 30." }]);
    edited.items[0]!.edited = at(20);
    expect((await receiveThreads(db.pool, keyring, edited, "owner")).updated).toBe(1);
    const gone = batch([{ chat: "groupe-1", id: "g1", minute: 10, sender: "Lou Fictif" }]);
    gone.items[0]!.deleted = true;
    expect((await receiveThreads(db.pool, keyring, gone, "owner")).updated).toBe(1);
    const { entries } = await threadEntries(db.pool, keyring, t.id);
    expect(entries.map((e) => [e.text, e.deleted, e.editedAt !== null])).toEqual([
      ["", true, false],
      ["Plutôt 11 h 30.", false, true],
      ["11 h me va.", false, false],
    ]);
  });

  it("rattache un ancien message isolé (contrat 1) et garde ses liens sur le fil", async () => {
    await receiveMessages(
      db.pool,
      keyring,
      bridgeInput.parse({
        items: [
          {
            platform: "WhatsApp",
            sender: "Noa Fictive",
            text: "Ancien message",
            received: at(0),
            digest: legacy("compte-fictif-1", "fil-n", "old-1"),
          },
        ],
      }),
      "owner",
    );
    const [old] = await listShared(db.pool, keyring);
    const person = await createPerson(db.pool, { givenName: "Noa", familyName: "Fictive", inICloud: false }, "owner");
    await saveLinks(
      db.pool,
      { id: old!.sourceId, personId: person.id, contextId: null, due: "2026-02-01", showIdentity: false, revision: 0 },
      "owner",
    );
    const v2 = batch([{ chat: "fil-n", id: "old-1", minute: 0, sender: "Noa Fictive", text: "Ancien message" }], {
      chats: [{ id: "fil-n", type: "single", title: "Noa Fictive" }],
    });
    v2.items[0]!.legacy = legacy("compte-fictif-1", "fil-n", "old-1");
    expect((await receiveThreads(db.pool, keyring, v2, "owner")).attached).toBe(1);
    expect(await listShared(db.pool, keyring)).toHaveLength(0);
    const t = await thread("Noa Fictive");
    expect(t.personId).toBe(person.id);
    expect(t.due).toBe("2026-02-01");
    // Rejouer le même lot ne rattache rien de plus.
    expect((await receiveThreads(db.pool, keyring, v2, "owner")).attached).toBe(0);
  });

  it("une exclusion tient au renommage et à la reconnexion ; la copie locale ne s'efface qu'une fois exclue", async () => {
    const t = await thread("Salle fictive (renommée)");
    await expect(purgeThreadCopy(db.pool, t.id, "owner")).rejects.toThrow(/Exclus d'abord/);
    await setThreadExcluded(db.pool, { id: t.id, value: true }, "owner");
    const again = await receiveThreads(
      db.pool,
      keyring,
      batch([{ chat: "groupe-1", id: "g9", minute: 30 }], { chats: [{ id: "groupe-1", type: "group", title: "Encore un autre nom" }] }),
      "owner",
    );
    expect(again).toMatchObject({ added: 0, skipped: 1 });
    expect((await listThreads(db.pool, keyring, { limit: 200 })).threads.map((x) => x.id)).not.toContain(t.id);
    expect((await purgeThreadCopy(db.pool, t.id, "owner")).removed).toBe(3);
    expect((await getThread(db.pool, keyring, t.id))?.excluded).toBe(true);
  });

  it("mode privé : ni extrait dans la liste, ni alerte ; la lecture directe reste", async () => {
    const t = await thread("Noa Fictive");
    await setThreadPrivate(db.pool, { id: t.id, value: true }, "owner");
    await db.pool.query("UPDATE notifications SET read_at = now() WHERE source = 'messages'");
    await receiveThreads(db.pool, keyring, batch([{ chat: "fil-n", id: "n2", minute: 50, text: "Secret fictif" }]), "owner");
    const row = fromThread((await getThread(db.pool, keyring, t.id))!);
    expect(row.excerpt).toBe("Conversation privée");
    expect(JSON.stringify(row)).not.toContain("Secret fictif");
    expect((await db.pool.query("SELECT 1 FROM notifications WHERE source = 'messages' AND read_at IS NULL")).rows).toHaveLength(0);
    expect((await threadEntries(db.pool, keyring, t.id)).entries.at(-1)!.text).toBe("Secret fictif");
  });

  it("un rattrapage d'archives ne sonne pas ; un message d'Alex non plus", async () => {
    await db.pool.query("UPDATE notifications SET read_at = now() WHERE source = 'messages'");
    await receiveThreads(db.pool, keyring, batch([{ chat: "fil-a", id: "arch", minute: 3 }], { backfill: true }), "owner");
    await receiveThreads(db.pool, keyring, batch([{ chat: "fil-a", id: "moi", minute: 59, outgoing: true }]), "owner");
    expect((await db.pool.query("SELECT 1 FROM notifications WHERE source = 'messages' AND read_at IS NULL")).rows).toHaveLength(0);
    await receiveThreads(db.pool, keyring, batch([{ chat: "fil-a", id: "nouveau", minute: 58 }]), "owner");
    expect((await db.pool.query("SELECT 1 FROM notifications WHERE source = 'messages' AND read_at IS NULL")).rows).toHaveLength(1);
  });

  it("500 messages sur plusieurs pages : aucun trou ni doublon en remontant", async () => {
    const chats = [{ id: "fil-long", type: "single" as const, title: "Fil fictif long" }];
    const items: Item[] = Array.from({ length: 500 }, (_, n) => ({ chat: "fil-long", id: `p${n}`, minute: n }));
    for (let i = 0; i < 500; i += 50) await receiveThreads(db.pool, keyring, batch(items.slice(i, i + 50), { chats }), "owner");
    const t = await thread("Fil fictif long");
    const seen: string[] = [];
    let before: { sortKey: string; id: string } | undefined;
    for (;;) {
      const page = await threadEntries(db.pool, keyring, t.id, { limit: 60, before });
      seen.unshift(...page.entries.map((e) => e.text));
      if (!page.hasMore) break;
      before = { sortKey: page.entries[0]!.sortKey, id: page.entries[0]!.id };
    }
    expect(seen).toEqual(items.map((i) => `Message fictif ${i.id}`));
    // La liste des fils se pagine elle aussi, sans doublon.
    const ids: string[] = [];
    let after;
    do {
      const page = await listThreads(db.pool, keyring, { limit: 2, after });
      ids.push(...page.threads.map((x) => x.id));
      after = page.next ?? undefined;
    } while (after);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("fusion de deux contacts : la conversation suit la fiche gardée, l'annulation la rend", async () => {
    const keep = await createPerson(db.pool, { givenName: "Eli", familyName: "Fictif", inICloud: false }, "owner");
    const drop = await createPerson(db.pool, { givenName: "Eli", familyName: "Fictif (doublon)", inICloud: false }, "owner");
    const t = await thread("Fil fictif long");
    await saveLinks(
      db.pool,
      { id: `thread:${t.id}`, personId: drop.id, contextId: null, due: null, showIdentity: false, revision: t.revision },
      "owner",
    );
    const { mergeId } = await mergePeople(db.pool, { keepId: keep.id, dropId: drop.id }, "owner");
    expect((await getThread(db.pool, keyring, t.id))!.personId).toBe(keep.id);
    await undoMerge(db.pool, mergeId, "owner");
    expect((await getThread(db.pool, keyring, t.id))!.personId).toBe(drop.id);
  });

  it("module coupé : la relève est refusée, sans rien écrire", async () => {
    await setModuleEnabled(db.pool, "messages", false, "owner");
    await expect(receiveThreads(db.pool, keyring, batch([{ chat: "fil-a", id: "off", minute: 1 }]), "owner")).rejects.toThrow(/coupé/);
    await setModuleEnabled(db.pool, "messages", true, "owner");
  });
});

describe("Slack dans les deux sens", () => {
  const config = {
    apiUrl: "https://slack.example.test/api/",
    teamUrl: "https://fictif.slack.example.test/",
    team: "Fictif",
    userId: "UME",
  };
  const message = (ts: number, user: string, text: string): SlackMessage => ({
    ts: `${ts}.000100`,
    user,
    text,
    threadTs: null,
    bot: false,
  });
  const fakeApi = (older: SlackMessage[], more: boolean): SlackApi =>
    ({
      userName: async (id: string) => (id === "UME" ? "Alex" : "Personne Slack fictive"),
      historyBefore: async () => ({ messages: older, hasMore: more }),
    }) as unknown as SlackApi;

  it("garde la conversation lue (Alex compris), puis remonte l'historique jusqu'au début", async () => {
    const client = await db.pool.connect();
    try {
      const recent = [message(1767340800, "UOTHER", "Bonjour fictif"), message(1767340860, "UME", "Réponse d'Alex")];
      const read = [{ id: "D123", kind: "direct" as const, title: "Personne Slack fictive", messages: recent }];
      const ctx = { client, keyring, connectorId: "slack" };
      const first = await keepSlackConversations(ctx, fakeApi([message(1767254400, "UOTHER", "Plus ancien fictif")], false), config, read);
      expect(first.created).toBe(3);
      const t = (await listThreads(client, keyring, { source: "slack", limit: 10 })).threads[0]!;
      expect(t.historyComplete).toBe(true);
      const { entries } = await threadEntries(client, keyring, t.id);
      expect(entries.map((e) => [e.text, e.direction])).toEqual([
        ["Plus ancien fictif", "in"],
        ["Bonjour fictif", "in"],
        ["Réponse d'Alex", "out"],
      ]);
      // Un passage suivant ne double rien et ne remonte plus un fil complet.
      expect((await keepSlackConversations(ctx, fakeApi([], false), config, read)).created).toBe(0);
    } finally {
      client.release();
    }
  });
});
