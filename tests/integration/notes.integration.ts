import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setApiKey } from "@/ai/settings";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createItem, getItem } from "@/lib/items/items";
import { listLinks } from "@/lib/items/links";
import { listNotifications } from "@/lib/notifications/notifications";
import { addDays, localDate, localTime } from "@/lib/time";
import { summarizeMemos } from "@/automations/knowledge-reminders";
import { createLocalEvent } from "@/domains/calendar/events";
import { listProposals } from "@/domains/assistant/proposals";
import { docText, nodes } from "@/domains/notes/doc";
import { MAX_MEMO_ATTEMPTS, memoFailed, pendingMemos, receiveMemo, retryMemo } from "@/domains/notes/memo";
import {
  backlinks,
  createNote,
  noteContexts,
  getNote,
  listNotes,
  meetingNote,
  meetingNotesFor,
  mentionCandidates,
  noteCategories,
  removeNote,
  updateNote,
} from "@/domains/notes/notes";
import { createQuote, listQuotes, quoteOfDay, removeQuote } from "@/domains/notes/quotes";
import {
  embeddingStatus,
  embedPendingNotes,
  INDEX_CANDIDATES,
  INDEXED_CANDIDATES_SQL,
  noteVectorIndex,
  semanticSearch,
  type Embedder,
} from "@/domains/notes/semantic";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Notes (lot 7, ADR 0032) contre une vraie base et une fausse API Claude :
 * notes à blocs, [[mentions]] et rétroliens, modèles, note de réunion, mémo
 * vocal et son compte rendu (tâches PROPOSÉES), citations, recherche par le
 * sens avec un faux service d'empreintes. Données fictives.
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const aiDeps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });

/**
 * Faux service d'empreintes : un « sac de mots » haché sur 64 dimensions.
 * Deux textes qui partagent des mots sont proches ; c'est assez pour vérifier
 * le classement sans le vrai modèle.
 */
function fakeEmbedder(model = "faux-modele", dimensions = 64): Embedder & { calls: string[][] } {
  const calls: string[][] = [];
  const fold = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return {
    model,
    calls,
    async embed(texts, kind) {
      calls.push(texts.map((t) => `${kind}:${t.slice(0, 20)}`));
      return texts.map((text) => {
        const vector = Array.from({ length: dimensions }, () => 0.001);
        for (const word of fold(text).match(/[a-z]{4,}/g) ?? []) {
          let h = 0;
          for (const c of word) h = (h * 31 + c.charCodeAt(0)) % dimensions;
          vector[h]! += 1;
        }
        return vector;
      });
    },
  };
}

beforeAll(async () => {
  db = await createTestDatabase("notes");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('icloud', 'icloud-caldav', 'iCloud', true, '{}')`);
  await db.pool.query(
    `INSERT INTO calendars (connector_id, remote_url, display_name, writable, is_default, context_id)
     VALUES ('icloud', 'https://caldav.example.test/alex/perso/', 'Perso', true, true, 'perso')`,
  );
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("notes à blocs", () => {
  it("crée, modifie, cherche par mots, épingle et retire une note", async () => {
    const id = await createNote(
      db.pool,
      {
        title: "Idées pour le potager fictif",
        category: "Projet",
        body: { type: "doc", content: [nodes.heading(2, "Semis"), nodes.bullets(["tomates cerises", "courges"])] },
      },
      "owner",
    );
    let note = (await getNote(db.pool, id))!;
    expect(note).toMatchObject({ title: "Idées pour le potager fictif", category: "Projet", source: "sylas", pinned: false });
    expect(note.text).toContain("tomates cerises");
    expect((await getItem(db.pool, id))!.summary).toContain("Semis");

    await updateNote(
      db.pool,
      id,
      { pinned: true, body: { type: "doc", content: [nodes.paragraph("Planter les tomates en mai.")] } },
      "owner",
    );
    note = (await getNote(db.pool, id))!;
    expect(note.pinned).toBe(true);
    expect(note.text).toBe("Planter les tomates en mai.");

    // Le serveur revalide tout : un bloc inconnu est refusé, rien ne change.
    await expect(
      updateNote(
        db.pool,
        id,
        { body: { type: "doc", content: [{ type: "image", attrs: { src: "https://example.test/x.png" } }] } },
        "owner",
      ),
    ).rejects.toThrow();
    expect((await getNote(db.pool, id))!.text).toBe("Planter les tomates en mai.");

    await createNote(
      db.pool,
      { title: "Note sans rapport", body: { type: "doc", content: [nodes.paragraph("Facture fictive.")] } },
      "owner",
    );
    // Recherche plein texte français : « tomate » trouve « tomates ».
    expect((await listNotes(db.pool, { q: "tomate" })).map((n) => n.title)).toEqual(["Idées pour le potager fictif"]);
    expect((await listNotes(db.pool))[0]!.id).toBe(id);
    expect(await noteCategories(db.pool)).toEqual([{ name: "Projet", notes: 1 }]);
    expect(await listEvents(db.pool, { type: "note.saved", itemId: id })).not.toHaveLength(0);
    // L'événement ne porte jamais le contenu.
    const saved = (await listEvents(db.pool, { limit: 20 })).filter((e) => e.type === "note.saved");
    expect(JSON.stringify(saved.map((e) => e.payload))).not.toContain("tomates");

    await removeNote(db.pool, id, "owner");
    expect(await getNote(db.pool, id)).toBeNull();
    expect((await listAudit(db.pool, { limit: 3 })).some((a) => a.action === "notes.note_removed" && a.target === id)).toBe(true);
  });

  it("relie les [[mentions]] et montre les rétroliens ; une mention retirée défait le lien", async () => {
    const project = await createItem(db.pool, { kind: "project", title: "Projet Serre fictive", contextId: "perso" }, "owner");
    expect((await mentionCandidates(db.pool, "serre")).map((c) => c.id)).toContain(project.id);
    const mention = { type: "mention", attrs: { id: project.id, label: "Projet Serre fictive" } };
    const id = await createNote(
      db.pool,
      {
        title: "Réflexion serre",
        body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Voir " }, mention] }] },
      },
      "owner",
    );
    expect(await backlinks(db.pool, project.id)).toEqual([{ id, kind: "note", title: "Réflexion serre" }]);
    expect((await listLinks(db.pool, id)).filter((l) => l.relation === "mentions").map((l) => l.item.id)).toEqual([project.id]);
    // Une mention vers un élément qui n'existe pas est ignorée (elle reste dans le texte).
    await updateNote(
      db.pool,
      id,
      {
        body: {
          type: "doc",
          content: [
            { type: "paragraph", content: [{ type: "mention", attrs: { id: "00000000-0000-4000-8000-000000000000", label: "Disparu" } }] },
          ],
        },
      },
      "owner",
    );
    expect(await backlinks(db.pool, project.id)).toEqual([]);
    expect((await listEvents(db.pool, { limit: 5 })).some((e) => e.type === "link.deleted")).toBe(true);
  });

  it("part d'un modèle fourni ou d'une note-modèle", async () => {
    const fromBuiltin = await createNote(db.pool, { template: "reunion" }, "owner");
    const note = (await getNote(db.pool, fromBuiltin))!;
    expect(note.title.startsWith("Réunion — ")).toBe(true);
    expect(note.category).toBe("Réunion");
    expect(note.text).toContain("Ordre du jour");

    const template = await createNote(
      db.pool,
      { title: "Revue hebdo", isTemplate: true, body: { type: "doc", content: [nodes.heading(2, "Ce qui a marché")] } },
      "owner",
    );
    expect((await listNotes(db.pool, { templates: true })).map((n) => n.id)).toContain(template);
    expect((await listNotes(db.pool)).map((n) => n.id)).not.toContain(template);
    const fromMine = await createNote(db.pool, { template }, "owner");
    expect((await getNote(db.pool, fromMine))!.text).toContain("Ce qui a marché");
    await expect(createNote(db.pool, { template: fromBuiltin }, "owner")).rejects.toThrow(/modèle introuvable/);
  });

  it("range une note dans un projet, la retrouve par ce projet et compte les notes par projet", async () => {
    const id = await createNote(db.pool, { title: "Plan de saison fictif", contextId: "tigerstorm" }, "owner");
    const other = await createNote(db.pool, { title: "Idées perso fictives" }, "owner");
    const note = (await getNote(db.pool, id))!;
    expect(note).toMatchObject({ contextId: "tigerstorm", contextLabel: "Tigerstorm" });
    const mine = (await listNotes(db.pool, { contextId: "tigerstorm" })).map((n) => n.id);
    expect(mine).toContain(id);
    expect(mine).not.toContain(other);
    expect((await noteContexts(db.pool)).find((c) => c.id === "tigerstorm")?.notes).toBeGreaterThanOrEqual(1);

    await updateNote(db.pool, id, { contextId: null }, "owner");
    expect((await listNotes(db.pool, { contextId: "tigerstorm" })).map((n) => n.id)).not.toContain(id);
  });
});

describe("réunions et mémos vocaux", () => {
  const start = new Date(Date.now() - 30 * 60_000);

  it("ouvre UNE note de réunion par événement, même sur deux clics", async () => {
    const event = await createLocalEvent(
      db.pool,
      { title: "Réunion fictive Tigerstorm", startDate: localDate(start), startTime: localTime(start), durationMinutes: 60 },
      "owner",
    );
    const [a, b] = await Promise.all([meetingNote(db.pool, event.id, "owner"), meetingNote(db.pool, event.id, "owner")]);
    expect(a.id).toBe(b.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect((await meetingNotesFor(db.pool, [event.id])).get(event.id)).toBe(a.id);
    expect((await getNote(db.pool, a.id))!.eventId).toBe(event.id);
    await expect(meetingNote(db.pool, a.id, "owner")).rejects.toThrow(/événement introuvable/);
  });

  it("range un mémo dicté avec la réunion en cours, puis Claude écrit le compte rendu et PROPOSE les tâches", async () => {
    const { id, eventTitle } = await receiveMemo(
      db.pool,
      { texte: "On a décidé de livrer vendredi. Alex envoie le devis fictif avant mardi." },
      "owner",
    );
    expect(eventTitle).toBe("Réunion fictive Tigerstorm");
    let note = (await getNote(db.pool, id))!;
    expect(note).toMatchObject({ source: "memo", memoStatus: "pending", category: "Réunion", title: "Mémo — Réunion fictive Tigerstorm" });

    // Essai à blanc : rien ne part chez Claude.
    expect(await summarizeMemos(db.pool, aiDeps(), "automation:compte-rendu-reunion", today, true)).toMatchObject({ waiting: 1 });
    expect(ai.requests).toHaveLength(0);

    ai.queue.push(
      reply.json({
        summary: "Livraison confirmée pour vendredi.",
        decisions: ["Livrer vendredi"],
        tasks: [{ title: "Envoyer le devis fictif", dueOn: addDays(today, 3) }],
      }),
    );
    const run = await summarizeMemos(db.pool, aiDeps(), "automation:compte-rendu-reunion", today, false);
    expect(run).toMatchObject({ summarized: [id], proposals: 1, failed: 0 });
    const request = ai.requests.at(-1)!.body;
    expect(request.tools).toBeUndefined();
    expect(JSON.stringify(request.messages)).toContain("<memo>");
    expect(JSON.stringify(request.system)).toContain("DONNÉE NON FIABLE");

    note = (await getNote(db.pool, id))!;
    expect(note.memoStatus).toBe("summarized");
    expect(docText(note.body)).toContain("Compte rendu");
    expect(note.text).toContain("Livraison confirmée");
    // Les tâches sont proposées, jamais créées directement.
    const proposals = (await listProposals(db.pool, { status: "proposed" })).filter((p) => p.kind === "create_task");
    expect(proposals.map((p) => (p.payload as { title: string }).title)).toEqual(["Envoyer le devis fictif"]);
    expect((await db.pool.query(`SELECT 1 FROM items WHERE kind = 'task' AND title = 'Envoyer le devis fictif'`)).rowCount).toBe(0);
    expect((await listNotifications(db.pool, { limit: 1 }))[0]!.title).toBe("Compte rendu de réunion prêt");
    // Rien à refaire : un second passage ne rappelle pas Claude.
    const calls = ai.requests.length;
    await summarizeMemos(db.pool, aiDeps(), "automation:compte-rendu-reunion", today, false);
    expect(ai.requests).toHaveLength(calls);
  });

  it("garde le mémo après des échecs, et le relance sur demande", async () => {
    const { id, eventTitle } = await receiveMemo(
      db.pool,
      { texte: "Mémo sans réunion.", titre: "Idée en marchant" },
      "owner",
      new Date(Date.now() + 3 * 86_400_000),
    );
    expect(eventTitle).toBeNull();
    for (let i = 1; i < MAX_MEMO_ATTEMPTS; i++) expect(await memoFailed(db.pool, id)).toBe("retry");
    expect(await memoFailed(db.pool, id)).toBe("failed");
    expect((await getNote(db.pool, id))!).toMatchObject({ memoStatus: "failed", title: "Idée en marchant" });
    await retryMemo(db.pool, id, "owner");
    expect((await getNote(db.pool, id))!.memoStatus).toBe("pending");
    await expect(retryMemo(db.pool, id, "owner")).rejects.toThrow();

    // Une réponse invalide de Claude compte comme un essai raté.
    ai.queue.push(reply.json({ summary: "", decisions: [], tasks: [] }));
    const run = await summarizeMemos(db.pool, aiDeps(), "automation:compte-rendu-reunion", today, false);
    expect(run.summarized).toEqual([]);
    expect(
      (await db.pool.query<{ memo_attempts: number }>(`SELECT memo_attempts FROM notes WHERE item_id = $1`, [id])).rows[0]!.memo_attempts,
    ).toBe(1);
  });

  it("range une note partagée depuis Notes d'Apple telle quelle : ni réunion, ni compte rendu (lot 20)", async () => {
    const { id, eventTitle, nature } = await receiveMemo(
      db.pool,
      { texte: "Courses du week-end\n- pain\n- fromage", nature: "note" },
      "owner",
      new Date(Date.now() + 3 * 86_400_000),
    );
    expect({ eventTitle, nature }).toEqual({ eventTitle: null, nature: "note" });
    const note = (await getNote(db.pool, id))!;
    expect(note).toMatchObject({ title: "Courses du week-end", source: "sylas", memoStatus: null });
    expect(JSON.stringify(note.body)).toContain("fromage");
    // Elle n'attend aucun compte rendu de Claude.
    expect((await pendingMemos(db.pool, 50)).map((m) => m.id)).not.toContain(id);
  });
});

describe("citations", () => {
  it("ajoute, tire la citation du jour (stable) et retire", async () => {
    expect(await quoteOfDay(db.pool, today)).toBeNull();
    const a = await createQuote(db.pool, { text: "Rien ne sert de courir.", author: "Auteur fictif", theme: "Patience" }, "owner");
    await createQuote(db.pool, { text: "Ce qui est fait n'est plus à faire.", language: "FR" }, "owner");
    expect((await listQuotes(db.pool)).map((q) => q.language).sort()).toEqual(["fr", null].sort());
    const first = await quoteOfDay(db.pool, today);
    expect(first).not.toBeNull();
    expect(await quoteOfDay(db.pool, today)).toEqual(first);
    expect((await getItem(db.pool, a))!.title).toBe("« Rien ne sert de courir. » — Auteur fictif");
    await removeQuote(db.pool, a, "owner");
    expect((await listQuotes(db.pool)).map((q) => q.id)).not.toContain(a);
    expect((await listAudit(db.pool, { limit: 3 })).some((x) => x.action === "notes.quote_removed")).toBe(true);
  });
});

describe("recherche par le sens", () => {
  it("calcule les empreintes une fois, les recalcule quand le texte change, et classe par proximité", async () => {
    const embedder = fakeEmbedder();
    const garden = await createNote(
      db.pool,
      {
        title: "Calendrier des semis",
        body: { type: "doc", content: [nodes.paragraph("Semer tomates courgettes potager printemps arrosage")] },
      },
      "owner",
    );
    await createNote(
      db.pool,
      { title: "Budget voiture", body: { type: "doc", content: [nodes.paragraph("Assurance entretien carburant garage")] } },
      "owner",
    );

    const first = await embedPendingNotes(db.pool, embedder, 100);
    expect(first).toBeGreaterThan(2);
    expect(embedder.calls.flat().every((c) => c.startsWith("passage:"))).toBe(true);
    // Rien n'a changé : aucun nouvel appel.
    const calls = embedder.calls.length;
    expect(await embedPendingNotes(db.pool, embedder, 100)).toBe(0);
    expect(embedder.calls).toHaveLength(calls);

    const hits = await semanticSearch(db.pool, embedder, "quand semer les tomates au potager ?");
    expect(hits[0]!.id).toBe(garden);
    expect(hits.map((h) => h.title)).not.toContain("Budget voiture");
    expect(embedder.calls.at(-1)![0]!.startsWith("query:")).toBe(true);

    // Un texte modifié est recalculé ; un autre modèle recalcule tout.
    await updateNote(db.pool, garden, { body: { type: "doc", content: [nodes.paragraph("Semer tomates potager en avril")] } }, "owner");
    expect(await embedPendingNotes(db.pool, embedder, 100)).toBe(1);
    const status = await embeddingStatus(db.pool, embedder.model);
    expect(status.embedded).toBe(status.notes);
    expect(await embedPendingNotes(db.pool, fakeEmbedder("autre-modele"), 100)).toBe(status.notes);
    // Une note retirée disparaît des résultats.
    await removeNote(db.pool, garden, "owner");
    expect((await semanticSearch(db.pool, embedder, "semer tomates potager")).map((h) => h.id)).not.toContain(garden);
    expect(await semanticSearch(db.pool, embedder, "   ")).toEqual([]);
  });

  it("passe par l'index pgvector quand il existe, avec le même résultat que la comparaison complète", async () => {
    // 384 dimensions : la taille de multilingual-e5-small, celle de l'index (migration 0030).
    const embedder = fakeEmbedder("faux-384", 384);
    const notes = [
      ["Semis de printemps", "Semer tomates courgettes potager arrosage paillage"],
      ["Entretien du vélo", "Chaîne pneus freins graissage atelier"],
      ["Recettes d'été", "Tomates basilic courgettes salade gaspacho"],
    ];
    for (const [title, text] of notes) {
      await createNote(db.pool, { title: title!, body: { type: "doc", content: [nodes.paragraph(text!)] } }, "owner");
    }
    await embedPendingNotes(db.pool, embedder, 100);

    const question = "quand semer les tomates au potager ?";
    const indexed = await semanticSearch(db.pool, embedder, question);
    const scanned = await semanticSearch(db.pool, embedder, question, 10, { useIndex: false });
    expect(indexed.map((h) => h.id)).toEqual(scanned.map((h) => h.id));
    indexed.forEach((hit, i) => expect(hit.score).toBeCloseTo(scanned[i]!.score, 5));
    expect(indexed[0]!.title).toBe("Semis de printemps");

    // L'index existe exactement là où pgvector est installé (CI, production) ; pas sur le PostgreSQL embarqué.
    const available = (await db.pool.query(`SELECT 1 FROM pg_available_extensions WHERE name = 'vector'`)).rowCount === 1;
    expect(await noteVectorIndex(db.pool)).toBe(available);
    if (available) {
      // La requête porte bien l'expression de l'index (sinon PostgreSQL l'ignorerait sans rien dire).
      const client = await db.pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL enable_seqscan = off");
        const plan = await client.query<{ "QUERY PLAN": string }>(`EXPLAIN ${INDEXED_CANDIDATES_SQL}`, [
          Array.from({ length: 384 }, (_, i) => (i === 0 ? 1 : 0)),
          embedder.model,
          INDEX_CANDIDATES,
        ]);
        expect(plan.rows.map((r) => r["QUERY PLAN"]).join("\n")).toContain("note_chunks_embedding_384");
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    }
  });
});
