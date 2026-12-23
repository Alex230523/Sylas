import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createItem } from "@/lib/items/items";
import { setModuleEnabled } from "@/lib/modules/settings";
import { receiveThreads } from "@/domains/messages/bridge";
import { relayBatchInput } from "@/domains/messages/threads";
import { createPerson, updatePerson } from "@/domains/crm/people";
import { addSkill, removeSkill } from "@/domains/crm/skills";
import { searchDirectory } from "@/domains/crm/directory";
import { recordEncounter } from "@/domains/crm/encounters";
import { createOrganization } from "@/domains/crm/organizations";
import { linkOrganizationToProject } from "@/domains/crm/identities";
import { addRelationship } from "@/domains/crm/relationships";
import { storeInVault } from "@/domains/documents/documents";
import { interpret } from "@/domains/search/interpret";
import { runSearch } from "@/domains/search/universal";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Recherche universelle (Communication V7, 12.3 et C3) sur des données fictives : les quatre cas du cahier, les
 * questions du carnet, et les droits (conversation privée, document de santé, module coupé) qui n'apparaissent ni
 * dans les résultats ni dans les compteurs. « Aucun résultat » et « impossible de vérifier » restent distincts.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
const TODAY = "2026-12-22";
const CONTEXTS = [
  { id: "tigerstorm", label: "Tigerstorm" },
  { id: "pret", label: "Prêt" },
];
const ask = (question: string) => runSearch(db.pool, keyring, interpret(question, TODAY, CONTEXTS), CONTEXTS);
const titles = (answer: Awaited<ReturnType<typeof ask>>, source: string) =>
  answer.sources.find((s) => s.source === source)!.hits.map((h) => h.title);

let n = 0;
async function mail(input: {
  subject: string;
  body: string;
  at: string;
  folder?: "inbox" | "sent";
  thread?: string;
  type?: string;
  to?: string;
  connector?: string;
}) {
  n++;
  const item = await createItem(db.pool, { kind: "mail", title: input.subject, source: "gmail-r", externalId: `r-${n}` }, owner);
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, to_addresses, subject, snippet, body_text, received_at, is_read)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, '', $10, $11, true)`,
    [
      item.id,
      input.connector ?? "gmail-r",
      `p-${n}`,
      input.thread ?? `fil-${n}`,
      input.folder ?? "inbox",
      input.folder === "sent" ? "Alex" : "Fournisseur Fictif",
      input.folder === "sent" ? "alex@example.test" : "fournisseur@example.test",
      JSON.stringify([
        {
          name: input.to ?? "Alex",
          address: input.to ? `${input.to.toLowerCase().replace(/\s+/g, ".")}@example.test` : "alex@example.test",
        },
      ]),
      input.subject,
      input.body,
      input.at,
    ],
  );
  if (input.type)
    await db.pool.query(
      `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary) VALUES ($1, 'done', $2, 1, 'rules', 'Résumé')`,
      [item.id, input.type],
    );
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("recherche");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('gmail-r', 'gmail', 'Gmail fictif', true, '{}'), ('gmail-aveugle', 'gmail', 'Autre', true, '{}')`,
  );
  // 1. Chargeurs de fauteuils : deux mails, le plus récent doit sortir.
  await mail({ subject: "Chargeurs des fauteuils", body: "Les chargeurs de fauteuils arrivent mardi.", at: "2026-11-02T10:00:00Z" });
  await mail({
    subject: "Re: chargeurs",
    body: "Finalement les chargeurs pour les fauteuils sont livrés jeudi.",
    at: "2026-12-10T10:00:00Z",
  });
  // 2. Factures du trimestre : une au-dessus de 500 €, une en dessous, une sans montant, une hors période.
  await mail({ subject: "Facture salle", body: "Montant à payer : 650,00 €", at: "2026-11-15T09:00:00Z", type: "facture" });
  await mail({ subject: "Facture eau", body: "Montant à payer : 45,00 €", at: "2026-11-20T09:00:00Z", type: "facture" });
  await mail({
    subject: "Facture mystère",
    body: "Votre facture est dans votre espace client.",
    at: "2026-12-01T09:00:00Z",
    type: "facture",
  });
  await mail({ subject: "Facture ancienne", body: "Montant à payer : 900,00 €", at: "2026-08-01T09:00:00Z", type: "facture" });
  // 3. Réunion proposée sans réponse ; une autre, avec ma réponse dans le fil.
  await mail({
    subject: "Invitation : réunion du comité",
    body: "Je vous propose une réunion jeudi.",
    at: "2026-12-12T09:00:00Z",
    thread: "fil-reu-1",
  });
  await mail({ subject: "Rendez-vous parents", body: "Un rendez-vous lundi ?", at: "2026-12-11T09:00:00Z", thread: "fil-reu-2" });
  await mail({ subject: "Re: Rendez-vous parents", body: "Oui, lundi.", at: "2026-12-11T12:00:00Z", thread: "fil-reu-2", folder: "sent" });
  // 4. Demandes de sponsoring : une sans réponse, une avec réponse.
  await mail({
    subject: "Demande de sponsoring",
    body: "Seriez-vous partenaire de notre tournoi ? (sponsoring)",
    at: "2026-12-01T09:00:00Z",
    thread: "sp-1",
    folder: "sent",
    to: "Brasserie Fictive",
  });
  await mail({
    subject: "Demande de sponsoring",
    body: "Sponsoring de la saison",
    at: "2026-12-02T09:00:00Z",
    thread: "sp-2",
    folder: "sent",
    to: "Garage Fictif",
  });
  await mail({ subject: "Re: Demande de sponsoring", body: "Avec plaisir.", at: "2026-12-03T09:00:00Z", thread: "sp-2" });

  // Messages : une conversation ordinaire, une privée (jamais lue), une qui attend ma réponse.
  await receiveThreads(
    db.pool,
    keyring,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "compte-recherche",
      backfill: false,
      chats: [
        { id: "c-lou", type: "single", title: "Lou Fictive" },
        { id: "c-secret", type: "single", title: "Fil privé" },
      ],
      items: [
        {
          chat: "c-lou",
          id: "m1",
          outgoing: false,
          sender: "Lou",
          timestamp: "2026-12-15T10:00:00Z",
          sortKey: "1",
          text: "Tu as les chargeurs des fauteuils ? On fait une réunion samedi ?",
        },
        {
          chat: "c-secret",
          id: "m2",
          outgoing: false,
          sender: "X",
          timestamp: "2026-12-15T11:00:00Z",
          sortKey: "2",
          text: "Chargeurs des fauteuils secrets",
        },
      ],
    }),
    owner,
  );
  await db.pool.query(
    `UPDATE message_threads SET private_mode = true WHERE id = (SELECT thread_id FROM message_entries ORDER BY sort_key DESC LIMIT 1)`,
  );

  // Carnet : rencontre à Bruxelles en novembre, organisation liée à deux projets, une relation.
  const camille = await createPerson(db.pool, { givenName: "Camille", familyName: "Exemple", inICloud: false }, owner);
  const sam = await createPerson(db.pool, { givenName: "Sam", familyName: "Fictif", inICloud: false }, owner);
  await recordEncounter(
    db.pool,
    { personIds: [camille.id], occurredAt: "2026-11-14T15:00:00+01:00", place: "Bruxelles, salle omnisports" },
    owner,
  );
  await recordEncounter(db.pool, { personIds: [sam.id], occurredAt: "2026-11-20T15:00:00+01:00", place: "Namur" }, owner);
  const org = await createOrganization(db.pool, { name: "Fondation Fictive" }, owner);
  await linkOrganizationToProject(db.pool, { organizationId: org.id, contextId: "tigerstorm", relation: "sponsor" }, owner);
  await linkOrganizationToProject(db.pool, { organizationId: org.id, contextId: "pret", relation: "partenaire" }, owner);
  await addRelationship(db.pool, camille.id, { otherId: sam.id, kind: "ami" }, owner);

  // Documents : une facture ordinaire, un document de santé (jamais cherché).
  const pdf = await readFile("tests/fixtures/contrat-fictif.pdf");
  await storeInVault(
    db.pool,
    keyring,
    { title: "Chargeurs fauteuils — bon de commande", category: "facture", documentDate: "2026-12-05" },
    { name: "a.pdf", bytes: pdf },
    owner,
  );
  await storeInVault(
    db.pool,
    keyring,
    { title: "Chargeurs fauteuils — certificat médical", category: "sante", documentDate: "2026-12-05" },
    { name: "b.pdf", bytes: pdf },
    owner,
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("les quatre cas du cahier (12.3)", () => {
  it("le dernier mail sur les chargeurs de fauteuils, avec un extrait", async () => {
    const answer = await ask("Retrouve le dernier mail concernant les chargeurs de fauteuils");
    const mails = answer.sources.find((s) => s.source === "mails")!;
    expect(mails.hits).toHaveLength(1);
    expect(mails.hits[0]).toMatchObject({ title: "Re: chargeurs", date: "2026-12-10" });
    expect(mails.hits[0]!.excerpt).toContain("chargeurs pour les fauteuils");
    expect(answer.answer).toBe("Le plus récent : « Re: chargeurs » (2026-12-10).");
  });

  it("factures du trimestre au-dessus de 500 € : bornes vérifiables, montant incertain à part", async () => {
    const answer = await ask("Factures de ce trimestre au-dessus de 500 €");
    const mails = answer.sources.find((s) => s.source === "mails")!;
    expect(mails.hits.map((h) => [h.title, h.detail])).toEqual([["Facture salle", "Montant à payer : 650 €"]]);
    expect(mails.unsure.map((h) => h.title)).toEqual(["Facture mystère"]);
    // Le montant d'un document n'est pas lu : la facture du trimestre est montrée à vérifier, jamais comptée.
    expect(answer.sources.find((s) => s.source === "documents")).toMatchObject({ status: "unavailable" });
    expect(answer.sources.find((s) => s.source === "documents")!.unsure.map((h) => h.title)).toEqual([
      "Chargeurs fauteuils — bon de commande",
    ]);
    expect(answer.answer).toContain("1 résultat : 1 dans Mails. 2 autres à vérifier (montant non précisé).");
  });

  it("réunions proposées sans ma réponse : rapprochées avec mes envois ; un compte sans envois relevés est signalé", async () => {
    const answer = await ask("Réunions proposées auxquelles je n'ai pas répondu");
    expect(titles(answer, "mails")).toEqual(["Invitation : réunion du comité"]);
    expect(titles(answer, "messages")).toEqual(["Lou Fictive"]);
    await mail({ subject: "Réunion de bureau", body: "Une réunion vendredi ?", at: "2026-12-13T09:00:00Z", connector: "gmail-aveugle" });
    const blind = await ask("Réunions proposées auxquelles je n'ai pas répondu");
    expect(blind.sources.find((s) => s.source === "mails")).toMatchObject({
      status: "partial",
      note: expect.stringMatching(/envoyés de certains comptes/),
    });
  });

  it("partenaires sans réponse à mes demandes de sponsoring : les fils, sans conclusion certaine", async () => {
    const answer = await ask("Quels partenaires n'ont pas répondu à mes demandes de sponsoring ?");
    const mails = answer.sources.find((s) => s.source === "mails")!;
    expect(mails.hits.map((h) => h.title)).toEqual(["À Brasserie Fictive : Demande de sponsoring"]);
    expect(mails.note).toMatch(/autre canal/);
  });
});

describe("questions du carnet (C3)", () => {
  it("croisés à Bruxelles le mois dernier, d'après les rencontres confirmées avec lieu", async () => {
    const answer = await ask("Qui ai-je croisé à Bruxelles le mois dernier ?");
    expect(answer.sources).toHaveLength(1);
    expect(answer.sources[0]!.hits.map((h) => [h.title, h.detail])).toEqual([
      ["Camille Exemple", "Croisé le 2026-11-14 · Bruxelles, salle omnisports"],
    ]);
  });

  it("langue : impossible de vérifier, ce n'est pas une absence", async () => {
    const answer = await ask("Qui parle néerlandais parmi les contacts de Tigerstorm ?");
    expect(answer.sources[0]).toMatchObject({ status: "unavailable", hits: [] });
    expect(answer.answer).toMatch(/impossible de tout vérifier/);
  });

  it("langue (08B) : les fiches renseignées répondent, dans le périmètre du projet", async () => {
    const camille = (await searchDirectory(db.pool, { q: "Camille Exemple", limit: 1 })).people[0]!;
    const sam = (await searchDirectory(db.pool, { q: "Sam Fictif", limit: 1 })).people[0]!;
    await updatePerson(db.pool, camille.id, { languages: ["Néerlandais", "Français"], contextId: "tigerstorm" }, owner);
    await updatePerson(db.pool, sam.id, { languages: ["néerlandais"] }, owner);
    const answer = await ask("Qui parle néerlandais parmi les contacts de Tigerstorm ?");
    expect(answer.sources[0]).toMatchObject({ status: "ok" });
    expect(answer.sources[0]!.note).toMatch(/2 fiches/);
    // Sam parle néerlandais mais n'est pas dans Tigerstorm : il n'est pas compté.
    expect(answer.sources[0]!.hits.map((h) => [h.title, h.detail])).toEqual([["Camille Exemple", "Parle Néerlandais, Français"]]);
    const everyone = await runSearch(db.pool, keyring, interpret("Qui parle neerlandais ?", TODAY, CONTEXTS), CONTEXTS);
    expect(everyone.sources[0]!.hits.map((h) => h.title).sort()).toEqual(["Camille Exemple", "Sam Fictif"]);
    await updatePerson(db.pool, camille.id, { languages: [], contextId: null }, owner);
    await updatePerson(db.pool, sam.id, { languages: [] }, owner);
  });

  it("compétence (09D) : le motif est dit, la disponibilité reste inconnue", async () => {
    expect((await ask("Qui peut m'aider en fundraising ?")).sources[0]).toMatchObject({ status: "unavailable", hits: [] });
    const camille = (await searchDirectory(db.pool, { q: "Camille Exemple", limit: 1 })).people[0]!;
    const { id } = await addSkill(db.pool, { personId: camille.id, label: "Levée de fonds", context: "gala fictif" }, owner);
    const [contacts] = (await ask("Qui peut m’aider en fundraising ?")).sources;
    expect(contacts!.hits.map((h) => [h.title, h.detail])).toEqual([
      ["Camille Exemple", "Levée de fonds : renseignée (gala fictif) · disponibilité inconnue"],
    ]);
    await removeSkill(db.pool, id, owner);
  });

  it("organismes liés à deux projets : liens vérifiés comptés", async () => {
    const answer = await ask("Quels organismes sont liés à deux de mes projets ?");
    expect(answer.sources[0]!.hits).toEqual([
      expect.objectContaining({ title: "Fondation Fictive", detail: "Prêt (partenaire), Tigerstorm (sponsor)" }),
    ]);
  });

  it("qui peut me présenter : lien connu, capacité inconnue", async () => {
    const answer = await ask("Qui peut me présenter à Camille Exemple ?");
    expect(answer.sources[0]!.hits.map((h) => [h.title, h.detail])).toEqual([["Sam Fictif", "lien connu : ami"]]);
    expect(answer.sources[0]!.note).toMatch(/reste inconnu/);
  });
});

describe("droits", () => {
  it("conversation privée et document de santé : ni résultat, ni compteur ; module coupé : pas cherché", async () => {
    const answer = await ask("chargeurs fauteuils");
    expect(titles(answer, "messages")).toEqual(["Lou Fictive"]);
    expect(titles(answer, "documents")).toEqual(["Chargeurs fauteuils — bon de commande"]);
    expect(JSON.stringify(answer)).not.toMatch(/secrets|médical/);
    await setModuleEnabled(db.pool, "messages", false, owner);
    const off = await ask("chargeurs fauteuils");
    expect(off.sources.find((s) => s.source === "messages")).toMatchObject({ status: "off", hits: [] });
    await setModuleEnabled(db.pool, "messages", true, owner);
  });

  it("rien trouvé et tout lu : « Aucun résultat » ; rien n'est écrit", async () => {
    const before = (await db.pool.query(`SELECT count(*)::int AS n FROM events`)).rows[0].n;
    const answer = await ask("mails sur la trottinette volante");
    expect(answer.answer).toBe("Aucun résultat dans ce qui a été cherché.");
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM events`)).rows[0].n).toBe(before);
  });
});
