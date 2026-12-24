import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createContext, listContexts, updateContext } from "@/lib/contexts/contexts";
import { projectContexts } from "@/lib/contexts/projects";
import { createItem } from "@/lib/items/items";
import { receiveThreads } from "@/domains/messages/bridge";
import { getMessageDraft, saveMessageDraft } from "@/domains/messages/compose";
import { buildRecap } from "@/domains/messages/recap";
import { listThreads, relayBatchInput, setThreadExcluded, threadEntries } from "@/domains/messages/threads";
import { searchDirectory } from "@/domains/crm/directory";
import { networkEvolution } from "@/domains/crm/evolution";
import { myNetwork } from "@/domains/crm/network";
import { personCard } from "@/domains/crm/person-card";
import { createPerson } from "@/domains/crm/people";
import { listTouches, suggestTouches } from "@/domains/crm/touch";
import { listConversations } from "@/domains/mail/conversations";
import { decidePossibleReply, possibleReplies } from "@/domains/mail/followup-elsewhere";
import { startFollowup } from "@/domains/mail/followups";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Recette de la Communication V7 (étape 10D) : les critères du cahier des charges qu'aucun test d'étape ne couvrait
 * encore. Données fictives, vraie base, aucun fournisseur. La matrice complète est dans docs/communication/RECETTE.md.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
type Item = { chat: string; id: string; minutes: number; text?: string; outgoing?: boolean; deleted?: boolean; sender?: string };
const relay = (
  items: Item[],
  chats: { id: string; type: "single" | "group"; title: string }[],
  options: { platform?: "WhatsApp" | "Messenger" | "Instagram"; account?: string } = {},
) =>
  receiveThreads(
    db.pool,
    keyring,
    relayBatchInput.parse({
      version: 2,
      platform: options.platform ?? "WhatsApp",
      account: options.account ?? "recette",
      chats,
      items: items.map((i) => ({
        chat: i.chat,
        id: i.id,
        outgoing: i.outgoing ?? false,
        sender: i.outgoing ? "Alex" : (i.sender ?? "Noa Fictive"),
        timestamp: ago(i.minutes),
        sortKey: String(1_000_000 - i.minutes).padStart(8, "0"),
        text: i.text ?? `Message fictif ${i.id}`,
        deleted: i.deleted ?? false,
      })),
    }),
    owner,
  );

beforeAll(async () => {
  db = await createTestDatabase("v7_recette");
});
afterAll(() => db?.drop());

describe("Messages (MSG10)", () => {
  it("trois groupes entrent seuls, un quatrième aussi ; un groupe exclu puis renommé ne revient pas", async () => {
    const groups = [1, 2, 3].map((n) => ({ id: `g${n}`, type: "group" as const, title: `Groupe fictif ${n}` }));
    await relay(
      groups.map((g) => ({ chat: g.id, id: `${g.id}-a`, minutes: 60 })),
      groups,
    );
    const titles = async () => (await listThreads(db.pool, keyring, { limit: 50 })).threads.map((t) => t.title).sort();
    expect(await titles()).toEqual(["Groupe fictif 1", "Groupe fictif 2", "Groupe fictif 3"]);
    await relay([{ chat: "g4", id: "g4-a", minutes: 50 }], [{ id: "g4", type: "group", title: "Groupe fictif 4" }]);
    expect(await titles()).toHaveLength(4);
    const second = (await listThreads(db.pool, keyring, { limit: 50 })).threads.find((t) => t.title === "Groupe fictif 2")!;
    await setThreadExcluded(db.pool, { id: second.id, value: true }, owner);
    await relay([{ chat: "g2", id: "g2-b", minutes: 40 }], [{ id: "g2", type: "group", title: "Nouveau nom" }]);
    expect(await titles()).toEqual(["Groupe fictif 1", "Groupe fictif 3", "Groupe fictif 4"]);
  });

  it("10 h corrigé à 11 h : le résumé garde les messages dans l'ordre, et un message supprimé en sort", async () => {
    const chat = [{ id: "salle", type: "group" as const, title: "Salle fictive" }];
    await relay(
      [
        { chat: "salle", id: "s1", minutes: 30, text: "On propose 10 h." },
        { chat: "salle", id: "s2", minutes: 28, text: "Plutôt 11 h." },
        { chat: "salle", id: "s3", minutes: 26, text: "Alex, tu confirmes avant vendredi ?" },
      ],
      chat,
    );
    const card = async () => (await buildRecap(db.pool, keyring, { period: "24h" })).cards.find((c) => c.title === "Salle fictive")!;
    const texts = (await card()).excerpts.map((e) => e.text).join(" | ");
    expect(texts).toContain("Alex, tu confirmes avant vendredi ?");
    expect((await card()).incoming).toBe(3);
    await relay([{ chat: "salle", id: "s2", minutes: 28, text: "", deleted: true }], chat);
    const after = await card();
    expect(after.incoming).toBe(2);
    expect(JSON.stringify(after)).not.toContain("Plutôt 11 h");
    // Un message d'Alex écrit ensuite : ce n'est plus en attente.
    expect(after.answered).toBe(false);
    await relay([{ chat: "salle", id: "s4", minutes: 5, outgoing: true, text: "Je confirme 11 h." }], chat);
    expect((await card()).answered).toBe(true);
  });

  it("trois fils d'une même personne sur trois applications : trois brouillons, jamais mêlés", async () => {
    for (const platform of ["WhatsApp", "Messenger", "Instagram"] as const)
      await relay(
        [{ chat: "zoe", id: `z-${platform}`, minutes: 10, sender: "Zoé Fictive" }],
        [{ id: "zoe", type: "single", title: "Zoé Fictive" }],
        {
          platform,
          account: `recette-${platform}`,
        },
      );
    const threads = (await listThreads(db.pool, keyring, { limit: 50 })).threads.filter((t) => t.title === "Zoé Fictive");
    expect(threads.map((t) => t.platform).sort()).toEqual(["Instagram", "Messenger", "WhatsApp"]);
    for (const t of threads)
      await saveMessageDraft(db.pool, keyring, { conversationKey: `thread/${t.id}`, text: `Brouillon ${t.platform}` }, owner);
    for (const t of threads)
      expect((await getMessageDraft(db.pool, keyring, { conversationKey: `thread/${t.id}` }))!.text).toBe(`Brouillon ${t.platform}`);
    // Rien n'est écrit dans les conversations tant que rien n'est envoyé.
    for (const t of threads) expect((await threadEntries(db.pool, keyring, t.id)).entries).toHaveLength(1);
  });
});

describe("Projets et mails (recette complémentaire)", () => {
  it("renommé, homonyme ou archivé : le menu suit les identifiants du module Projets, et une catégorie n'en est jamais un", async () => {
    for (const c of await listContexts(db.pool))
      if (projectContexts([c]).length) await updateContext(db.pool, c.id, { archived: true }, owner);
    const menu = async () => projectContexts(await listContexts(db.pool)).map((c) => c.id);
    expect(await menu()).toEqual([]);
    const a = await createContext(db.pool, { id: "essai-un", label: "Tournoi fictif", color: "#336699" }, owner);
    const b = await createContext(db.pool, { id: "essai-deux", label: "Tournoi fictif", color: "#993366" }, owner);
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('boite-r', 'gmail', 'A', true, '{}'), ('boite-s', 'gmail', 'B', true, '{}')`,
    );
    const mail = async (id: string, connector: string, contextId: string | null, subject: string) => {
      const item = await createItem(
        db.pool,
        { kind: "mail", title: subject || "(sans objet)", source: connector, externalId: id, contextId },
        owner,
      );
      await db.pool.query(
        `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, subject, snippet, body_text, received_at)
         VALUES ($1, $2, $3, $3, 'inbox', 'camille@example.test', $4, '', '', now())`,
        [item.id, connector, id, subject],
      );
    };
    await mail("p1", "boite-r", a.id, "Même objet");
    await mail("p1", "boite-s", b.id, "Même objet");
    await mail("p2", "boite-r", null, "");
    const inProject = async (projet: string) =>
      (await listConversations(db.pool, { view: "tout", projectId: projet })).rows.map((r) => r.connectorId);
    expect(await inProject(a.id)).toEqual(["boite-r"]);
    await updateContext(db.pool, a.id, { label: "Coupe fictive" }, owner);
    expect(await inProject(a.id)).toEqual(["boite-r"]);
    expect(await inProject(b.id)).toEqual(["boite-s"]);
    // Deux comptes, même objet, même identifiant de fil : deux lignes.
    expect((await listConversations(db.pool, { view: "boite" })).rows).toHaveLength(3);
    await updateContext(db.pool, b.id, { archived: true }, owner);
    expect(await menu()).toEqual([a.id]);
  });

  it("réponse vue sur une messagerie, validée dans deux fenêtres en même temps : une seule clôture", async () => {
    const ada = (
      await createPerson(db.pool, { givenName: "Ada", emails: [{ label: null, value: "ada.r@example.test" }], inICloud: false }, owner)
    ).id;
    const item = await createItem(db.pool, { kind: "mail", title: "Devis minibus", source: "boite-r", externalId: "sv" }, owner);
    await db.pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, to_addresses, subject, snippet, body_text, sent_at, received_at)
       VALUES ($1, 'boite-r', 'sv', 'sv', 'sent', 'alex@example.test', '[{"name":"Ada","address":"ada.r@example.test"}]', 'Devis minibus', '', 'Peux-tu envoyer le devis du minibus ?',
               now() - interval '2 days', now() - interval '2 days')`,
      [item.id],
    );
    const followup = await startFollowup(db.pool, { mailItemId: item.id }, owner);
    await relay(
      [{ chat: "ada", id: "ada-1", minutes: 20, sender: "Ada", text: "Voilà le devis du minibus." }],
      [{ id: "ada", type: "single", title: "Ada" }],
    );
    const thread = (await listThreads(db.pool, keyring, { limit: 50 })).threads.find((t) => t.title === "Ada")!;
    expect(await possibleReplies(db.pool, keyring)).toEqual([]);
    await db.pool.query(`UPDATE message_threads SET person_id = $2 WHERE id = $1`, [thread.id, ada]);
    const [reply] = await possibleReplies(db.pool, keyring);
    expect(reply).toMatchObject({ followupId: followup.id });
    const decide = () => decidePossibleReply(db.pool, { id: followup.id, entryId: reply!.entryId, decision: "closed" }, owner);
    const results = await Promise.allSettled([decide(), decide()]);
    expect(results.filter((r) => r.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    const closed = await db.pool.query(`SELECT status FROM mail_followups WHERE id = $1`, [followup.id]);
    expect(closed.rows).toEqual([{ status: "closed" }]);
    expect((await db.pool.query(`SELECT 1 FROM mail_followup_decisions WHERE followup_id = $1`, [followup.id])).rowCount).toBe(1);
    expect(await possibleReplies(db.pool, keyring)).toEqual([]);
  });
});

describe("Contacts (recette)", () => {
  it("un proche n'a aucun droit de lecture sur les mails, les messages, les contacts ni la préparation d'un rendez-vous", async () => {
    const readable = await db.pool.query<{ t: string }>(
      `SELECT c.relname AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
        WHERE c.relkind IN ('r', 'v', 'm')
          AND (c.relname LIKE 'crm\\_%' OR c.relname LIKE 'mail\\_%' OR c.relname LIKE 'message\\_%' OR c.relname IN
               ('shared_messages', 'slack_waiting', 'calendar_participants', 'calendar_preparations', 'transformations', 'finance_transactions', 'events'))
          AND (has_table_privilege('sylas_member', c.oid, 'SELECT') OR has_any_column_privilege('sylas_member', c.oid, 'SELECT'))`,
    );
    expect(readable.rows).toEqual([]);
    // Garde-fou : la liste ci-dessus porte bien sur des tables qui existent.
    const covered = await db.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_class WHERE relkind = 'r' AND (relname LIKE 'crm\\_%' OR relname LIKE 'mail\\_%' OR relname LIKE 'message\\_%')`,
    );
    expect(covered.rows[0]!.n).toBeGreaterThan(30);
  });

  it("annuaire vide, puis 5 000 fiches : chaque écran répond, et reste borné", async () => {
    const empty = await createTestDatabase("v7_recette_grand");
    try {
      expect(await searchDirectory(empty.pool, {})).toMatchObject({ total: 0, people: [] });
      expect(await listTouches(empty.pool)).toEqual([]);
      expect((await myNetwork(empty.pool)).nodes.filter((x) => x.kind === "person")).toEqual([]);

      await empty.pool.query(`
        WITH n AS (SELECT g, gen_random_uuid() AS id FROM generate_series(1, 5000) g),
             i AS (INSERT INTO items (id, kind, title) SELECT id, 'person', 'Prénom' || g || ' Élan' || (g % 700) FROM n)
        INSERT INTO crm_people (item_id, given_name, family_name, important, tags, emails, last_interaction_at)
        SELECT id, 'Prénom' || g, 'Élan' || (g % 700), g % 4 = 0, CASE WHEN g % 10 = 0 THEN ARRAY['ami'] ELSE '{}'::text[] END,
               jsonb_build_array(jsonb_build_object('label', null, 'value', 'p' || g || '@example.test')), now() - make_interval(days => g % 400)
          FROM n`);
      await empty.pool.query(`UPDATE crm_people SET keep_in_touch_days = 30 WHERE important AND right(given_name, 1) = '8'`);
      await empty.pool.query(
        `INSERT INTO crm_interactions (person_item_id, occurred_at, kind, note)
         SELECT p.item_id, now() - make_interval(days => d * 9), 'call', 'x' FROM crm_people p, generate_series(1, 8) d`,
      );
      await empty.pool.query("ANALYZE");
      const slow: string[] = [];
      const timed = async <T>(name: string, work: () => Promise<T>) => {
        const start = performance.now();
        const result = await work();
        const ms = performance.now() - start;
        if (ms > 3_000) slow.push(`${name} : ${Math.round(ms)} ms`);
        return result;
      };
      expect((await timed("annuaire", () => searchDirectory(empty.pool, { limit: 60 }))).total).toBe(5000);
      expect((await timed("recherche", () => searchDirectory(empty.pool, { q: "elan12", limit: 60 }))).total).toBeGreaterThan(0);
      expect((await timed("relations", () => listTouches(empty.pool))).length).toBeGreaterThan(100);
      expect(await timed("rythmes proposés", () => suggestTouches(empty.pool, { limit: 8 }))).toHaveLength(8);
      const network = await timed("réseau", () => myNetwork(empty.pool));
      expect(network.nodes.length).toBeLessThanOrEqual(151);
      await timed("évolution", () => networkEvolution(empty.pool));
      expect(slow).toEqual([]);
    } finally {
      await empty.drop();
    }
  }, 60_000);

  it("deux homonymes : la fiche flottante demande laquelle, et n'en choisit aucune", async () => {
    for (const label of ["un", "deux"])
      await createPerson(
        db.pool,
        {
          givenName: "Camille",
          familyName: "Pareille",
          notes: `Note privée ${label}`,
          emails: [{ label: null, value: "partage.r@example.test" }],
          inICloud: false,
        },
        owner,
      );
    const card = JSON.stringify(await personCard(db.pool, { email: "partage.r@example.test" }));
    expect(card).not.toContain("Note privée");
    expect((await searchDirectory(db.pool, { q: "camille pareille" })).total).toBe(2);
  });
});
