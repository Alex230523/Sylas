import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { exportPeople } from "@/domains/crm/export";
import { listAffiliations, listIdentities } from "@/domains/crm/identities";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { createPerson, getPerson } from "@/domains/crm/people";
import { listFacts } from "@/domains/crm/person-facts";
import { readPrivate } from "@/domains/crm/person-secrets";
import { relationStats } from "@/domains/crm/relation-stats";
import { parseKeyring } from "@/lib/crypto/field-encryption";
import { createItem } from "@/lib/items/items";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Étape 14A, contre une vraie base : détails, profils, rubrique privée chiffrée et repères de relation. Données
 * fictives, IBAN d'exemple des documentations publiques.
 */
let db: TestDatabase;
const keys = parseKeyring(`1:${Buffer.alloc(32, 7).toString("base64")}`);
const IBAN = "BE68539007547034";
const OTHER_IBAN = "FR1420041010050500013M02606";
const act = (name: Parameters<typeof runAction>[2], input: unknown, actor: Parameters<typeof runAction>[1] = { kind: "owner" }) =>
  runAction(db.pool, actor, name, input as never, {}, { keyring: () => keys }) as Promise<never>;
const person = async (givenName: string, emails: string[] = []) =>
  (
    await createPerson(
      db.pool,
      { givenName, familyName: "Fictive", inICloud: false, emails: emails.map((value) => ({ label: null, value })) },
      "owner",
    )
  ).id;
// Une horloge figée en milieu de journée : les repères comptent des jours de Bruxelles, et deux contacts posés à
// un quart d'heure d'écart (« il y a 2,01 jours » et « il y a 2 jours ») tombaient sur deux jours différents quand
// le test tournait entre minuit et 0 h 15.
const now = new Date(`${new Date().toISOString().slice(0, 10)}T11:00:00Z`);
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);

beforeAll(async () => {
  db = await createTestDatabase("contacts_details");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config, last_success_at) VALUES
       ('mail-d', 'gmail', 'Boîte fictive', true, '{}', now() - interval '3 days'), ('agenda-d', 'icloud-caldav', 'Agenda', true, '{}', now())`,
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("Détails et profils", () => {
  it("une valeur principale, une correction, aucun doublon ; un champ unique ne se remplit qu'une fois", async () => {
    const lou = await person("Lou");
    const save = (input: object) => act("crm.fact.save", { personId: lou, ...input }) as Promise<{ id: string }>;
    const first = await save({ field: "hobby", value: "Escalade", isPrimary: true });
    await save({ field: "hobby", value: "Jeux de société", isPrimary: true });
    await expect(save({ field: "hobby", value: " escalade " })).rejects.toMatchObject({ code: "CONFLICT" });
    await save({ field: "language_level", value: "Néerlandais", detail: "courant" });
    await save({ field: "met_how", value: "Tournoi fictif" });
    await expect(save({ field: "met_how", value: "Ailleurs" })).rejects.toThrow(/déjà rempli/);
    await save({ id: first.id, field: "hobby", value: "Escalade en salle" });
    expect((await listFacts(db.pool, lou)).map((f) => [f.field, f.value, f.detail, f.isPrimary])).toEqual([
      ["language_level", "Néerlandais", "courant", false],
      ["hobby", "Jeux de société", null, true],
      ["hobby", "Escalade en salle", null, false],
      ["met_how", "Tournoi fictif", null, false],
    ]);
    await act("crm.fact.remove", { id: first.id });
    expect(await listFacts(db.pool, lou)).toHaveLength(3);
    const events = await db.pool.query("SELECT payload::text AS p FROM events WHERE type = 'crm.identity_changed'");
    expect(JSON.stringify(events.rows)).not.toMatch(/Escalade|Tournoi/);
    await expect(act("crm.fact.remove", { id: first.id }, { kind: "agent", agentId: "assistant" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("plusieurs profils par plateforme ; une adresse d'un autre site est refusée", async () => {
    const lou = await person("Profil");
    const add = (platform: string, value: string) => act("crm.identity.add", { personId: lou, platform, value });
    await add("instagram", "lou.fictive");
    await add("instagram", "lou.club");
    await expect(add("instagram", "https://pirate.example.test/lou")).rejects.toThrow(/pas un profil Instagram/);
    expect((await listIdentities(db.pool, lou)).map((p) => p.value)).toEqual(["lou.fictive", "lou.club"]);
  });

  it("parcours : poste actuel, poste passé sans date, fin d'un poste", async () => {
    const lou = await person("Parcours");
    const add = (input: object) => act("crm.affiliation.declare", { personId: lou, ...input }) as Promise<{ id: string }>;
    const current = await add({ organization: "Club fictif", role: "Trésorière", startedOn: "2024-01-01" });
    await add({ organization: "Ancienne asbl fictive", past: true });
    await expect(add({ organization: "club FICTIF" })).rejects.toMatchObject({ code: "CONFLICT" });
    await act("crm.affiliation.end", { id: current.id, endedOn: "2026-06-30" });
    const list = await listAffiliations(db.pool, { personId: lou });
    expect(list.map((a) => [a.organization, a.status, a.endedOn]).sort()).toEqual([
      ["Ancienne asbl fictive", "past", null],
      ["Club fictif", "past", "2026-06-30"],
    ]);
  });
});

describe("Rubrique privée", () => {
  it("chiffrée, masquée, révélée à la demande avec une trace ; absente des exports, de l'audit et des événements", async () => {
    const lou = await person("Privée");
    const bank = { personId: lou, holder: "Lou Fictive", bank: "Banque fictive", iban: "be68 5390 0754 7034", bic: "", currency: "eur" };
    await expect(act("crm.private.bank", { ...bank, iban: "BE68 5390 0754 7035" })).rejects.toThrow(/IBAN/);
    const { id } = (await act("crm.private.bank", bank)) as { id: string };
    await expect(act("crm.private.bank", bank)).rejects.toMatchObject({ code: "CONFLICT" });
    const note = (await act("crm.private.note", { personId: lou, text: "Confidence fictive" })) as { id: string };
    const read = await readPrivate(db.pool, keys, lou);
    expect(read.banks).toEqual([{ id, holder: "Lou Fictive", bank: "Banque fictive", masked: "•••• 7034", currency: "EUR" }]);
    expect(read.notes[0]).toMatchObject({ id: note.id, text: "Confidence fictive" });
    expect(await act("crm.private.reveal", { id })).toMatchObject({ iban: IBAN, currency: "EUR", bic: null });

    const stored = await db.pool.query(
      `SELECT content_encrypted AS t FROM crm_person_secrets UNION ALL SELECT payload::text FROM events
       UNION ALL SELECT to_jsonb(a)::text FROM audit_log a UNION ALL SELECT to_jsonb(p)::text FROM crm_people p UNION ALL SELECT to_jsonb(i)::text FROM items i`,
    );
    // « 7034 » seul se retrouve par hasard dans un texte chiffré, un identifiant ou une heure (un passage sur vingt
    // environ) : on cherche la fin de l'IBAN telle qu'elle fuirait en clair, précédée d'un espace, d'un point ou du bloc d'avant.
    expect(JSON.stringify(stored.rows)).not.toMatch(/0754 ?7034|[ •]7034|Confidence|Banque fictive/);
    const audits = await db.pool.query(
      "SELECT action FROM audit_log WHERE action LIKE 'crm.%private%' OR action = 'crm.bank_revealed' ORDER BY id",
    );
    expect(audits.rows.map((r) => r.action)).toEqual(["crm.private_changed", "crm.private_changed", "crm.bank_revealed"]);
    expect(JSON.stringify(await getPerson(db.pool, lou))).not.toMatch(/7034|Confidence/);
    for (const format of ["csv", "vcf"] as const) {
      const file = await exportPeople(db.pool, { format, scope: "selection", ids: [lou] } as never, "owner");
      expect(Buffer.from(file.body as never).toString("utf8")).not.toMatch(/7034|Confidence/);
    }
    for (const name of ["crm.private.reveal", "crm.private.remove"] as const)
      await expect(act(name, { id }, { kind: "agent", agentId: "assistant" })).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Une ligne d'une autre fiche ne se réécrit pas.
    const other = await person("Autre");
    await expect(act("crm.private.note", { personId: other, id: note.id, text: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await act("crm.private.remove", { id });
    expect((await readPrivate(db.pool, keys, lou)).banks).toEqual([]);
  });

  it("une fusion emporte détails et comptes, sans écraser ; l'annuler les rend", async () => {
    const [keep, drop] = [await person("Gardée"), await person("Fondue")];
    const fact = (personId: string, field: string, value: string) => act("crm.fact.save", { personId, field, value });
    await fact(keep, "partner", "Sam");
    await fact(drop, "partner", "Alix");
    await fact(drop, "sport", "Natation");
    await act("crm.private.bank", { personId: drop, holder: "Fondue Fictive", iban: OTHER_IBAN });
    const merged = await mergePeople(db.pool, { keepId: keep, dropId: drop } as never, "owner");
    expect((await listFacts(db.pool, keep)).map((f) => f.value)).toEqual(["Sam", "Natation"]);
    expect((await readPrivate(db.pool, keys, keep)).banks[0]!.masked).toBe("•••• 2606");
    await undoMerge(db.pool, merged.mergeId, "owner");
    expect((await listFacts(db.pool, drop)).map((f) => f.value)).toEqual(["Alix", "Natation"]);
    expect((await readPrivate(db.pool, keys, keep)).banks).toEqual([]);
  });
});

describe("Repères de relation", () => {
  it("compte chaque mail et événement une fois, écarte l'automatique, le privé et le futur, et dit ce qui manque", async () => {
    const lou = await person("Repères", ["lou@example.test"]);
    let n = 0;
    const mail = async (
      kind: "mail_received" | "mail_sent",
      days: number,
      o: { header?: string; bulk?: boolean; folder?: string } = {},
    ) => {
      const item = await createItem(db.pool, { kind: "mail", title: "f", source: "mail-d", externalId: `m${++n}` }, "connector:mail-d");
      await db.pool.query(
        `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, message_id_header, is_bulk, received_at) VALUES ($1, 'mail-d', $2, $3, $4, $5, $6)`,
        [item.id, `m${n}`, o.folder ?? "inbox", o.header ?? null, o.bulk ?? false, ago(days)],
      );
      await db.pool.query("INSERT INTO crm_interactions (person_item_id, occurred_at, kind, source_item_id) VALUES ($1, $2, $3, $4)", [
        lou,
        ago(days),
        kind,
        item.id,
      ]);
    };
    await mail("mail_received", 10, { header: "<a@example.test>" });
    await mail("mail_received", 10, { header: "<a@example.test>" });
    await mail("mail_sent", 5);
    await mail("mail_received", 4, { bulk: true });
    await mail("mail_received", 3, { folder: "spam" });
    await mail("mail_received", 800);

    const key = (c: string) => `k.${c.repeat(64)}`;
    const account = (
      await db.pool.query("INSERT INTO message_accounts (source, platform, account_key) VALUES ('beeper', 'WhatsApp', $1) RETURNING id", [
        key("a"),
      ])
    ).rows[0].id;
    const thread = async (c: string, priv: boolean) =>
      (
        await db.pool.query(
          "INSERT INTO message_threads (account_id, native_key, kind, person_id, private_mode) VALUES ($1, $2, 'direct', $3, $4) RETURNING id",
          [account, key(c), lou, priv],
        )
      ).rows[0].id;
    const entry = (threadId: string, c: string, direction: string, days: number) =>
      db.pool.query(
        "INSERT INTO message_entries (thread_id, native_key, direction, content_encrypted, kind, sent_at, sort_key) VALUES ($1, $2, $3, 'x', 'text', $4, $5)",
        [threadId, key(c), direction, ago(days), ago(days).toISOString()],
      );
    const [open, hidden] = [await thread("b", false), await thread("c", true)];
    await entry(open, "1", "out", 2.01);
    await entry(open, "2", "in", 2);
    await entry(hidden, "3", "in", 1);

    const note = (kind: string, days: number) =>
      db.pool.query("INSERT INTO crm_interactions (person_item_id, occurred_at, kind, note) VALUES ($1, $2, $3, 'f')", [
        lou,
        ago(days),
        kind,
      ]);
    await note("call", 20);
    await note("meeting", 1);
    await note("meeting", -7);
    const encounter = (await db.pool.query("INSERT INTO crm_encounters (occurred_at) VALUES ($1) RETURNING id", [ago(30)])).rows[0].id;
    await db.pool.query("INSERT INTO crm_encounter_people (encounter_id, person_id) VALUES ($1, $2)", [encounter, lou]);

    const stats = await relationStats(db.pool, lou, { messagesOn: true, now });
    expect(stats.channels.map((c) => [c.channel, c.received, c.sent, c.total])).toEqual([
      ["mail", 2, 1, 3],
      ["message", 1, 1, 2],
      ["call", 0, 0, 1],
    ]);
    // Le rendez-vous d'hier, non confirmé, n'est pas un contact ; la conversation privée ne trahit pas son existence.
    expect(stats.meetings).toMatchObject({ met: 1, planned: 1 });
    expect(stats.lastContact).toEqual(ago(2));
    expect(stats).toMatchObject({ daysSince: 2, activeDays: 5, since: ago(800), waiting: { fromThem: 0, fromMe: 1 } });
    expect(stats.gaps.join(" ")).toMatch(/Boîte fictive : pas relevé.*WhatsApp : l'historique/);

    const off = await relationStats(db.pool, lou, { messagesOn: false, now });
    expect(off.channels[1]!.total).toBe(0);
    expect(off.lastContact).toEqual(ago(5));
    expect((await relationStats(db.pool, await person("Vide"), { messagesOn: true, now })).lastContact).toBeNull();
  });
});
