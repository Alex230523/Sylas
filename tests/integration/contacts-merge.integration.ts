import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { linkItems, listLinks } from "@/lib/items/links";
import { listNotifications } from "@/lib/notifications/notifications";
import { addInteractionNote, listInteractions } from "@/domains/crm/interactions";
import { createPerson, getPerson, listPeople, updatePerson, type Person } from "@/domains/crm/people";
import { addRelationship, listRelationships } from "@/domains/crm/relationships";
import {
  decideDuplicate,
  KEPT_ON_MERGED,
  listDuplicateCandidates,
  listMerges,
  mergePeople,
  MERGED_REFERENCES,
  personHistory,
  undoMerge,
} from "@/domains/crm/merge";
import { pullContacts, pushContactOutbox } from "@/domains/crm/sync";
import { parseVCard } from "@/domains/crm/vcard";
import { createTask } from "@/domains/tasks/tasks";
import { connectContacts, CONTACTS_CONNECTOR_ID } from "@/connectors/contacts-accounts";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeContactsServer, sampleCard } from "../support/fake-contacts";

/**
 * Plan unique 35 : doublons et fusion avec accord, contre un faux serveur CardDAV (carnet de test).
 * Données FICTIVES (example.test).
 */
let db: TestDatabase;
let server: FakeContactsServer;
let book: string;
const keyring = parseKeyring(`test:${generateKey()}`);
const actor = `connector:${CONTACTS_CONNECTOR_ID}` as const;

const pull = () => withTransaction(db.pool, (client) => pullContacts(client, CONTACTS_CONNECTOR_ID, server, { actor }));
const push = () => pushContactOutbox(db.pool, CONTACTS_CONNECTOR_ID, async () => server, { actor });
async function byName(name: string): Promise<Person> {
  const found = (await listPeople(db.pool, { q: name })).find((p) => p.displayName === name);
  if (!found) throw new Error(`introuvable : ${name}`);
  return found;
}
const hrefOf = async (id: string) =>
  (await db.pool.query<{ href: string | null }>(`SELECT href FROM crm_people WHERE item_id = $1`, [id])).rows[0]!.href;
const promisedTo = async () => (await db.pool.query<{ id: string }>("SELECT person_id AS id FROM commitments")).rows[0]!.id;

beforeAll(async () => {
  db = await createTestDatabase("contacts_merge");
  server = new FakeContactsServer();
  book = server.addBook("card", "Carnet de test");
  server.putDirectly(
    book,
    "lea-1.vcf",
    sampleCard({
      uid: "lea-1",
      given: "Léa",
      family: "Exemple",
      emails: ["Lea.Exemple+club@gmail.com"],
      extra: ["TEL;type=CELL:0470 12 34 56", "NOTE:Rencontrée au club"],
    }),
  );
  server.putDirectly(
    book,
    "lea-2.vcf",
    sampleCard({
      uid: "lea-2",
      given: "Lea",
      family: "Exemple",
      org: "Club Exemple",
      emails: ["leaexemple@gmail.com"],
      birthday: "1991-04-02",
      extra: ["TEL;type=HOME:+32 2 555 01 02", "X-CUSTOM:gardé"],
    }),
  );
  // Un foyer : même fixe, deux personnes.
  server.putDirectly(book, "tom.vcf", sampleCard({ uid: "tom", given: "Tom", family: "Voisin", extra: ["TEL;type=HOME:02 555 99 88"] }));
  server.putDirectly(book, "ana.vcf", sampleCard({ uid: "ana", given: "Ana", family: "Voisin", extra: ["TEL;type=HOME:+3225559988"] }));
  await connectContacts(
    db.pool,
    keyring,
    { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
    "owner",
    {},
    async () => server,
  );
  await pull();
});

afterAll(async () => {
  await db?.drop();
});

beforeEach(() => {
  server.failWrites = null;
  server.loseNextResponse = false;
});

describe("création manuelle et aller-retour iCloud (carnet de test)", () => {
  it("une fiche créée dans SYLAS part vers iCloud, puis une modification faite « sur l'iPhone » revient", async () => {
    const created = await createPerson(
      db.pool,
      { givenName: "Noé", familyName: "Essai", emails: [{ label: null, value: "noe@example.test" }] },
      "owner",
    );
    expect(created.syncState).toBe("pending_create");
    expect(await push()).toMatchObject({ pushed: 1 });
    const href = (await hrefOf(created.id))!;
    expect(parseVCard(server.card(href)!.vcard).emails[0]?.value).toBe("noe@example.test");
    server.putDirectly(
      book,
      href.slice(book.length),
      server.card(href)!.vcard.replace("FN:Noé Essai", "FN:Noé Essai").replace("N:Essai;Noé;;;", "N:Essai-Modifié;Noé;;;"),
    );
    await pull();
    expect((await getPerson(db.pool, created.id))!.familyName).toBe("Essai-Modifié");
  });
});

describe("doublons", () => {
  it("adresse normalisée et numéro international ; un fixe partagé n'est qu'un indice", async () => {
    const candidates = await listDuplicateCandidates(db.pool, "2026-12-20");
    const names = (c: (typeof candidates)[number]) =>
      c.people
        .map((p) => p.displayName)
        .sort()
        .join(" / ");
    const lea = candidates.find((c) => names(c) === "Lea Exemple / Léa Exemple")!;
    expect(lea.strength).toBe("strong");
    expect(lea.hints).toEqual(
      expect.arrayContaining([{ kind: "email", value: "leaexemple@gmail.com" }, expect.objectContaining({ kind: "name" })]),
    );
    const home = candidates.find((c) => names(c) === "Ana Voisin / Tom Voisin")!;
    expect(home.strength).toBe("check");
    expect(home.hints).toEqual([{ kind: "shared_phone", value: "+3225559988" }]);
  });

  it("ignorer une paire ne la repropose plus ; la reporter la cache jusqu'à sa date", async () => {
    const tom = await byName("Tom Voisin");
    const ana = await byName("Ana Voisin");
    await decideDuplicate(db.pool, { a: tom.id, b: ana.id, decision: "postponed" }, "owner", "2026-12-20");
    expect((await listDuplicateCandidates(db.pool, "2026-12-21")).some((c) => c.people.some((p) => p.id === tom.id))).toBe(false);
    expect((await listDuplicateCandidates(db.pool, "2027-02-01")).some((c) => c.people.some((p) => p.id === tom.id))).toBe(true);
    await decideDuplicate(db.pool, { a: ana.id, b: tom.id, decision: "ignored" }, "owner");
    expect((await listDuplicateCandidates(db.pool, "2030-01-01")).some((c) => c.people.some((p) => p.id === tom.id))).toBe(false);
  });
});

describe("fusion avec accord", () => {
  let keepId: string;
  let dropId: string;
  let mergeId: string;

  it("sans second accord, la fiche en double reste dans iCloud, et la synchronisation ne la fait pas revenir", async () => {
    const keep = await byName("Léa Exemple");
    const drop = await byName("Lea Exemple");
    keepId = keep.id;
    dropId = drop.id;
    // Ce qui est relié à la fiche en double : un échange noté, une relation, une tâche.
    await addInteractionNote(
      db.pool,
      drop.id,
      { kind: "call", note: "Appel (exemple)", occurredAt: new Date("2026-12-01T10:00:00Z") },
      "owner",
    );
    const tom = await byName("Tom Voisin");
    await addRelationship(db.pool, drop.id, { otherId: tom.id, kind: "ami", label: null }, "owner");
    const task = await createTask(db.pool, { title: "Rappeler Léa (exemple)" }, "owner");
    await linkItems(db.pool, { fromItemId: task.id, toItemId: drop.id, relation: "involves" }, "owner");

    // Une promesse faite à cette personne (V7 12C) ; son texte est chiffré, il ne compte pas ici.
    await db.pool.query(`INSERT INTO commitments (owner, status, content_encrypted, person_id) VALUES ('moi', 'open', 'x', $1)`, [drop.id]);

    const result = await mergePeople(db.pool, { keepId, dropId, choices: { givenName: "keep" } }, "owner");
    mergeId = result.mergeId;
    expect(result.already).toBe(false);
    const merged = (await getPerson(db.pool, keepId))!;
    expect(merged.givenName).toBe("Léa");
    expect(merged.organization).toBe("Club Exemple");
    expect(merged.birthday).toEqual({ month: 4, day: 2, year: 1991 });
    // Les adresses et numéros s'additionnent sans doublon (adresse Gmail normalisée).
    expect(merged.emails).toHaveLength(1);
    expect(merged.phones.map((p) => p.value)).toEqual(["0470 12 34 56", "+32 2 555 01 02"]);
    // Identifiants liés : échange, relation et tâche passent sur la fiche gardée.
    expect((await listInteractions(db.pool, keepId)).some((i) => i.note === "Appel (exemple)")).toBe(true);
    expect((await listRelationships(db.pool, keepId)).map((r) => r.other.name)).toContain("Tom Voisin");
    expect((await listLinks(db.pool, keepId)).some((l) => l.item.id === task.id)).toBe(true);
    expect(await promisedTo()).toBe(keepId);
    expect(await getPerson(db.pool, dropId)).toBeUndefined();
    // Rien n'est supprimé chez iCloud ; la fiche gardée y part fusionnée.
    expect(await push()).toMatchObject({ pushed: 1 });
    expect(server.card(`${book}lea-2.vcf`)).toBeDefined();
    const keptCard = parseVCard(server.card(`${book}lea-1.vcf`)!.vcard);
    expect(keptCard.organization).toBe("Club Exemple");
    // La carte en double change sur l'iPhone : elle reste écartée.
    server.putDirectly(
      book,
      "lea-2.vcf",
      sampleCard({ uid: "lea-2", given: "Lea", family: "Exemple", emails: ["leaexemple@gmail.com"], extra: ["NOTE:modifiée"] }),
    );
    await pull();
    expect(await getPerson(db.pool, dropId)).toBeUndefined();
    expect((await listPeople(db.pool, { q: "Exemple" })).map((p) => p.displayName)).toEqual(["Léa Exemple"]);
    // Le même accord envoyé deux fois rend la même fusion (reprise après coupure).
    expect(await mergePeople(db.pool, { keepId, dropId }, "owner")).toEqual({ mergeId, already: true });
    expect((await listMerges(db.pool, keepId))[0]).toMatchObject({ id: mergeId, role: "kept", otherId: dropId, remoteDelete: false });
    expect((await personHistory(db.pool, keepId)).map((h) => h.type)).toContain("crm.person_merged");
  });

  it("annuler : la fiche revient avec ses liens, la fiche gardée retrouve ses champs (et iCloud aussi)", async () => {
    await undoMerge(db.pool, mergeId, "owner");
    expect(await promisedTo()).toBe(dropId);
    const drop = (await getPerson(db.pool, dropId))!;
    expect(drop.displayName).toBe("Lea Exemple");
    expect((await listInteractions(db.pool, dropId)).some((i) => i.note === "Appel (exemple)")).toBe(true);
    expect((await listRelationships(db.pool, dropId)).map((r) => r.other.name)).toContain("Tom Voisin");
    expect((await listLinks(db.pool, keepId)).some((l) => l.item.kind === "task")).toBe(false);
    const keep = (await getPerson(db.pool, keepId))!;
    expect(keep.organization).toBeNull();
    expect(keep.phones).toHaveLength(1);
    await push();
    expect(parseVCard(server.card(`${book}lea-1.vcf`)!.vcard).organization).toBeNull();
    await expect(undoMerge(db.pool, mergeId, "owner")).rejects.toThrow("déjà annulée");
  });

  it("avec le second accord, la fiche en double est supprimée d'iCloud ; annuler la recrée", async () => {
    await pull();
    const result = await mergePeople(db.pool, { keepId, dropId, deleteRemote: true }, "owner");
    expect(await push()).toMatchObject({ pushed: 2 });
    expect(server.card(`${book}lea-2.vcf`)).toBeUndefined();
    await undoMerge(db.pool, result.mergeId, "owner");
    expect((await getPerson(db.pool, dropId))!.syncState).toBe("pending_create");
    await push();
    expect(parseVCard(server.card(`${book}lea-2.vcf`)!.vcard).uid).toBe("lea-2");
    await pull();
    expect((await getPerson(db.pool, dropId))!.syncState).toBe("synced");
  });

  it("conflit d'ETag : la carte en double modifiée sur l'iPhone n'est pas supprimée, Alex est prévenu, la fusion tient", async () => {
    const result = await mergePeople(db.pool, { keepId, dropId, deleteRemote: true }, "owner");
    // L'iPhone modifie la carte en double avant l'envoi de la suppression.
    server.putDirectly(book, "lea-2.vcf", sampleCard({ uid: "lea-2", given: "Lea", family: "Exemple", extra: ["NOTE:modifiée ailleurs"] }));
    const outcome = await push();
    expect(outcome.conflict).toBe(1);
    expect(server.card(`${book}lea-2.vcf`)).toBeDefined();
    const notes = await listNotifications(db.pool, { limit: 20 });
    expect(notes.some((n) => n.title.startsWith("Contacts : changement non appliqué"))).toBe(true);
    await pull();
    expect(await getPerson(db.pool, dropId)).toBeUndefined();
    await undoMerge(db.pool, result.mergeId, "owner");
    await push();
    await pull();
  });

  it("une interruption au milieu ne laisse rien à moitié : la fusion entière est annulée", async () => {
    // Un numéro illisible côté fiche en double fait échouer l'enregistrement de la fiche fusionnée, APRÈS les déplacements.
    await db.pool.query(`UPDATE crm_people SET phones = '[{"label":null,"value":"pas un numéro"}]'::jsonb WHERE item_id = $1`, [dropId]);
    const before = await listInteractions(db.pool, dropId);
    await expect(mergePeople(db.pool, { keepId, dropId }, "owner")).rejects.toThrow();
    expect(await listInteractions(db.pool, dropId)).toEqual(before);
    expect(await getPerson(db.pool, dropId)).toBeDefined();
    expect((await db.pool.query(`SELECT 1 FROM crm_merges WHERE merged_item_id = $1 AND undone_at IS NULL`, [dropId])).rowCount).toBe(0);
    await db.pool.query(`UPDATE crm_people SET phones = '[]'::jsonb WHERE item_id = $1`, [dropId]);
  });

  it("une fiche suivie par le dossier Santé n'est jamais absorbée ; l'inverse reste possible", async () => {
    await db.pool.query(`INSERT INTO health_practitioners (person_item_id) VALUES ($1)`, [dropId]);
    await expect(mergePeople(db.pool, { keepId, dropId }, "owner")).rejects.toThrow("module protégé");
    const result = await mergePeople(db.pool, { keepId: dropId, dropId: keepId }, "owner");
    await undoMerge(db.pool, result.mergeId, "owner");
    await db.pool.query(`DELETE FROM health_practitioners WHERE person_item_id = $1`, [dropId]);
  });

  it("annuler est refusé si la fiche gardée a changé depuis", async () => {
    const result = await mergePeople(db.pool, { keepId, dropId }, "owner");
    await updatePerson(db.pool, keepId, { jobTitle: "Trésorière (exemple)" }, "owner");
    await expect(undoMerge(db.pool, result.mergeId, "owner")).rejects.toThrow("a changé depuis la fusion");
  });
});

describe("schéma", () => {
  it("toute colonne qui désigne une personne est suivie par la fusion, ou laissée exprès", async () => {
    const rows = await db.pool.query<{ table_name: string; column_name: string }>(
      `SELECT kcu.table_name, kcu.column_name
         FROM information_schema.referential_constraints rc
         JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = rc.constraint_name AND kcu.constraint_schema = rc.constraint_schema
         JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = rc.unique_constraint_name AND ccu.constraint_schema = rc.unique_constraint_schema
        WHERE (ccu.table_name = 'crm_people' OR (ccu.table_name = 'items' AND kcu.column_name ~ '(person|contact|practitioner|other_item)'))
          AND kcu.table_schema = 'public'`,
    );
    const known = new Set<string>([...MERGED_REFERENCES, ...KEPT_ON_MERGED]);
    const unknown = rows.rows.map((r) => `${r.table_name}.${r.column_name}`).filter((c) => !known.has(c));
    expect(unknown).toEqual([]);
  });
});
