import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { getAiSettings, setApiKey, updateAiSettings } from "@/ai/settings";
import { executeTool } from "@/domains/assistant/tools";
import { createPerson, getPerson } from "@/domains/crm/people";
import { folderNames, getDocument, listDocuments, listFolders, storeInVault, updateDocument } from "@/domains/documents/documents";
import { getDocumentInsight, mayBeRead, readDocumentWithClaude, searchDocumentInsights } from "@/domains/documents/reading";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listLinks } from "@/lib/items/links";
import { localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Documents, lecture poussée (demande d'Alex du 29/12/2026), sur une vraie base et une fausse API Claude :
 * rangement proposé (projet, sous-dossier), personnes citées, arborescence, recherche de l'assistant.
 * Contrat fictif (tests/fixtures/contrat-fictif.pdf), personnes fictives (`example.test`).
 */
let db: TestDatabase;
let ai: FakeAnthropic;
let contractId = "";
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const deps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
const OWNER = { kind: "owner" } as const;
const services = { keyring: () => keyring };
const reading = (extra: Record<string, unknown>) =>
  reply.json({
    title: "Contrat de travail — Exemple SA",
    category: "contrat",
    summary: "Contrat de travail fictif chez Exemple SA.",
    facts: [{ label: "Préavis", value: "3 mois" }],
    documentDate: "2027-02-01",
    expiresOn: "",
    tasks: [],
    ...extra,
  });
const deposit = async (title: string) =>
  storeInVault(
    db.pool,
    keyring,
    { title, category: "autre" },
    { name: "contrat.pdf", bytes: await readFile("tests/fixtures/contrat-fictif.pdf") },
    "owner",
  );

beforeAll(async () => {
  db = await createTestDatabase("documents_rangement");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  contractId = await deposit("Contrat déposé");
});
afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("lecture : rangement proposé et personnes citées", () => {
  it("Claude reçoit les projets d'Alex et propose ; rien n'est rangé sans Alex", async () => {
    ai.queue.push(
      reading({
        project: "perso",
        folder: "Emploi",
        people: [
          { name: "Camille Fictive", organization: "Exemple SA", email: "camille@example.test", phone: "", role: "Gestionnaire RH" },
          { name: "", organization: "Secrétariat social fictif", email: "", phone: "", role: "" },
        ],
      }),
    );
    expect((await readDocumentWithClaude(db.pool, deps(), contractId, "owner", today)).status).toBe("done");
    const sent = ai.requests.at(-1)!.body;
    expect(sent.tools ?? []).toEqual([]);
    const content = JSON.stringify(sent.messages);
    expect(content).toContain("Projets : perso (Perso)");
    expect(content).toContain("Sous-dossiers existants : aucun");

    const insight = (await getDocumentInsight(db.pool, keyring, contractId))!;
    expect(insight).toMatchObject({ suggestedCategory: "contrat", suggestedContextId: "perso", suggestedFolder: "Emploi" });
    expect(insight.people.map((p) => p.name || p.organization)).toEqual(["Camille Fictive", "Secrétariat social fictif"]);
    // Proposé seulement : la fiche du document n'a pas bougé.
    expect(await getDocument(db.pool, contractId)).toMatchObject({ contextId: null, folder: null, category: "autre" });
  });

  it("les personnes citées sont chiffrées en base", async () => {
    const raw = (await db.pool.query<{ people_enc: string }>("SELECT people_enc FROM document_insights")).rows[0]!.people_enc;
    expect(raw).not.toContain("Camille");
    expect(raw).not.toContain("example.test");
  });

  it("un projet que Claude invente n'est pas gardé", async () => {
    const other = await deposit("Autre contrat");
    ai.queue.push(reading({ project: "projet-invente", folder: "", people: [] }));
    await readDocumentWithClaude(db.pool, deps(), other, "owner", today);
    expect(await getDocumentInsight(db.pool, keyring, other)).toMatchObject({
      suggestedContextId: null,
      suggestedFolder: null,
      people: [],
    });
  });
});

describe("ranger par projet et sous-dossier", () => {
  it("Alex applique le rangement : projet et sous-dossier, nom nettoyé", async () => {
    await updateDocument(db.pool, keyring, contractId, { contextId: "perso", folder: "  Emploi/2027 " }, "owner");
    expect(await getDocument(db.pool, contractId)).toMatchObject({ contextId: "perso", contextLabel: "Perso", folder: "Emploi 2027" });
    await updateDocument(db.pool, keyring, contractId, { folder: "Emploi" }, "owner");
    // Modifier autre chose ne touche pas au sous-dossier.
    await updateDocument(db.pool, keyring, contractId, { remindDays: 20 }, "owner");
    expect((await getDocument(db.pool, contractId))!.folder).toBe("Emploi");
  });

  it("l'arborescence compte par projet et sous-dossier, « sans projet » compris", async () => {
    expect(await listFolders(db.pool)).toEqual([
      { contextId: "perso", contextLabel: "Perso", folder: "Emploi", count: 1 },
      { contextId: null, contextLabel: null, folder: null, count: 1 },
    ]);
    expect(await folderNames(db.pool)).toEqual(["Emploi"]);
  });

  it("filtre par sous-dossier, par « sans sous-dossier » et par « sans projet »", async () => {
    const titles = async (filters: Parameters<typeof listDocuments>[1]) =>
      (await listDocuments(db.pool, filters, keyring)).documents.map((d) => d.title);
    expect(await titles({ contextId: "perso", folder: "Emploi" })).toEqual(["Contrat déposé"]);
    expect(await titles({ folder: "-" })).toEqual(["Autre contrat"]);
    expect(await titles({ contextId: "-" })).toEqual(["Autre contrat"]);
    expect(await titles({ folder: "Inconnu" })).toEqual([]);
  });

  it("à la lecture suivante, Claude voit les sous-dossiers existants, et le même nom écrit autrement reste le même dossier", async () => {
    const third = await deposit("Troisième contrat");
    ai.queue.push(reading({ project: "perso", folder: "emploi", people: [] }));
    await readDocumentWithClaude(db.pool, deps(), third, "owner", today);
    expect(JSON.stringify(ai.requests.at(-1)!.body.messages)).toContain("Sous-dossiers existants : Emploi");
    expect((await getDocumentInsight(db.pool, keyring, third))!.suggestedFolder).toBe("Emploi");
  });

  it("enlever le sous-dossier", async () => {
    const third = (await listDocuments(db.pool, { q: "Troisième" }, keyring)).documents[0]!.id;
    await updateDocument(db.pool, keyring, third, { folder: "Temporaire" }, "owner");
    await updateDocument(db.pool, keyring, third, { folder: null }, "owner");
    expect((await getDocument(db.pool, third))!.folder).toBeNull();
  });
});

describe("personnes citées : ajouter aux contacts", () => {
  it("crée la fiche, la relie au document, et s'en souvient", async () => {
    const result = await runAction(
      db.pool,
      OWNER,
      "documents.person.add",
      { documentId: contractId, index: 0, inICloud: false },
      {},
      services,
    );
    expect(result.created).toBe(true);
    expect(await getPerson(db.pool, result.personId)).toMatchObject({
      givenName: "Camille",
      familyName: "Fictive",
      organization: "Exemple SA",
      jobTitle: "Gestionnaire RH",
      syncState: "local",
    });
    expect((await listLinks(db.pool, contractId)).map((l) => l.relation)).toContain("involves");
    expect((await getDocumentInsight(db.pool, keyring, contractId))!.people[0]!.personId).toBe(result.personId);
  });

  it("refuse de l'ajouter deux fois, et de créer une fiche sans nom", async () => {
    await expect(
      runAction(db.pool, OWNER, "documents.person.add", { documentId: contractId, index: 0, inICloud: false }, {}, services),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      runAction(db.pool, OWNER, "documents.person.add", { documentId: contractId, index: 1, inICloud: false }, {}, services),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      runAction(db.pool, OWNER, "documents.person.add", { documentId: contractId, index: 7, inICloud: false }, {}, services),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("une adresse déjà connue : relie à la fiche qui existe, sans doublon", async () => {
    const lou = await createPerson(
      db.pool,
      { givenName: "Lou", familyName: "Fictive", emails: [{ label: null, value: "lou@example.test" }], inICloud: false },
      "owner",
    );
    const fourth = await deposit("Quatrième contrat");
    ai.queue.push(
      reading({
        project: "",
        folder: "",
        people: [{ name: "L. Fictive", organization: "", email: "lou@example.test", phone: "", role: "" }],
      }),
    );
    await readDocumentWithClaude(db.pool, deps(), fourth, "owner", today);
    const before = (await db.pool.query("SELECT 1 FROM crm_people")).rowCount;
    const result = await runAction(db.pool, OWNER, "documents.person.add", { documentId: fourth, index: 0, inICloud: false }, {}, services);
    expect(result).toEqual({ personId: lou.id, created: false });
    expect((await db.pool.query("SELECT 1 FROM crm_people")).rowCount).toBe(before);
  });

  it("l'événement dit « créée » ou « connue », jamais qui", async () => {
    const events = (
      await db.pool.query<{ payload: object }>("SELECT payload FROM events WHERE type = 'document.person_added' ORDER BY occurred_at")
    ).rows;
    expect(events.map((e) => e.payload)).toEqual([{ created: true }, { created: false }]);
  });

  it("un agent ne l'ajoute pas seul", async () => {
    const { addDocumentPersonAction } = await import("@/actions/documents");
    expect(addDocumentPersonAction.agents).toBe("validation");
  });
});

describe("l'assistant retrouve un document par son rangement", () => {
  it("« emploi » trouve le document rangé dans ce sous-dossier, et la réponse dit où il est", async () => {
    const found = await searchDocumentInsights(db.pool, keyring, "dossier emploi");
    expect(found[0]).toMatchObject({ documentId: contractId, project: "Perso", folder: "Emploi" });
    const outcome = await executeTool(
      "documents",
      { question: "emploi" },
      { pool: db.pool, conversationId: "00000000-0000-4000-8000-000000000000", channel: "web", tainted: false, now: new Date(), keyring },
    );
    expect(outcome.external).toBe(true);
    expect(outcome.content).toContain("Rangé dans : Perso › Emploi");
  });
});

describe("papiers d'identité : lus seulement si Alex l'a choisi (30/12/2026)", () => {
  const paper = async (category: "identite" | "sante") =>
    storeInVault(
      db.pool,
      keyring,
      { title: "Papier fictif", category },
      { name: "papier.pdf", bytes: await readFile("tests/fixtures/contrat-fictif.pdf") },
      "owner",
    );

  it("éteint par défaut ; coché, l'échéance est proposée ; la santé ne part jamais ; décoché, plus rien ne part", async () => {
    const identity = await paper("identite");
    const health = await paper("sante");
    const before = ai.requests.length;
    expect((await getAiSettings(db.pool)).readIdentityDocuments).toBe(false);
    expect(await mayBeRead(db.pool, "identite")).toBe(false);
    expect(await readDocumentWithClaude(db.pool, deps(), identity, "owner", today)).toMatchObject({
      status: "skipped",
      reason: expect.stringContaining("Réglages › Documents"),
    });
    expect(ai.requests.length).toBe(before);

    await updateAiSettings(db.pool, { readIdentityDocuments: true }, "owner");
    expect(await mayBeRead(db.pool, "identite")).toBe(true);
    ai.queue.push(reading({ title: "Carte fictive", category: "identite", expiresOn: "2031-05-04", project: "", folder: "", people: [] }));
    expect((await readDocumentWithClaude(db.pool, deps(), identity, "owner", today)).status).toBe("done");
    expect(await getDocumentInsight(db.pool, keyring, identity)).toMatchObject({
      suggestedExpiresOn: "2031-05-04",
      suggestedCategory: "identite",
    });
    // La date est proposée, pas appliquée : c'est Alex qui l'accepte sur la fiche.
    expect((await getDocument(db.pool, identity, keyring))!.expiresOn).toBeNull();
    // Le changement de réglage est au journal d'audit.
    expect(
      (await db.pool.query(`SELECT details FROM audit_log WHERE action = 'ai.settings_updated' ORDER BY at DESC LIMIT 1`)).rows[0].details,
    ).toMatchObject({ readIdentityDocuments: true });

    // La santé : jamais, réglage coché ou non.
    const sent = ai.requests.length;
    expect(await mayBeRead(db.pool, "sante")).toBe(false);
    expect(await readDocumentWithClaude(db.pool, deps(), health, "owner", today)).toMatchObject({
      status: "skipped",
      reason: "les documents de santé ne partent jamais chez Claude",
    });

    await updateAiSettings(db.pool, { readIdentityDocuments: false }, "owner");
    expect((await readDocumentWithClaude(db.pool, deps(), identity, "owner", today)).status).toBe("skipped");
    expect(ai.requests.length).toBe(sent);
  });
});
