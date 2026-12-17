import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setApiKey } from "@/ai/settings";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { localDate } from "@/lib/time";
import { acceptProposal, listProposals } from "@/domains/assistant/proposals";
import { sortDrop } from "@/domains/assistant/drop";
import { executeTool } from "@/domains/assistant/tools";
import { getDocument, storeInVault } from "@/domains/documents/documents";
import { documentReadStatus, getDocumentInsight, readDocumentWithClaude, searchDocumentInsights } from "@/domains/documents/reading";
import { listBucket } from "@/domains/halloffame/bucket";
import { listNotes } from "@/domains/notes/notes";
import { listPlaces } from "@/domains/travel/places";
import { FakeAnthropic, reply } from "../support/fake-anthropic";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Zone « Déposer » sur une vraie base et une fausse API Claude : un texte en
 * vrac devient des propositions ; un PDF est lu (texte masqué, aucun outil),
 * son résumé et ses faits sont chiffrés, l'assistant les retrouve. Le PDF
 * de test est un contrat fictif (tests/fixtures/contrat-fictif.pdf).
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const deps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
const proposed = async () => (await listProposals(db.pool, { status: "proposed" })).map((p) => p.summary);

beforeAll(async () => {
  db = await createTestDatabase("drop");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
});
afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("un texte en vrac", () => {
  it("devient une proposition par élément, sans outil pour Claude, et chaque proposition range au bon endroit", async () => {
    ai.queue.push(
      reply.json({
        items: [
          { kind: "task", title: "Rappeler le garagiste", text: "", date: "", time: "", countryCode: "", context: "perso" },
          { kind: "visited", title: "Japon", text: "", date: "2019-04-10", time: "", countryCode: "JP", context: "" },
          { kind: "visited", title: "Islande", text: "", date: "", time: "", countryCode: "IS", context: "" },
          { kind: "bucket", title: "Voir les aurores boréales", text: "", date: "", time: "", countryCode: "", context: "" },
          { kind: "note", title: "Code du local", text: "Porte : 4821 (fictif)", date: "", time: "", countryCode: "", context: "" },
          { kind: "event", title: "Dîner sans date", text: "", date: "", time: "", countryCode: "", context: "" },
        ],
      }),
    );
    const result = await sortDrop(
      db.pool,
      deps(),
      { text: "Rappeler le garagiste\nPays : Japon (2019), Islande\nUn jour : aurores boréales\nCode du local 4821\nDîner" },
      "owner",
      today,
    );
    expect(result.proposals).toHaveLength(6);
    const sent = ai.requests.at(-1)!.body;
    expect(sent.tools ?? []).toEqual([]);
    expect(JSON.stringify(sent.messages)).toContain("<depot>");
    expect(await proposed()).toEqual(
      expect.arrayContaining([
        "Créer la tâche « Rappeler le garagiste » (Perso)",
        expect.stringMatching(/^Noter « Japon » comme visité le/),
        expect.stringMatching(/^Ajouter « Islande » à tes lieux \(date de visite à compléter/),
        "Ajouter « Voir les aurores boréales » à la bucket list",
        "Créer la note « Code du local »",
        // Un rendez-vous sans date devient une tâche.
        "Créer la tâche « Dîner sans date »",
      ]),
    );
    expect((await listEvents(db.pool, { type: "drop.sorted" }))[0]!.payload).toEqual({ items: 6 });

    for (const p of result.proposals) await acceptProposal(db.pool, p.id, "owner", {}, keyring);
    expect((await listNotes(db.pool)).map((n) => n.title)).toContain("Code du local");
    expect((await listBucket(db.pool)).map((b) => b.title)).toContain("Voir les aurores boréales");
    const places = await listPlaces(db.pool);
    expect(places.find((p) => p.name === "Japon")).toMatchObject({ countryCode: "JP", firstVisitedOn: "2019-04-10" });
    expect(places.find((p) => p.name === "Islande")).toMatchObject({ countryCode: "IS", firstVisitedOn: null });
  });
});

describe("un document déposé", () => {
  let contractId: string;

  it("est lu par Claude à partir du texte du PDF ; résumé et faits sont chiffrés ; les tâches sont proposées", async () => {
    const bytes = await readFile("tests/fixtures/contrat-fictif.pdf");
    contractId = await storeInVault(db.pool, keyring, { title: "Contrat", category: "contrat" }, { name: "contrat.pdf", bytes }, "owner");
    ai.queue.push(
      reply.json({
        title: "Contrat de travail — Exemple SA",
        category: "contrat",
        summary: "Contrat de travail fictif chez Exemple SA, à durée indéterminée.",
        facts: [
          { label: "Début", value: "1er mars 2027" },
          { label: "Préavis", value: "3 mois" },
        ],
        documentDate: "2027-02-01",
        expiresOn: "",
        tasks: [{ title: "Renvoyer le contrat signé", dueOn: "" }],
      }),
    );
    const outcome = await readDocumentWithClaude(db.pool, deps(), contractId, "owner", today, { adoptTitle: true });
    expect(outcome.status).toBe("done");
    // Déposé sans titre choisi : le document prend celui que Claude a lu.
    expect((await getDocument(db.pool, contractId))!.title).toBe("Contrat de travail — Exemple SA");
    const sent = ai.requests.at(-1)!.body;
    expect(sent.tools ?? []).toEqual([]);
    const content = JSON.stringify(sent.messages);
    // C'est le texte du PDF qui part, entre balises, et non le fichier.
    expect(content).toContain("<document>");
    expect(content).toContain("Preavis : 3 mois");
    expect(content).not.toContain("JVBERi0");

    const raw = (await db.pool.query<{ summary_enc: string; facts_enc: string }>(`SELECT summary_enc, facts_enc FROM document_insights`))
      .rows[0]!;
    expect(raw.summary_enc).not.toContain("Exemple SA");
    expect(raw.facts_enc).not.toContain("Préavis");
    const insight = (await getDocumentInsight(db.pool, keyring, contractId))!;
    expect(insight).toMatchObject({ suggestedDocumentDate: "2027-02-01", suggestedExpiresOn: null, pages: 1 });
    expect(insight.facts).toContainEqual({ label: "Préavis", value: "3 mois" });
    expect(await documentReadStatus(db.pool, contractId)).toBe("done");
    expect(await proposed()).toContain("Créer la tâche « Renvoyer le contrat signé »");
  });

  it("est retrouvé par l'assistant, avec le lien du fichier, comme une donnée externe", async () => {
    expect((await searchDocumentInsights(db.pool, keyring, "préavis du contrat"))[0]!.documentId).toBe(contractId);
    const outcome = await executeTool(
      "documents",
      { question: "préavis" },
      {
        pool: db.pool,
        conversationId: "00000000-0000-4000-8000-000000000000",
        channel: "web",
        tainted: false,
        now: new Date(),
        keyring,
      },
    );
    expect(outcome.external).toBe(true);
    expect(outcome.content).toContain("<donnees_externes>");
    expect(outcome.content).toContain("Préavis : 3 mois");
    expect(outcome.content).toContain(`/api/documents/${contractId}/fichier`);
  });

  it("n'envoie jamais un papier d'identité ni un document de santé, ni une photo", async () => {
    const bytes = await readFile("tests/fixtures/contrat-fictif.pdf");
    const before = ai.requests.length;
    const identity = await storeInVault(db.pool, keyring, { title: "Carte", category: "identite" }, { name: "carte.pdf", bytes }, "owner");
    expect((await readDocumentWithClaude(db.pool, deps(), identity, "owner")).status).toBe("skipped");
    const png = Buffer.from(
      "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001",
      "hex",
    );
    const photo = await storeInVault(
      db.pool,
      keyring,
      { title: "Photo", category: "facture" },
      { name: "ticket.png", bytes: png },
      "owner",
    );
    expect((await readDocumentWithClaude(db.pool, deps(), photo, "owner")).status).toBe("unreadable");
    expect(await documentReadStatus(db.pool, photo)).toBe("unreadable");
    expect(ai.requests.length).toBe(before);
  });
});
