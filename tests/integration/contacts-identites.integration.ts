import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPerson } from "@/domains/crm/people";
import { addRelationship } from "@/domains/crm/relationships";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import {
  addAffiliation,
  addIdentity,
  addLink,
  addPersonRole,
  archiveRelationType,
  attachMention,
  createMention,
  createRelationType,
  decideLink,
  endAffiliation,
  endOrganizationProject,
  followedOrganizations,
  linkOrganizationToProject,
  listAffiliations,
  listIdentities,
  listPersonLinks,
  listPersonRoles,
  listRelationTypes,
  resolveCorrespondent,
} from "@/domains/crm/identities";
import { lastConfirmedEncounter, listParticipants, setParticipation } from "@/domains/calendar/participants";
import { listCategories, mailCategories, setMailCategories } from "@/domains/mail/categories";
import { createItem } from "@/lib/items/items";
import { runAction } from "@/actions/run";
import { createTestDatabase, MIGRATIONS_DIR, type TestDatabase } from "../support/database";

/**
 * Identités et liens du carnet (Communication V7, étape 02 : C1, C7, C8, C10, M5, M8), contre une vraie
 * base et des données fictives : liens orientés lus dans les deux sens, filiation sans boucle, suggestions
 * qui attendent Alex, homonymes jamais confondus, organisations suivies par projet seulement, présence et
 * rencontre distinctes d'une invitation, occurrence par occurrence, reprises idempotentes, fusion suivie.
 */
let db: TestDatabase;
const person = async (givenName: string, familyName: string, extra: Record<string, unknown> = {}) =>
  (await createPerson(db.pool, { givenName, familyName, inICloud: false, ...extra }, "owner")).id;

beforeAll(async () => {
  db = await createTestDatabase("contacts_identites");
});
afterAll(async () => {
  await db?.drop();
});

describe("Catalogues et reprises", () => {
  it("les types de M8 et les 22 catégories sont là, une fois", async () => {
    const types = await listRelationTypes(db.pool);
    expect(new Set(types.map((t) => t.family))).toEqual(
      new Set([
        "famille",
        "personnelle",
        "professionnelle",
        "commerciale",
        "associative",
        "sportive",
        "academique",
        "reseau",
        "administrative",
      ]),
    );
    expect(types.find((t) => t.id === "parent")).toMatchObject({ reverseId: "enfant", symmetric: false });
    const categories = await listCategories(db.pool);
    expect(categories).toHaveLength(22);
    // Les catégories de la vie privée gardent les identifiants du calendrier.
    expect(categories.filter((c) => c.section === "vie-privee").map((c) => c.id)).toEqual([
      "famille",
      "amis",
      "couple",
      "foyer",
      "vacances",
      "sport",
    ]);
  });

  it("reprises rejouées : affiliations depuis le champ Organisation et catégories des mails triés, sans doublon", async () => {
    const lea = await person("Léa", "Fictive", { organization: "Club Fictif ASBL", jobTitle: "Trésorière" });
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-fictif', 'gmail', 'Gmail fictif', true, '{"address":"a@example.test"}')`,
    );
    const mail = await createItem(
      db.pool,
      { kind: "mail", title: "Facture fictive", source: "mail-fictif", externalId: "f1" },
      "connector:mail-fictif",
    );
    await db.pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, body_text, received_at)
       VALUES ($1, 'mail-fictif', 'f1', 'inbox', 'Fournisseur', 'factures@example.test', 'Facture', 'Montant fictif', now())`,
      [mail.id],
    );
    await db.pool.query(`INSERT INTO mail_triage (item_id, status, type, urgency, method) VALUES ($1, 'done', 'facture', 2, 'rules')`, [
      mail.id,
    ]);
    const sql = await readFile(path.join(MIGRATIONS_DIR, "202612210811_identites_contacts.sql"), "utf8");
    const inserts = sql.match(/INSERT INTO[\s\S]*?ON CONFLICT[^;]*;/g)!;
    expect(inserts.length).toBeGreaterThanOrEqual(4);
    for (let run = 0; run < 2; run++) for (const statement of inserts) await db.pool.query(statement);
    expect(await listAffiliations(db.pool, { personId: lea })).toEqual([
      expect.objectContaining({ organization: "Club Fictif ASBL", role: "Trésorière", status: "current", source: "icloud" }),
    ]);
    expect((await mailCategories(db.pool, mail.id)).map((c) => c.id)).toEqual(["factures"]);
    expect((await listRelationTypes(db.pool)).filter((t) => t.id === "parent")).toHaveLength(1);
    // Choix d'Alex : la facture est aussi « Subsides et sponsoring », plus « Factures » ; la reprise ne la remet pas.
    await setMailCategories(db.pool, { mailId: mail.id, categoryIds: ["subsides-sponsoring"] }, "owner");
    for (const statement of inserts) await db.pool.query(statement);
    expect((await mailCategories(db.pool, mail.id)).map((c) => c.id)).toEqual(["subsides-sponsoring"]);
  });
});

describe("Liens orientés", () => {
  it("« Camille est la mère de Lou » : un enregistrement, lu dans les deux sens", async () => {
    const camille = await person("Camille", "Fictive");
    const lou = await person("Lou", "Fictif");
    await addLink(db.pool, { from: { personId: camille }, to: { personId: lou }, typeId: "parent" }, "owner");
    expect((await listPersonLinks(db.pool, lou)).map((l) => [l.other.label, l.role])).toEqual([["Camille Fictive", "Parent"]]);
    expect((await listPersonLinks(db.pool, camille)).map((l) => [l.other.label, l.role])).toEqual([["Lou Fictif", "Enfant"]]);
    // Lou parent de Camille : une boucle de filiation, refusée.
    await expect(addLink(db.pool, { from: { personId: lou }, to: { personId: camille }, typeId: "parent" }, "owner")).rejects.toThrow(
      /boucle/,
    );
    await expect(addLink(db.pool, { from: { personId: camille }, to: { personId: lou }, typeId: "enfant" }, "owner")).rejects.toThrow(
      /boucle/,
    );
  });

  it("une suggestion attend Alex ; écartée, elle ne revient pas ; plusieurs contextes pour une même paire", async () => {
    const a = await person("Sam", "Fictif");
    const b = await person("Noa", "Fictive");
    const suggested = await addLink(
      db.pool,
      { from: { personId: a }, to: { personId: b }, typeId: "collegue", source: "suggestion", validation: "suggested" },
      "owner",
    );
    expect(await listPersonLinks(db.pool, a)).toEqual([]);
    expect(await listPersonLinks(db.pool, a, { suggestions: true })).toHaveLength(1);
    await decideLink(db.pool, { id: suggested.id, decision: "rejected" }, "owner");
    await expect(decideLink(db.pool, { id: suggested.id, decision: "validated" }, "owner")).rejects.toThrow(/déjà traitée/);
    expect(await listPersonLinks(db.pool, a, { suggestions: true })).toEqual([]);
    await addLink(
      db.pool,
      { from: { personId: a }, to: { personId: b }, typeId: "collegue", contextId: "tigerstorm", startedOn: "2024-09-01" },
      "owner",
    );
    await addLink(db.pool, { from: { personId: a }, to: { personId: b }, typeId: "ami" }, "owner");
    expect((await listPersonLinks(db.pool, b)).map((l) => l.role).sort()).toEqual(["Ami", "Collègue"]);
  });

  it("un lien venu d'une IA n'est qu'une suggestion, même par la couche d'actions", async () => {
    const a = await person("Eli", "Fictif");
    const b = await person("Mia", "Fictive");
    await runAction(db.pool, { kind: "system", actor: "ai" }, "crm.link.add", {
      from: { personId: a },
      to: { personId: b },
      typeId: "ami",
    });
    expect(await listPersonLinks(db.pool, a)).toEqual([]);
    expect(await listPersonLinks(db.pool, a, { suggestions: true })).toHaveLength(1);
  });

  it("une ancienne relation non orientée reste lue telle quelle, sans sens inventé", async () => {
    const a = await person("Tom", "Fictif");
    const b = await person("Zoé", "Fictive");
    await addRelationship(db.pool, a, { otherId: b, kind: "famille" }, "owner");
    expect(await listPersonLinks(db.pool, a)).toEqual([expect.objectContaining({ origin: "legacy", role: "Famille", typeId: null })]);
    expect(await listPersonLinks(db.pool, b)).toEqual([expect.objectContaining({ origin: "legacy", role: "Famille" })]);
  });

  it("une mention (« mère de Camille ») sans fiche, rattachée plus tard avec ses liens", async () => {
    const camille = (await listPersonLinks(db.pool, (await resolvePersonByName("Lou Fictif"))!))[0]!.other.id;
    const grandMother = await createMention(db.pool, { label: "Mère de Camille" }, "owner");
    await addLink(db.pool, { from: { mentionId: grandMother.id }, to: { personId: camille }, typeId: "parent" }, "owner");
    expect((await listPersonLinks(db.pool, camille)).find((l) => l.other.kind === "mention")).toMatchObject({ role: "Parent" });
    const real = await person("Rose", "Fictive");
    await attachMention(db.pool, { mentionId: grandMother.id, personId: real }, "owner");
    expect((await listPersonLinks(db.pool, real)).map((l) => [l.other.label, l.role])).toEqual([["Camille Fictive", "Enfant"]]);
  });
});

async function resolvePersonByName(title: string) {
  return (await db.pool.query<{ id: string }>("SELECT id FROM items WHERE kind = 'person' AND title = $1", [title])).rows[0]?.id;
}

describe("Rôles par projet et types personnalisés", () => {
  it("un rôle par projet existant ; une catégorie personnelle n'est pas un projet", async () => {
    const p = await person("Ana", "Fictive");
    await addPersonRole(db.pool, { personId: p, typeId: "joueur", contextId: "tigerstorm" }, "owner");
    await addPersonRole(db.pool, { personId: p, typeId: "ami" }, "owner");
    await expect(addPersonRole(db.pool, { personId: p, typeId: "joueur", contextId: "tigerstorm" }, "owner")).rejects.toThrow(
      /existe déjà/,
    );
    await expect(addPersonRole(db.pool, { personId: p, typeId: "ami", contextId: "perso" }, "owner")).rejects.toThrow(/pas un projet/);
    expect((await listPersonRoles(db.pool, p)).map((r) => [r.label, r.contextId])).toEqual([
      ["Joueur", "tigerstorm"],
      ["Ami", null],
    ]);
  });

  it("un type personnalisé orienté ; retiré seulement après réaffectation ; les types de départ restent", async () => {
    const { id } = await createRelationType(db.pool, { family: "personnelle", label: "Parrain", reverseLabel: "Filleul" }, "owner");
    await expect(createRelationType(db.pool, { family: "personnelle", label: "parrain" }, "owner")).rejects.toThrow(/existe déjà/);
    const a = await person("Paul", "Fictif");
    const b = await person("Jade", "Fictive");
    await addLink(db.pool, { from: { personId: a }, to: { personId: b }, typeId: id }, "owner");
    expect((await listPersonLinks(db.pool, a)).map((l) => l.role)).toEqual(["Filleul"]);
    await expect(archiveRelationType(db.pool, { id }, "owner")).rejects.toThrow(/sert encore 1 fois/);
    expect(await archiveRelationType(db.pool, { id, replaceWith: "ami" }, "owner")).toEqual({ archived: true, reassigned: 1 });
    expect((await listPersonLinks(db.pool, a)).map((l) => l.role)).toEqual(["Ami"]);
    await expect(archiveRelationType(db.pool, { id: "ami" }, "owner")).rejects.toThrow(/départ/);
  });
});

describe("Résolution d'un correspondant", () => {
  it("deux homonymes : jamais confondus ; adresse, numéro, identité de plateforme ; plusieurs candidats → choix", async () => {
    const first = await person("Alex", "Homonyme", { emails: [{ label: "perso", value: "alex.h1@example.test" }] });
    const second = await person("Alex", "Homonyme", { phones: [{ label: "mobile", value: "0470 12 34 56" }] });
    expect(await resolveCorrespondent(db.pool, { email: "Alex.H1@example.test" })).toEqual({
      status: "found",
      personId: first,
      via: "email",
    });
    expect(await resolveCorrespondent(db.pool, { phone: "+32 470 12 34 56" })).toEqual({ status: "found", personId: second, via: "phone" });
    await addIdentity(db.pool, { personId: first, platform: "instagram", value: "alex_fictif" }, "owner");
    expect(await resolveCorrespondent(db.pool, { platform: "instagram", value: "ALEX_fictif" })).toMatchObject({
      personId: first,
      via: "identity",
    });
    // Un numéro partagé (un foyer) : deux candidats, Alex choisit.
    await person("Autre", "Foyer", { phones: [{ label: "maison", value: "+32470123456" }] });
    expect(await resolveCorrespondent(db.pool, { phone: "0470/12.34.56" })).toMatchObject({ status: "ambiguous" });
    expect(await resolveCorrespondent(db.pool, { email: "inconnu@example.test" })).toEqual({ status: "none" });
    expect((await listIdentities(db.pool, first)).map((i) => i.platform)).toEqual(["instagram"]);
  });
});

describe("Organisations suivies et affiliations", () => {
  it("suivie seulement par un lien explicite à un projet ; un employeur seul ne suffit pas ; un ancien emploi reste", async () => {
    const worker = await person("Ines", "Fictive", { organization: "Entreprise Fictive" });
    const [affiliation] = await listAffiliations(db.pool, { personId: worker });
    expect(affiliation).toBeUndefined(); // créée après la reprise : la reprise ne court plus, rien d'automatique
    const org = (await db.pool.query<{ id: string }>("SELECT id FROM items WHERE kind = 'organization' AND title = 'Entreprise Fictive'"))
      .rows[0]!.id;
    const { id } = await addAffiliation(
      db.pool,
      { personId: worker, organizationId: org, role: "Comptable", startedOn: "2020-01-01" },
      "owner",
    );
    expect(await followedOrganizations(db.pool)).toEqual([]);
    const link = await linkOrganizationToProject(
      db.pool,
      { organizationId: org, contextId: "tigerstorm", relation: "sponsor", contactPersonId: worker },
      "owner",
    );
    await expect(
      linkOrganizationToProject(db.pool, { organizationId: org, contextId: "perso", relation: "sponsor" }, "owner"),
    ).rejects.toThrow(/pas un projet/);
    expect(await followedOrganizations(db.pool)).toEqual([
      { id: org, name: "Entreprise Fictive", projects: [{ contextId: "tigerstorm", relation: "sponsor" }] },
    ]);
    await endAffiliation(db.pool, { id, endedOn: "2025-12-31" }, "owner");
    await expect(endAffiliation(db.pool, { id, endedOn: "2025-12-31" }, "owner")).rejects.toThrow(/déjà terminée/);
    expect(await listAffiliations(db.pool, { personId: worker })).toEqual([
      expect.objectContaining({ status: "past", endedOn: "2025-12-31" }),
    ]);
    await endOrganizationProject(db.pool, { id: link.id, endedOn: "2026-01-01" }, "owner");
    expect(await followedOrganizations(db.pool)).toEqual([]);
    expect((await db.pool.query("SELECT 1 FROM crm_organizations WHERE item_id = $1", [org])).rowCount).toBe(1);
  });
});

describe("Participants d'un événement", () => {
  it("invitée et acceptée n'est pas rencontrée ; la rencontre suppose « sur place » ; une seule occurrence est touchée", async () => {
    const guest = await person("Lina", "Fictive");
    // Un calendrier et un événement fictifs, écrits directement : aucun serveur de calendrier en jeu.
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal-fictif', 'icloud-caldav', 'Agenda fictif', true, '{}') ON CONFLICT DO NOTHING`,
    );
    const calendar = (
      await db.pool.query<{ id: string }>(
        `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-fictif', 'https://cal.example.test/fictif/', 'Fictif') RETURNING id`,
      )
    ).rows[0]!.id;
    const event = await createItem(db.pool, { kind: "event", title: "Réunion fictive" }, "owner");
    const first = new Date("2026-01-14T17:00:00Z");
    const second = new Date(first.getTime() + 7 * 86_400_000);
    await db.pool.query(
      `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, location, recurring)
       VALUES ($1, $2, '/fictif/1.ics', 'uid-fictif', 'BEGIN:VCALENDAR', $3, $4, 'Salle fictive', true)`,
      [event.id, calendar, first, new Date(first.getTime() + 3_600_000)],
    );
    await db.pool.query("INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)", [
      event.id,
      second,
      new Date(second.getTime() + 3_600_000),
    ]);
    const outboxes = async () =>
      (await db.pool.query<{ n: string }>("SELECT (SELECT count(*) FROM calendar_outbox) + (SELECT count(*) FROM crm_contact_outbox) AS n"))
        .rows[0]!.n;
    const before = await outboxes();
    const base = { eventId: event.id, personId: guest };
    await setParticipation(db.pool, { ...base, occurrenceStart: first.toISOString(), invitation: "accepted" }, "owner");
    expect(await lastConfirmedEncounter(db.pool, guest, new Date("2027-01-01"))).toBeNull();
    await expect(setParticipation(db.pool, { ...base, occurrenceStart: first.toISOString(), met: "met" }, "owner")).rejects.toThrow(
      /sur place/,
    );
    await setParticipation(db.pool, { ...base, occurrenceStart: first.toISOString(), presence: "remote" }, "owner");
    await expect(setParticipation(db.pool, { ...base, occurrenceStart: first.toISOString(), met: "met" }, "owner")).rejects.toThrow(
      /sur place/,
    );
    await setParticipation(db.pool, { ...base, occurrenceStart: second.toISOString(), presence: "onsite", met: "met" }, "owner");
    expect((await listParticipants(db.pool, event.id, first))[0]).toMatchObject({
      invitation: "accepted",
      presence: "remote",
      met: "unknown",
    });
    expect(await lastConfirmedEncounter(db.pool, guest, new Date("2027-01-01"))).toEqual({
      eventId: event.id,
      at: second,
      location: "Salle fictive",
    });
    // Retirer la présence sur place retire la rencontre qui en dépendait.
    await setParticipation(db.pool, { ...base, occurrenceStart: second.toISOString(), presence: "absent" }, "owner");
    expect(await lastConfirmedEncounter(db.pool, guest, new Date("2027-01-01"))).toBeNull();
    await expect(
      setParticipation(
        db.pool,
        { ...base, occurrenceStart: new Date(first.getTime() + 3_600_000).toISOString(), presence: "onsite" },
        "owner",
      ),
    ).rejects.toThrow(/introuvable/);
    // Rien n'a été écrit vers le calendrier ni vers iCloud.
    expect(await outboxes()).toBe(before);
  });
});

describe("Fusion de deux fiches", () => {
  it("identités, rôles, liens, affiliations et présences suivent la fiche gardée ; l'annulation les rend", async () => {
    const keep = await person("Hugo", "Fictif");
    const drop = await person("Hugo", "Fictif (doublon)");
    const friend = await person("Ilan", "Fictif");
    await addIdentity(db.pool, { personId: drop, platform: "linkedin", value: "hugo-fictif" }, "owner");
    await addPersonRole(db.pool, { personId: drop, typeId: "coach", contextId: "tigerstorm" }, "owner");
    await addLink(db.pool, { from: { personId: friend }, to: { personId: drop }, typeId: "ami" }, "owner");
    const { mergeId } = await mergePeople(db.pool, { keepId: keep, dropId: drop }, "owner");
    expect((await listIdentities(db.pool, keep)).map((i) => i.value)).toEqual(["hugo-fictif"]);
    expect((await listPersonRoles(db.pool, keep)).map((r) => r.typeId)).toEqual(["coach"]);
    expect((await listPersonLinks(db.pool, friend)).map((l) => l.other.id)).toEqual([keep]);
    await undoMerge(db.pool, mergeId, "owner");
    expect(await listIdentities(db.pool, keep)).toEqual([]);
    expect((await listPersonLinks(db.pool, friend)).map((l) => l.other.id)).toEqual([drop]);
  });
});
