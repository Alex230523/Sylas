import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { listEvents } from "@/lib/events/events";
import { linkItems, listLinks } from "@/lib/items/links";
import { createLogger } from "@/lib/logger";
import { listNotifications } from "@/lib/notifications/notifications";
import { setApiKey } from "@/ai/settings";
import { listAddressBooks, updateAddressBook } from "@/domains/crm/address-books";
import { addInteractionNote, deleteInteractionNote, listInteractions } from "@/domains/crm/interactions";
import { suggestMessage } from "@/domains/crm/messages";
import { listOrganizations } from "@/domains/crm/organizations";
import { createPerson, deletePerson, getPerson, listPeople, updatePerson } from "@/domains/crm/people";
import { addRelationship, listRelationships, removeRelationship } from "@/domains/crm/relationships";
import { listContactOutboxAttention, retryContactOutboxEntry } from "@/domains/crm/outbox";
import { pullContacts, pushContactOutbox } from "@/domains/crm/sync";
import { parseVCard } from "@/domains/crm/vcard";
import { applyRemoteMessage } from "@/domains/mail/mailbox";
import type { NormalizedMessage } from "@/domains/mail/message";
import { pullCalendars } from "@/domains/calendar/sync";
import { getTask } from "@/domains/tasks/tasks";
import { updateExchangeHistory } from "@/automations/crm-history";
import { createGiftTasks, notifyBirthdays, notifyDueContacts, prepareMeetings } from "@/automations/crm-reminders";
import { connectICloud } from "@/connectors/calendar-accounts";
import { connectContacts, CONTACTS_CONNECTOR_ID } from "@/connectors/contacts-accounts";
import { icloudCardDavConnector } from "@/connectors/icloud-carddav";
import { runConnectorPush, runConnectorSync } from "@/connectors/runner";
import { getConnector, saveConnector } from "@/connectors/store";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";
import { FakeCalendarServer } from "../support/fake-calendar";
import { FakeContactsServer, sampleCard } from "../support/fake-contacts";

/**
 * CRM du lot 3 contre un faux serveur CardDAV : contacts iCloud dans les deux
 * sens (ADR 0023), personnes locales, organisations, historique des échanges
 * (mails, rendez-vous, notes), relations, filtres, relances, préparation de
 * rendez-vous, message proposé par Claude.
 */
let db: TestDatabase;
let server: FakeContactsServer;
let book: string;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const actor = `connector:${CONTACTS_CONNECTOR_ID}` as const;

async function pull() {
  return withTransaction(db.pool, (client) => pullContacts(client, CONTACTS_CONNECTOR_ID, server, { actor }));
}
async function push() {
  return pushContactOutbox(db.pool, CONTACTS_CONNECTOR_ID, async () => server, { actor });
}
async function personByName(name: string) {
  const found = (await listPeople(db.pool, { q: name })).find((p) => p.displayName === name);
  if (!found) throw new Error(`personne introuvable : ${name}`);
  return found;
}

beforeAll(async () => {
  db = await createTestDatabase("crm");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, "owner");
  server = new FakeContactsServer();
  book = server.addBook("card", "Card");
  server.putDirectly(
    book,
    "marie.vcf",
    sampleCard({
      uid: "marie",
      given: "Marie",
      family: "Dupont",
      org: "Club Exemple",
      emails: ["marie@example.test"],
      birthday: "1990-12-03",
    }),
  );
  server.putDirectly(
    book,
    "paul.vcf",
    sampleCard({ uid: "paul", given: "Paul", family: "Martin", org: "club exemple", emails: ["Paul@Example.test"] }),
  );
  server.putDirectly(book, "groupe.vcf", sampleCard({ uid: "groupe", org: "Amis", group: true }));
  await connectContacts(
    db.pool,
    keyring,
    { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
    "owner",
    {},
    async () => server,
  );
});

afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

beforeEach(() => {
  server.failWrites = null;
  server.loseNextResponse = false;
  server.omitEtags = false;
  server.rejectCredentials = false;
});

describe("branchement et lecture", () => {
  it("branche le compte après l'avoir essayé, et refuse un mot de passe faux sans rien garder", async () => {
    const books = await listAddressBooks(db.pool);
    expect(books.map((b) => [b.displayName, b.isDefault, b.writable])).toEqual([["Card", true, true]]);
    const other = new FakeContactsServer("https://contacts.example.test/999/");
    other.rejectCredentials = true;
    await expect(
      connectContacts(db.pool, keyring, { username: "alex@example.test", password: "faux-faux" }, "owner", {}, async () => other),
    ).rejects.toThrow(/mot de passe d'application/);
    // Sans agenda branché, « reprendre ceux de l'agenda » est refusé proprement.
    await expect(connectContacts(db.pool, keyring, { useCalendarAccount: true }, "owner", {}, async () => server)).rejects.toThrow(
      /agenda iCloud/,
    );
  });

  it("range les fiches (sans les groupes), leurs adresses et leur organisation", async () => {
    const counts = await pull();
    expect(counts).toMatchObject({ created: 2, skipped: 1, deleted: 0 });
    const marie = await personByName("Marie Dupont");
    expect(marie).toMatchObject({
      source: "icloud",
      syncState: "synced",
      organization: "Club Exemple",
      birthday: { month: 12, day: 3, year: 1990 },
    });
    // « Club Exemple » et « club exemple » sont la même organisation.
    const organizations = await listOrganizations(db.pool);
    expect(organizations.map((o) => [o.name, o.memberCount])).toEqual([["Club Exemple", 2]]);
    expect((await listPeople(db.pool, { q: "paul@example" })).map((p) => p.displayName)).toEqual(["Paul Martin"]);
    // Rejouer ne crée rien.
    expect(await pull()).toMatchObject({ created: 0, updated: 0 });
  });

  it("suit une modification faite sur l'iPhone sans toucher ce qui est propre au CRM", async () => {
    const marie = await personByName("Marie Dupont");
    await updatePerson(
      db.pool,
      marie.id,
      { tags: ["Club", "amie"], important: true, giftIdeas: "Un livre", contextId: "tigerstorm" },
      "owner",
    );
    server.putDirectly(
      book,
      "marie.vcf",
      sampleCard({
        uid: "marie",
        given: "Marie",
        family: "Dupont",
        org: "Autre Club",
        emails: ["marie@example.test"],
        birthday: "1990-12-03",
      }),
    );
    expect(await pull()).toMatchObject({ updated: 1 });
    const after = (await getPerson(db.pool, marie.id))!;
    expect(after).toMatchObject({
      organization: "Autre Club",
      tags: ["club", "amie"],
      important: true,
      giftIdeas: "Un livre",
      contextId: "tigerstorm",
    });
    const links = await listLinks(db.pool, marie.id);
    expect(links.filter((l) => l.relation === "member_of").map((l) => l.item.title)).toEqual(["Autre Club"]);
  });
});

describe("changements faits dans SYLAS", () => {
  it("crée une personne dans iCloud : visible tout de suite, envoyée ensuite", async () => {
    const created = await createPerson(
      db.pool,
      {
        givenName: "Léa",
        familyName: "Exemple",
        emails: [{ label: "travail", value: "lea@example.test" }],
        birthday: { month: 1, day: 9 },
      },
      "owner",
    );
    expect(created).toMatchObject({ syncState: "pending_create", source: "icloud", displayName: "Léa Exemple" });
    expect(await push()).toMatchObject({ pushed: 1 });
    const stored = server.cardsIn(book).find(([, c]) => c.vcard.includes("Léa"))!;
    expect(parseVCard(stored[1].vcard)).toMatchObject({ givenName: "Léa", birthday: { month: 1, day: 9, year: null } });
    expect((await getPerson(db.pool, created.id))!.syncState).toBe("synced");
    // Relire juste après ne change rien (même ETag).
    expect(await pull()).toMatchObject({ created: 0, updated: 0 });
  });

  it("modifie : seule la fiche change chez iCloud, le reste de la vCard reste", async () => {
    server.putDirectly(
      book,
      "jean.vcf",
      sampleCard({
        uid: "jean",
        given: "Jean",
        family: "Photo",
        extra: ["PHOTO;ENCODING=b;TYPE=JPEG:QUJD", "X-SOCIALPROFILE;type=twitter:jean"],
      }),
    );
    await pull();
    const jean = await personByName("Jean Photo");
    const updated = await updatePerson(
      db.pool,
      jean.id,
      { jobTitle: "Arbitre", phones: [{ label: "mobile", value: "+32 470 00 00 01" }] },
      "owner",
    );
    expect(updated.syncState).toBe("pending_update");
    expect(await push()).toMatchObject({ pushed: 1 });
    const card = server.card(`${book}jean.vcf`)!.vcard;
    expect(card).toContain("TITLE:Arbitre");
    expect(card).toContain("PHOTO;ENCODING=b;TYPE=JPEG:QUJD");
    expect(card).toContain("X-SOCIALPROFILE;type=twitter:jean");
  });

  it("conflit : la fiche d'iCloud gagne et Alex est prévenu", async () => {
    const jean = await personByName("Jean Photo");
    await updatePerson(db.pool, jean.id, { jobTitle: "Coach" }, "owner");
    server.putDirectly(book, "jean.vcf", sampleCard({ uid: "jean", given: "Jean", family: "Photo", extra: ["TITLE:Président"] }));
    expect(await push()).toMatchObject({ conflict: 1 });
    expect((await getPerson(db.pool, jean.id))!).toMatchObject({ jobTitle: "Président", syncState: "synced" });
    const notes = await listNotifications(db.pool);
    expect(notes.some((n) => n.title.startsWith("Contacts : changement non appliqué"))).toBe(true);
    expect((await listContactOutboxAttention(db.pool)).some((o) => o.status === "conflict")).toBe(true);
  });

  it("réponse perdue : la fiche déjà écrite compte comme envoyée", async () => {
    const jean = await personByName("Jean Photo");
    await updatePerson(db.pool, jean.id, { jobTitle: "Délégué" }, "owner");
    server.loseNextResponse = true;
    expect(await push()).toMatchObject({ retry: 1 });
    await db.pool.query(`UPDATE crm_contact_outbox SET next_attempt_at = now() WHERE status = 'pending'`);
    expect(await push()).toMatchObject({ pushed: 1 });
    expect((await getPerson(db.pool, jean.id))!).toMatchObject({ jobTitle: "Délégué", syncState: "synced" });
  });

  it("panne répétée : « en échec » après 10 essais, puis « Réessayer »", async () => {
    const jean = await personByName("Jean Photo");
    await updatePerson(db.pool, jean.id, { jobTitle: "Trésorier" }, "owner");
    for (let i = 0; i < 10; i++) {
      server.failWrites = new Error("iCloud indisponible");
      await db.pool.query(`UPDATE crm_contact_outbox SET next_attempt_at = now() WHERE status = 'pending'`);
      await push();
    }
    const failed = (await listContactOutboxAttention(db.pool)).find((o) => o.status === "failed")!;
    expect(failed.attempts).toBe(10);
    await retryContactOutboxEntry(db.pool, failed.id, "owner");
    expect(await push()).toMatchObject({ pushed: 1 });
  });

  it("supprime dans iCloud ; la ligne du CRM reste, archivée", async () => {
    const lea = await personByName("Léa Exemple");
    await addInteractionNote(db.pool, lea.id, { kind: "call", occurredAt: new Date(), note: "Appel de suivi" }, "owner");
    await deletePerson(db.pool, lea.id, "owner");
    expect((await getPerson(db.pool, lea.id))!.syncState).toBe("pending_delete");
    await expect(updatePerson(db.pool, lea.id, { tags: ["x"] }, "owner")).rejects.toThrow(/suppression/);
    expect(await push()).toMatchObject({ pushed: 1 });
    expect(server.cardsIn(book).some(([, c]) => c.vcard.includes("Léa"))).toBe(false);
    expect(await getPerson(db.pool, lea.id)).toBeUndefined();
    const row = (await db.pool.query(`SELECT sync_state, href FROM crm_people WHERE item_id = $1`, [lea.id])).rows[0];
    expect(row).toEqual({ sync_state: "local", href: null });
  });

  it("une fiche supprimée sur l'iPhone est archivée à la lecture suivante", async () => {
    const paul = await personByName("Paul Martin");
    server.deleteDirectly(`${book}paul.vcf`);
    expect(await pull()).toMatchObject({ deleted: 1 });
    expect(await getPerson(db.pool, paul.id)).toBeUndefined();
  });

  it("carnet en lecture seule : le changement est refusé et le carnet marqué ainsi", async () => {
    const shared = server.addBook("partage", "Partagé", { readOnly: true });
    server.putDirectly(shared, "zoe.vcf", sampleCard({ uid: "zoe", given: "Zoé", family: "Partage" }));
    await pull();
    const zoe = await personByName("Zoé Partage");
    await updatePerson(db.pool, zoe.id, { jobTitle: "Bénévole" }, "owner");
    expect(await push()).toMatchObject({ conflict: 1 });
    const sharedBook = (await listAddressBooks(db.pool)).find((b) => b.displayName === "Partagé")!;
    expect(sharedBook.writable).toBe(false);
    await expect(updatePerson(db.pool, zoe.id, { jobTitle: "Encore" }, "owner")).rejects.toThrow(/lecture seule/);
    // Ce qui est propre au CRM se modifie toujours.
    expect((await updatePerson(db.pool, zoe.id, { important: true }, "owner")).important).toBe(true);
    await updateAddressBook(db.pool, sharedBook.id, { syncEnabled: false }, "owner");
  });

  it("une personne propre à SYLAS ne part jamais vers iCloud", async () => {
    const before = server.calls.length;
    const local = await createPerson(db.pool, { givenName: "Hugo", familyName: "Local", inICloud: false }, "owner");
    expect(local).toMatchObject({ source: "local", syncState: "local" });
    await updatePerson(db.pool, local.id, { jobTitle: "Voisin" }, "owner");
    await push();
    expect(server.calls.slice(before).some((c) => c.startsWith("create") || c.startsWith("update"))).toBe(false);
    await deletePerson(db.pool, local.id, "owner");
    expect(await getPerson(db.pool, local.id)).toBeUndefined();
  });
});

describe("connecteur", () => {
  it("synchronise et envoie par le runner ; un refus d'identifiants le passe « à réautoriser »", async () => {
    const definition = icloudCardDavConnector(async () => server);
    const row = async () => (await getConnector(db.pool, CONTACTS_CONNECTOR_ID))!;
    server.putDirectly(book, "nina.vcf", sampleCard({ uid: "nina", given: "Nina", family: "Runner" }));
    expect(await runConnectorSync(db.pool, keyring, await row(), definition, logger, "manual")).toMatchObject({ status: "ok", created: 1 });
    await updatePerson(db.pool, (await personByName("Nina Runner")).id, { jobTitle: "Kiné" }, "owner");
    expect(await runConnectorPush(db.pool, keyring, await row(), definition, logger)).toMatchObject({ status: "ok", pushed: 1 });
    server.rejectCredentials = true;
    await runConnectorSync(db.pool, keyring, await row(), definition, logger, "manual");
    expect((await row()).status).toBe("needs_auth");
  });
});

describe("historique des échanges", () => {
  const mail = (overrides: Partial<NormalizedMessage> & { providerId: string }): NormalizedMessage => ({
    threadId: null,
    messageIdHeader: null,
    inReplyTo: null,
    references: null,
    folder: "inbox",
    labels: [],
    from: null,
    to: [],
    cc: [],
    replyTo: [],
    subject: "Sujet",
    snippet: "",
    bodyText: null,
    bodyHtml: null,
    sentAt: null,
    receivedAt: new Date(),
    isRead: true,
    isStarred: false,
    attachments: [],
    listUnsubscribe: null,
    listId: null,
    isBulk: false,
    sizeBytes: null,
    ...overrides,
  });

  it("range mails reçus, mails envoyés et rendez-vous, sans compter la fiche d'Alex", async () => {
    await saveConnector(db.pool, keyring, {
      id: "gmail-test",
      kind: "gmail",
      label: "Gmail",
      config: {
        provider: "google",
        address: "alex@example.test",
        archiveSinceMonths: 24,
        triage: false,
        triageFrom: new Date().toISOString(),
      },
      secrets: { refreshToken: "x" },
      syncIntervalMinutes: 5,
    });
    const alex = await createPerson(
      db.pool,
      { givenName: "Alex", emails: [{ label: null, value: "alex@example.test" }], inICloud: false },
      "owner",
    );
    const marie = await personByName("Marie Dupont");
    const ctx = {
      connectorId: "gmail-test",
      contextId: null,
      actor: "connector:gmail-test" as const,
      triageEnabled: false,
      triageFrom: new Date(),
    };
    await withTransaction(db.pool, async (client) => {
      await applyRemoteMessage(
        client,
        ctx,
        mail({
          providerId: "m1",
          from: { name: "Marie", address: "MARIE@example.test" },
          to: [{ name: null, address: "alex@example.test" }],
          receivedAt: new Date(Date.now() - 3600_000),
        }),
      );
      await applyRemoteMessage(
        client,
        ctx,
        mail({
          providerId: "m2",
          folder: "sent",
          from: { name: null, address: "alex@example.test" },
          to: [{ name: null, address: "marie@example.test" }],
        }),
      );
      // Une vieille archive : hors du passage courant, reprise par la reconstruction.
      await applyRemoteMessage(
        client,
        ctx,
        mail({ providerId: "m3", from: { name: null, address: "marie@example.test" }, receivedAt: new Date("2024-01-10T10:00:00Z") }),
      );
    });
    // Un rendez-vous passé avec Marie dans l'agenda.
    const calendar = new FakeCalendarServer();
    const home = calendar.addCalendar("home", "Calendrier");
    const start = new Date(Date.now() - 2 * 3600_000);
    const stamp = (d: Date) =>
      d
        .toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, "");
    calendar.putDirectly(
      home,
      "rdv.ics",
      [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Tests//FR",
        "BEGIN:VEVENT",
        "UID:rdv-marie",
        `DTSTAMP:${stamp(new Date())}`,
        `DTSTART:${stamp(start)}`,
        `DTEND:${stamp(new Date(start.getTime() + 3600_000))}`,
        "SUMMARY:Café",
        "ORGANIZER:mailto:alex@example.test",
        "ATTENDEE;CN=Marie:mailto:marie@example.test",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n"),
    );
    await connectICloud(
      db.pool,
      keyring,
      { username: "alex@example.test", password: "abcd-efgh-ijkl-mnop" },
      "owner",
      {},
      async () => calendar,
    );
    await withTransaction(db.pool, (client) => pullCalendars(client, "icloud", calendar, { actor: "connector:icloud" }));

    const result = await updateExchangeHistory(db.pool);
    expect(result.rebuilt).toBeGreaterThan(0);
    const kinds = (await listInteractions(db.pool, marie.id)).map((x) => x.kind).sort();
    expect(kinds).toEqual(["mail_received", "mail_received", "mail_sent", "meeting"]);
    expect((await getPerson(db.pool, marie.id))!.lastInteractionAt).not.toBeNull();
    expect(await listInteractions(db.pool, alex.id)).toEqual([]);
    // Rejouer n'ajoute rien.
    expect((await updateExchangeHistory(db.pool)).recorded).toBe(0);
  });

  it("note à la main, et la retire", async () => {
    const marie = await personByName("Marie Dupont");
    const note = await addInteractionNote(db.pool, marie.id, { kind: "message", occurredAt: new Date(), note: "Bonne fête !" }, "owner");
    expect(note).toMatchObject({ kind: "message", note: "Bonne fête !", source: null });
    const events = await listEvents(db.pool, { itemId: marie.id, limit: 5 });
    expect(events.some((e) => e.type === "crm.interaction_recorded")).toBe(true);
    await deleteInteractionNote(db.pool, note.id, "owner");
    expect((await listInteractions(db.pool, marie.id)).some((x) => x.id === note.id)).toBe(false);
  });
});

describe("relations, filtres et relances", () => {
  it("relie deux personnes une seule fois, lu des deux côtés", async () => {
    const marie = await personByName("Marie Dupont");
    const jean = await personByName("Jean Photo");
    const r = await addRelationship(db.pool, marie.id, { otherId: jean.id, kind: "famille", label: "frère" }, "owner");
    await expect(addRelationship(db.pool, jean.id, { otherId: marie.id, kind: "ami" }, "owner")).rejects.toThrow(/déjà reliées/);
    expect((await listRelationships(db.pool, jean.id)).map((x) => [x.other.name, x.label])).toEqual([["Marie Dupont", "frère"]]);
    await removeRelationship(db.pool, r.id, "owner");
    expect(await listRelationships(db.pool, marie.id)).toEqual([]);
  });

  it("filtre par étiquette, importance, anniversaire et relance", async () => {
    const marie = await personByName("Marie Dupont");
    expect((await listPeople(db.pool, { tag: "Club" })).map((p) => p.id)).toEqual([marie.id]);
    expect((await listPeople(db.pool, { important: true })).map((p) => p.displayName)).toContain("Marie Dupont");
    const now = new Date("2026-12-01T09:00:00Z");
    expect((await listPeople(db.pool, { birthdayWithinDays: 7 }, now)).map((p) => p.displayName)).toEqual(["Marie Dupont"]);
    await updatePerson(db.pool, marie.id, { keepInTouchDays: 7 }, "owner");
    // L'échéance se lit dans les échanges eux-mêmes (V7, 10C) : on les vieillit, avec leur date retenue.
    await db.pool.query(
      `UPDATE crm_interactions SET occurred_at = now() - interval '30 days' WHERE person_item_id = $1 AND occurred_at > now() - interval '30 days'`,
      [marie.id],
    );
    await db.pool.query(`UPDATE crm_people SET last_interaction_at = now() - interval '30 days' WHERE item_id = $1`, [marie.id]);
    expect((await listPeople(db.pool, { dueForContact: true })).map((p) => p.displayName)).toEqual(["Marie Dupont"]);
  });

  it("anniversaire du jour et relance : une notification, une seule fois", async () => {
    const birthdays = await notifyBirthdays(db.pool, "2026-12-03", "automation:relances-crm", false);
    expect(birthdays).toHaveLength(1);
    expect(await notifyBirthdays(db.pool, "2026-12-03", "automation:relances-crm", false)).toEqual([]);
    expect(await notifyDueContacts(db.pool, "automation:relances-crm", false)).toHaveLength(1);
    expect(await notifyDueContacts(db.pool, "automation:relances-crm", false)).toEqual([]);
  });

  it("tâche « cadeau » trois semaines avant, une seule fois, reliée à la personne", async () => {
    const created = await createGiftTasks(db.pool, "2026-11-20", "automation:anniversaire-cadeau", false);
    expect(created).toHaveLength(1);
    expect(await createGiftTasks(db.pool, "2026-11-21", "automation:anniversaire-cadeau", false)).toEqual([]);
    const taskId = (await db.pool.query(`SELECT id FROM items WHERE source = 'automation' AND external_id LIKE 'cadeau:%'`)).rows[0]!.id;
    const task = await getTask(db.pool, taskId);
    expect(task!.title).toMatch(/^Cadeau pour Marie Dupont/);
    expect(task).toMatchObject({ dueOn: "2026-11-30", notes: "Idées : Un livre" });
    const marie = await personByName("Marie Dupont");
    expect((await listLinks(db.pool, marie.id)).some((l) => l.item.id === task!.id)).toBe(true);
  });

  it("prépare un rendez-vous une heure avant, avec un invité ou une personne reliée", async () => {
    const calendar = (await db.pool.query(`SELECT id FROM calendars LIMIT 1`)).rows[0];
    expect(calendar).toBeDefined();
    const marie = await personByName("Marie Dupont");
    const jean = await personByName("Jean Photo");
    const { createLocalEvent } = await import("@/domains/calendar/events");
    const at = new Date(Date.now() + 60 * 60_000);
    const day = at.toISOString().slice(0, 10);
    const pad = (n: number) => String(n).padStart(2, "0");
    const brussels = new Intl.DateTimeFormat("fr-BE", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: "Europe/Brussels",
    }).formatToParts(at);
    const time = `${brussels.find((p) => p.type === "hour")!.value}:${pad(Number(brussels.find((p) => p.type === "minute")!.value))}`;
    const localDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(at);
    const event = await createLocalEvent(
      db.pool,
      { title: "Réunion comité", startDate: localDay ?? day, startTime: time, durationMinutes: 60 },
      "owner",
    );
    await linkItems(db.pool, { fromItemId: event.id, toItemId: jean.id, relation: "involves" }, "owner");
    const prepared = await prepareMeetings(db.pool, new Date(), "automation:preparation-rendez-vous", false);
    expect(prepared).toContain(event.id);
    const note = (await listNotifications(db.pool)).find((n) => n.title.includes("Jean Photo"))!;
    expect(note.href).toMatch(new RegExp(`^/agenda/evenements/${event.id}/preparer\\?occurrence=\\d{4}-`));
    expect(await prepareMeetings(db.pool, new Date(), "automation:preparation-rendez-vous", false)).toEqual([]);
    expect(marie).toBeDefined();
  });
});

describe("message proposé par Claude", () => {
  it("n'envoie que le prénom, la relation et l'occasion", async () => {
    const marie = await personByName("Marie Dupont");
    ai.queue.push(reply.text("Joyeux anniversaire Marie ! Belle journée à toi."));
    const result = await suggestMessage(
      db.pool,
      { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } },
      marie.id,
      { occasion: "birthday" },
      "owner",
      new Date("2026-12-03T09:00:00Z"),
    );
    expect(result.text).toContain("Joyeux anniversaire");
    const sent = JSON.stringify(ai.requests.at(-1)!.body.messages);
    expect(sent).toContain("Prénom : Marie");
    expect(sent).toContain("Son anniversaire (36 ans)");
    expect(sent).not.toContain("marie@example.test");
    expect(sent).not.toContain("Un livre");
  });
});
