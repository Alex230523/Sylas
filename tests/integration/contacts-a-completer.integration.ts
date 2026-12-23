import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItem } from "@/lib/items/items";
import { listEvents } from "@/lib/events/events";
import { setModuleEnabled } from "@/lib/modules/settings";
import {
  autofillFromSignatures,
  decideQueueItem,
  listFieldChanges,
  listQueue,
  undoFieldChange,
  type QueueItem,
} from "@/domains/crm/completion";
import { createMention } from "@/domains/crm/identities";
import { createOrganization } from "@/domains/crm/organizations";
import { createPerson, getPerson, updatePerson } from "@/domains/crm/people";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Communication V7, étape 08B : la file « À compléter » (C8) et la qualité du carnet (C12), sur des données fictives.
 * Ce qui compte : une réponse vérifiable (fait, source, date), une écriture réversible, aucun écrasement silencieux,
 * rien vers iCloud sans réponse d'Alex, et aucune question qui revient sans élément nouveau.
 */
let db: TestDatabase;
const owner = "owner" as const;
const NOW = new Date("2026-12-22T12:00:00Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

let n = 0;
async function mail(from: { name: string; address: string }, body: string, at: Date) {
  n++;
  const item = await createItem(db.pool, { kind: "mail", title: `Mail ${n}`, source: "gmail-q", externalId: `q-${n}` }, owner);
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_name, from_address, subject, snippet, body_text, received_at)
     VALUES ($1, 'gmail-q', $2, 'inbox', $3, $4, $5, '', $6, $7)`,
    [item.id, `p-${n}`, from.name, from.address, `Mail ${n}`, body, at],
  );
  return item.id;
}

const person = async (givenName: string | null, familyName: string | null, extra: Record<string, unknown> = {}) =>
  (await createPerson(db.pool, { givenName, familyName, inICloud: false, ...extra }, owner)).id;

/** Vieillir une fiche : le déclencheur des éléments remet sinon `updated_at` à maintenant. */
async function age(itemId: string, at: Date) {
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("ALTER TABLE items DISABLE TRIGGER items_updated_at");
    await client.query(`UPDATE items SET updated_at = $2, created_at = $2 WHERE id = $1`, [itemId, at]);
    await client.query("ALTER TABLE items ENABLE TRIGGER items_updated_at");
    await client.query("COMMIT");
  } finally {
    client.release();
  }
}

const queue = async (options: Parameters<typeof listQueue>[1] = {}) => (await listQueue(db.pool, options, NOW)).items;
const find = async (kind: QueueItem["kind"], personId: string | null, options: Parameters<typeof listQueue>[1] = {}) =>
  (await queue(options)).find((i) => i.kind === kind && (personId === null || i.personId === personId));
const decide = (fingerprint: string, decision: "confirm" | "correct" | "unknown" | "later" | "never", extra = {}, at = NOW) =>
  decideQueueItem(db.pool, { fingerprint, decision, ...extra }, owner, at);

beforeAll(async () => {
  db = await createTestDatabase("a_completer");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('gmail-q', 'gmail', 'Gmail fictif', true, '{"address":"alex@example.test"}')`,
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("Mises à jour depuis une signature (C8)", () => {
  it("fiche locale, champs vides : complétée seule, avec source et date, puis annulable ; pas reremplie après annulation", async () => {
    const jeanne = await person("Jeanne", "Exemple", { emails: [{ label: "work", value: "jeanne@example.test" }] });
    const mailId = await mail(
      { name: "Jeanne Exemple", address: "jeanne@example.test" },
      "Bonjour,\n\nÀ jeudi.\n\nJeanne Exemple\nDirectrice sportive | Club Fictif ASBL\n+32 470 00 00 00",
      daysAgo(5),
    );
    expect(await autofillFromSignatures(db.pool, owner, NOW, { dryRun: true })).toEqual({ filled: 2 });
    expect((await getPerson(db.pool, jeanne))!.jobTitle).toBeNull();
    expect(await autofillFromSignatures(db.pool, owner, NOW)).toEqual({ filled: 2 });
    const after = (await getPerson(db.pool, jeanne))!;
    expect([after.jobTitle, after.organization]).toEqual(["Directrice sportive", "Club Fictif ASBL"]);
    const changes = await listFieldChanges(db.pool, jeanne);
    expect(changes.map((c) => [c.field, c.oldValue, c.newValue, c.origin, c.source, c.sourceItemId, c.sourceDate])).toEqual(
      expect.arrayContaining([
        ["job_title", null, "Directrice sportive", "auto", "mail", mailId, "2026-12-17"],
        ["organization", null, "Club Fictif ASBL", "auto", "mail", mailId, "2026-12-17"],
      ]),
    );
    // La proposition est appliquée : plus de question pour elle.
    expect(await find("signature", jeanne)).toBeUndefined();

    const job = changes.find((c) => c.field === "job_title")!;
    await undoFieldChange(db.pool, { id: job.id }, owner);
    expect((await getPerson(db.pool, jeanne))!.jobTitle).toBeNull();
    await expect(undoFieldChange(db.pool, { id: job.id }, owner)).rejects.toThrow(/déjà annulée/);
    // Annulée par Alex : la fonction n'est plus jamais remplie seule (la question reste, à lui de répondre).
    expect(await autofillFromSignatures(db.pool, owner, NOW)).toEqual({ filled: 0 });
    expect((await getPerson(db.pool, jeanne))!.jobTitle).toBeNull();
    expect((await find("signature", jeanne))?.question).toBe("Cette signature indique une fonction. L'ajouter à la fiche ?");
    const types = (await listEvents(db.pool, { limit: 200 })).map((e) => e.type);
    expect(types).toEqual(expect.arrayContaining(["crm.queue_decided", "crm.field_change_undone"]));
  });

  it("champ déjà rempli : jamais écrasé seul ; question avec l'avant et l'après ; une correction plus récente bloque l'annulation", async () => {
    const paul = await person("Paul", "Fictif", {
      jobTitle: "Entraîneur",
      organization: "Club Fictif",
      emails: [{ label: null, value: "paul@example.test" }],
    });
    const mailId = await mail(
      { name: "Paul Fictif", address: "paul@example.test" },
      "Merci\n\nPaul Fictif\nPrésident | Club Fictif",
      daysAgo(3),
    );
    await autofillFromSignatures(db.pool, owner, NOW);
    expect((await getPerson(db.pool, paul))!.jobTitle).toBe("Entraîneur");
    const item = (await find("signature", paul))!;
    expect(item).toMatchObject({
      question: "Cette signature indique une nouvelle fonction. Est-elle toujours actuelle ?",
      current: "Entraîneur · Club Fictif",
      proposed: "Président · Club Fictif",
      source: { href: `/mails/${mailId}`, date: "2026-12-19" },
    });
    expect(item.reason).toContain("« Président · Club Fictif »");
    const answer = await decide(item.fingerprint, "confirm");
    expect(answer).toMatchObject({ changes: 1 });
    expect(answer.changeIds).toHaveLength(1);
    expect((await getPerson(db.pool, paul))!.jobTitle).toBe("Président");
    // Une question traitée ne revient pas.
    expect(await find("signature", paul)).toBeUndefined();
    await expect(decide(item.fingerprint, "confirm")).rejects.toThrow(/plus d'actualité/);
    // Alex corrige ensuite la fiche à la main : l'annulation ne réécrit pas par-dessus.
    await updatePerson(db.pool, paul, { jobTitle: "Président fondateur" }, owner);
    await expect(undoFieldChange(db.pool, { id: answer.changeIds[0]! }, owner)).rejects.toThrow(/a changé depuis/);
    expect((await getPerson(db.pool, paul))!.jobTitle).toBe("Président fondateur");
  });

  it("Je ne sais pas, Plus tard, Ne plus demander ; un élément nouveau repose la question", async () => {
    const lou = await person("Lou", "Exemple", { jobTitle: "Bénévole", emails: [{ label: null, value: "lou@example.test" }] });
    await mail({ name: "Lou Exemple", address: "lou@example.test" }, "Lou Exemple\nCoordinatrice", daysAgo(10));
    const first = (await find("signature", lou))!;
    await decide(first.fingerprint, "unknown");
    expect(await find("signature", lou)).toBeUndefined();
    expect((await getPerson(db.pool, lou))!.jobTitle).toBe("Bénévole");
    // Nouvel élément : une autre fonction dans un mail plus récent.
    await mail({ name: "Lou Exemple", address: "lou@example.test" }, "Lou Exemple\nResponsable des bénévoles", daysAgo(2));
    const second = (await find("signature", lou))!;
    expect(second.fingerprint).not.toBe(first.fingerprint);
    await decide(second.fingerprint, "later");
    expect(await find("signature", lou)).toBeUndefined();
    // Une semaine plus tard, la question revient.
    expect(
      (await listQueue(db.pool, {}, new Date(NOW.getTime() + 8 * 86_400_000))).items.some((i) => i.fingerprint === second.fingerprint),
    ).toBe(true);
    await decide(second.fingerprint, "never", {}, new Date(NOW.getTime() + 8 * 86_400_000));
    await mail({ name: "Lou Exemple", address: "lou@example.test" }, "Lou Exemple\nPrésidente", daysAgo(1));
    expect(await find("signature", lou)).toBeUndefined();
  });

  it("fiche iCloud : jamais complétée seule, la boîte d'envoi CardDAV reste vide ; la confirmation d'Alex part vers iCloud", async () => {
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('contacts-q', 'icloud-carddav', 'Contacts fictifs', true, '{}')`,
    );
    await db.pool.query(
      `INSERT INTO crm_address_books (connector_id, remote_url, display_name, is_default) VALUES ('contacts-q', 'https://contacts.example.test/carnet/', 'Carnet', true)`,
    );
    const lea = (
      await createPerson(
        db.pool,
        { givenName: "Léa", familyName: "Exemple", emails: [{ label: null, value: "lea@example.test" }], inICloud: true },
        owner,
      )
    ).id;
    const outbox = async () =>
      (await db.pool.query<{ vcard: string | null }>(`SELECT vcard FROM crm_contact_outbox WHERE person_item_id = $1 ORDER BY id`, [lea]))
        .rows;
    const before = await outbox();
    expect(before.length).toBeGreaterThan(0);
    await mail({ name: "Léa Exemple", address: "lea@example.test" }, "Léa Exemple\nTrésorière | Club Fictif", daysAgo(4));
    await autofillFromSignatures(db.pool, owner, NOW);
    expect((await getPerson(db.pool, lea))!.jobTitle).toBeNull();
    expect((await outbox()).map((r) => r.vcard)).toEqual(before.map((r) => r.vcard));
    const item = (await find("signature", lea))!;
    await decide(item.fingerprint, "confirm");
    expect((await getPerson(db.pool, lea))!.jobTitle).toBe("Trésorière");
    expect((await outbox()).some((r) => r.vcard?.includes("TITLE:Trésorière"))).toBe(true);
  });
});

describe("Questions de l'agenda (C8)", () => {
  it("« L'as-tu croisée sur place ? » : oui note la rencontre, non la refuse ; un grand événement ne pose pas la question", async () => {
    const mia = await person("Mia", "Fictive", { emails: [{ label: null, value: "mia@example.test" }] });
    const noa = await person("Noa", "Fictif", { emails: [{ label: null, value: "noa@example.test" }] });
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal-q', 'icloud-caldav', 'Agenda fictif', true, '{}')`,
    );
    const calendar = (
      await db.pool.query<{ id: string }>(
        `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-q', 'https://cal.example.test/q/', 'Fictif') RETURNING id`,
      )
    ).rows[0]!.id;
    const event = async (title: string, start: Date, attendees: string[]) => {
      const item = await createItem(db.pool, { kind: "event", title }, owner);
      const ics = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Fictif//FR",
        "BEGIN:VEVENT",
        `UID:${item.id}`,
        "DTSTAMP:20261201T000000Z",
        `DTSTART:${start.toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
        `SUMMARY:${title}`,
        ...attendees.map((a) => `ATTENDEE;PARTSTAT=ACCEPTED:mailto:${a}`),
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n");
      await db.pool.query(
        `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [item.id, calendar, `/q/${item.id}.ics`, `uid-${item.id}`, ics, start, new Date(start.getTime() + 3_600_000)],
      );
      await db.pool.query("INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)", [
        item.id,
        start,
        new Date(start.getTime() + 3_600_000),
      ]);
      return item.id;
    };
    const meeting = await event("Réunion du comité fictif", daysAgo(2), ["mia@example.test", "noa@example.test", "alex@example.test"]);
    await event("Grand tournoi fictif", daysAgo(3), [
      "mia@example.test",
      ...Array.from({ length: 14 }, (_, i) => `public${i}@example.test`),
    ]);
    // Trop ancien pour être un contexte récent : pas de question.
    await event("Vieille réunion", daysAgo(40), ["mia@example.test"]);

    const questions = (await queue({ filter: "questions" })).filter((i) => i.kind === "met");
    expect(questions.map((q) => [q.personName, q.reason])).toEqual(
      expect.arrayContaining([
        ["Mia Fictive", expect.stringContaining("« Réunion du comité fictif »")],
        ["Noa Fictif", expect.stringContaining("« Réunion du comité fictif »")],
      ]),
    );
    expect(questions).toHaveLength(2);
    const ofMia = questions.find((q) => q.personId === mia)!;
    expect(ofMia.question).toBe("Tu avais invité cette personne. L'as-tu croisée sur place ?");
    await decide(ofMia.fingerprint, "confirm");
    await decide(questions.find((q) => q.personId === noa)!.fingerprint, "correct");
    const rows = (
      await db.pool.query<{ person_item_id: string; presence: string; met: string }>(
        `SELECT person_item_id, presence, met FROM calendar_participants WHERE event_item_id = $1 ORDER BY person_item_id`,
        [meeting],
      )
    ).rows;
    expect(Object.fromEntries(rows.map((r) => [r.person_item_id, [r.presence, r.met]]))).toEqual({
      [mia]: ["onsite", "met"],
      [noa]: ["unknown", "not_met"],
    });
    expect((await queue({ filter: "questions" })).filter((i) => i.kind === "met")).toEqual([]);
    // Aujourd'hui ne lit que les questions récentes ; la fiche, seulement les siennes.
    expect((await listQueue(db.pool, { filter: "questions", questionsOnly: true, limit: 3 }, NOW)).items.length).toBeLessThanOrEqual(3);
    expect((await queue({ personId: mia })).every((i) => i.personId === mia)).toBe(true);
  });
});

describe("Qualité du carnet (C12)", () => {
  it("numéro incomplet, adresse à vérifier, nom manquant : raison, avant / après, correction historisée", async () => {
    const tom = await person("Tom", "Exemple", {
      phones: [{ label: "mobile", value: "0470" }],
      emails: [{ label: "perso", value: "tom@gmial.com" }],
    });
    const phone = (await find("phone", tom))!;
    expect(phone).toMatchObject({ current: "0470", question: "Ce numéro est-il complet ?" });
    await expect(decide(phone.fingerprint, "correct", { value: "0471" })).rejects.toThrow(/incomplet/);
    await decide(phone.fingerprint, "correct", { value: "+32 470 12 34 56" });
    const email = (await find("email", tom))!;
    expect(email).toMatchObject({ current: "tom@gmial.com", proposed: "tom@gmail.com" });
    await decide(email.fingerprint, "confirm");
    const after = (await getPerson(db.pool, tom))!;
    expect(after.phones).toEqual([{ label: "mobile", value: "+32 470 12 34 56" }]);
    expect(after.emails).toEqual([{ label: "perso", value: "tom@gmail.com" }]);
    const history = await listFieldChanges(db.pool, tom);
    expect(history.map((h) => [h.field, h.oldValue, h.newValue, h.origin])).toEqual([
      ["emails", "tom@gmial.com", "tom@gmail.com", "confirmed"],
      ["phones", "0470", "+32 470 12 34 56", "corrected"],
    ]);
    await undoFieldChange(db.pool, { id: history[0]!.id }, owner);
    expect((await getPerson(db.pool, tom))!.emails).toEqual([{ label: "perso", value: "tom@gmial.com" }]);

    const nameless = await person(null, null, { emails: [{ label: null, value: "marc@example.test" }] });
    await mail({ name: "Marc Exemple", address: "marc@example.test" }, "Bonjour", daysAgo(6));
    const name = (await find("name", nameless))!;
    expect(name).toMatchObject({ proposed: "Marc Exemple", question: "Quel est le nom de cette personne ?" });
    await decide(name.fingerprint, "confirm");
    expect((await getPerson(db.pool, nameless))!).toMatchObject({ givenName: "Marc", familyName: "Exemple" });
  });

  it("employeur contradictoire, identité à rapprocher, mention à rattacher, information ancienne, aucune interaction", async () => {
    const eva = await person("Eva", "Fictive", { organization: "Ancienne SA", jobTitle: "Comptable" });
    const org = await createOrganization(db.pool, { name: "Nouvelle SA" }, owner);
    await db.pool.query(
      `INSERT INTO crm_affiliations (person_item_id, organization_item_id, status, validation, observed_at) VALUES ($1, $2, 'current', 'validated', $3)`,
      [eva, org.id, daysAgo(20)],
    );
    const employer = (await find("employer", eva))!;
    expect(employer.reason).toBe("La fiche indique « Ancienne SA », une affiliation en cours indique « Nouvelle SA ».");
    await decide(employer.fingerprint, "confirm");
    expect((await getPerson(db.pool, eva))!.organization).toBe("Nouvelle SA");

    const identity = (
      await db.pool.query<{ id: string }>(
        `INSERT INTO crm_identities (person_item_id, platform, value, source, validation) VALUES ($1, 'instagram', 'eva.fictive', 'suggestion', 'suggested') RETURNING id`,
        [eva],
      )
    ).rows[0]!.id;
    const id = (await find("identity", eva))!;
    await decide(id.fingerprint, "confirm");
    expect((await db.pool.query(`SELECT validation FROM crm_identities WHERE id = $1`, [identity])).rows[0].validation).toBe("validated");

    const lina = await person("Lina", "Fictive");
    const mention = await createMention(db.pool, { label: "Lina" }, owner);
    const m = (await queue({ filter: "mentions" })).find((i) => i.target.kind === "mention" && i.target.mentionId === mention.id)!;
    expect(m.choices.map((c) => c.id)).toEqual([lina]);
    await decide(m.fingerprint, "confirm");
    expect((await db.pool.query(`SELECT person_item_id FROM crm_mentions WHERE id = $1`, [mention.id])).rows[0].person_item_id).toBe(lina);

    // Information ancienne : une fiche que personne n'a revue depuis plus de deux ans.
    await updatePerson(db.pool, lina, { jobTitle: "Arbitre" }, owner);
    await age(lina, daysAgo(900));
    const stale = (await find("stale", lina))!;
    expect(stale.current).toBe("Arbitre");
    await decide(stale.fingerprint, "confirm");
    expect(await find("stale", lina)).toBeUndefined();
    expect((await getPerson(db.pool, lina))!.jobTitle).toBe("Arbitre");

    // Aucune interaction connue : une question, jamais un archivage.
    const quiet = (await find("no_interaction", lina))!;
    expect(quiet.reason).toBe("Aucun mail, message, rendez-vous ni rencontre connu avec elle.");
    await decide(quiet.fingerprint, "never");
    expect(await find("no_interaction", lina)).toBeUndefined();
    expect((await db.pool.query(`SELECT archived_at FROM items WHERE id = $1`, [lina])).rows[0].archived_at).toBeNull();
  });

  it("doublon : renvoie vers la comparaison champ par champ ; Plus tard le reporte ; rien n'est fusionné", async () => {
    const a = await person("Zoé", "Exemple", { emails: [{ label: null, value: "zoe@example.test" }] });
    const b = await person("Zoe", "Exemple", { emails: [{ label: null, value: "Zoe@example.test" }] });
    const dup = (await queue({ filter: "doublons" })).find((i) => [a, b].includes(i.personId!))!;
    expect(dup.href).toMatch(/^\/contacts\/doublons\?a=/);
    await expect(decide(dup.fingerprint, "confirm")).rejects.toThrow(/écran des doublons/);
    await decide(dup.fingerprint, "later");
    expect((await queue({ filter: "doublons" })).some((i) => i.fingerprint === dup.fingerprint)).toBe(false);
    expect((await db.pool.query(`SELECT decision FROM crm_duplicate_decisions`)).rows.map((r) => r.decision)).toContain("postponed");
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM crm_people WHERE merged_into IS NOT NULL`)).rows[0].n).toBe(0);
  });

  it("un correspondant fréquent sans fiche n'est jamais proposé ni créé ; module Mails coupé : aucune lecture de mail", async () => {
    const people = async () => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM crm_people`)).rows[0]!.n;
    const before = await people();
    for (let i = 0; i < 12; i++)
      await mail({ name: "Inconnu Fréquent", address: "frequent@example.test" }, "Inconnu Fréquent\nGérant", daysAgo(i + 1));
    const all = await queue();
    expect(all.some((i) => `${i.reason} ${i.personName}`.includes("Inconnu Fréquent"))).toBe(false);
    expect(await people()).toBe(before);

    const sam = await person("Sam", "Exemple", { emails: [{ label: null, value: "sam@example.test" }] });
    await mail({ name: "Sam Exemple", address: "sam@example.test" }, "Sam Exemple\nTrésorier", daysAgo(1));
    expect(await find("signature", sam)).toBeDefined();
    await setModuleEnabled(db.pool, "mails", false, owner);
    expect(await find("signature", sam)).toBeUndefined();
    expect(await autofillFromSignatures(db.pool, owner, NOW)).toEqual({ filled: 0 });
    await setModuleEnabled(db.pool, "mails", true, owner);
  });
});
